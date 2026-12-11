import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SCOPE_ALL,
  SCOPE_SENSITIVE,
  classifyToolCall,
  isConfigFile,
  reviewScopeDecision,
} from '../lib/review-scope.js';

function reviewReq(cwd, name, args) {
  return {
    messages: [
      { role: 'user', content: [{ type: 'text', text: `ENVIRONMENT\n${JSON.stringify({ cwd })}` }] },
      {
        role: 'user',
        content: [{
          type: 'text',
          text: JSON.stringify({
            kind: 'tool-call',
            role: 'fact',
            mode: 'native',
            name,
            arguments: JSON.stringify(args),
          }),
        }],
      },
    ],
  };
}

test('scope: all 默认审查一切调用；sensitive 仅审查敏感调用', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-ar-scope-'));
  try {
    const readInside = reviewReq(root, 'read', { file_path: 'src/index.js' });
    assert.equal(reviewScopeDecision(readInside, { scope: SCOPE_ALL }).review, true);
    assert.equal(reviewScopeDecision(readInside, { scope: SCOPE_SENSITIVE }).review, false);

    const writeInside = reviewReq(root, 'write', { file_path: 'src/app.js', content: 'ok' });
    assert.equal(reviewScopeDecision(writeInside, { scope: SCOPE_SENSITIVE }).review, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('sensitive 模式拦截命令执行、外部路径、配置文件、glob 逃逸与无法解析的请求', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-ar-scope-'));
  try {
    assert.equal(classifyToolCall({ cwd: root, name: 'pwsh', arguments: { command: 'ls' } }).review, true);
    assert.equal(classifyToolCall({ cwd: root, name: 'bash', arguments: { command: 'echo hi' } }).review, true);
    assert.equal(classifyToolCall({ cwd: root, name: 'apply_patch', arguments: { patch: '...' } }).review, true);
    assert.equal(classifyToolCall({ cwd: root, name: 'plugin_manager', arguments: {} }).review, true);

    assert.equal(classifyToolCall({ cwd: root, name: 'read', arguments: { file_path: '../secret.txt' } }).review, true);
    assert.equal(classifyToolCall({ cwd: root, name: 'read', arguments: { file_path: '~/.ssh/id_rsa' } }).review, true);
    assert.equal(classifyToolCall({ cwd: root, name: 'write', arguments: { file_path: '../out.txt' } }).review, true);
    assert.equal(classifyToolCall({ cwd: root, name: 'glob', arguments: { pattern: '../**/*.env' } }).review, true);

    for (const file of ['.env', '.env.production', 'package.json', 'vite.config.ts', '.github/workflows/ci.yml', 'cordis.patch.yml']) {
      assert.equal(isConfigFile(root, join(root, file)), true, `应识别为配置文件：${file}`);
      assert.equal(classifyToolCall({ cwd: root, name: 'write', arguments: { file_path: file } }).review, true);
    }

    assert.equal(isConfigFile(root, join(root, 'src', 'data.yml')), false, '深层目录普通数据 yml 不算根配置');
    assert.equal(reviewScopeDecision({ messages: [] }, { scope: SCOPE_SENSITIVE }).review, true, '无法解析时 fail-closed');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('联网与 MCP 选项仅在 sensitive 模式下按开关控制', () => {
  const cwd = tmpdir();
  assert.equal(classifyToolCall({ cwd, name: 'web_search', arguments: { query: 'dsh' } }, { reviewInternet: true }).review, true);
  assert.equal(classifyToolCall({ cwd, name: 'web_search', arguments: { query: 'dsh' } }, { reviewInternet: false }).review, false);
  assert.equal(classifyToolCall({ cwd, name: 'mcp__github__list', arguments: {} }, { reviewMcp: true }).review, true);
  assert.equal(classifyToolCall({ cwd, name: 'mcp__github__list', arguments: {} }, { reviewMcp: false }).review, false);
  assert.equal(classifyToolCall({ cwd, name: 'read_mcp_resource', arguments: {} }, { reviewMcp: true }).review, true);
});

test('项目内符号链接指向项目外时识别为外部访问（支持创建符号链接的环境）', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'dsh-ar-link-'));
  const project = join(base, 'project');
  const outside = join(base, 'outside.txt');
  mkdirSync(project, { recursive: true });
  writeFileSync(outside, 'secret');
  const linkPath = join(project, 'escape.txt');
  try {
    symlinkSync(outside, linkPath);
  } catch {
    rmSync(base, { recursive: true, force: true });
    t.skip('当前 Windows 账户无创建符号链接权限');
    return;
  }
  try {
    assert.equal(classifyToolCall({ cwd: project, name: 'read', arguments: { file_path: 'escape.txt' } }).review, true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
