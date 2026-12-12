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
  resolveScopePath,
  reviewScopeDecision,
} from '../lib/review-scope.js';

function reviewReq(cwd, name, args, mode = 'native') {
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
            mode,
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

    // Windows 临时目录可能经由短路径或目录联接访问。与插件一致，先解析目标再判断其相对路径。
    for (const file of ['.env', '.env.production', 'package.json', 'vite.config.ts', '.github/workflows/ci.yml', 'cordis.patch.yml']) {
      assert.equal(isConfigFile(root, resolveScopePath(root, file)), true, `应识别为配置文件：${file}`);
      assert.deepEqual(classifyToolCall({ cwd: root, name: 'write', arguments: { file_path: file } }),
        { review: true, reason: 'config-write' }, file);
    }

    assert.equal(isConfigFile(root, resolveScopePath(root, 'src/data.yml')), false, '深层目录普通数据 yml 不算根配置');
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
  // 0.3.0 插件市场：联网拉取索引，跟随 reviewInternet
  assert.deepEqual(classifyToolCall({ cwd, name: 'plugin_market', arguments: {} }, { reviewInternet: true }), { review: true, reason: 'internet' });
  assert.deepEqual(classifyToolCall({ cwd, name: 'plugin_market', arguments: {} }, { reviewInternet: false }), { review: false, reason: 'internet-off' });
});

test('0.3.0 新增执行类工具：终端写操作 / CUA 代码执行始终审查', () => {
  const cwd = tmpdir();
  for (const name of ['terminal_open', 'terminal_send', 'terminal_signal', 'terminal_close', 'cua_run_code']) {
    assert.deepEqual(classifyToolCall({ cwd, name, arguments: {} }), { review: true, reason: 'shell' }, name);
  }
});

test('仅敏感操作跳过明确的只读状态查询，全量模式仍然审查', () => {
  for (const name of ['terminal_read', 'terminal_list', 'job_list', 'job_output', 'list_agents', 'wait_agent']) {
    const req = reviewReq(tmpdir(), name, {});
    assert.equal(reviewScopeDecision(req, { scope: SCOPE_SENSITIVE }).review, false, name);
    assert.equal(reviewScopeDecision(req, { scope: SCOPE_ALL }).review, true, name);
  }
});

test('原生与 PTC 调用都审查工作流、代理操作、任务终止和未识别工具', () => {
  const settings = { scope: SCOPE_SENSITIVE, reviewInternet: false, reviewMcp: false };
  for (const mode of ['native', 'ptc-inner']) {
    for (const name of ['workflow', 'subagent', 'subagent_fork', 'send_message', 'interrupt_agent', 'job_kill']) {
      const req = reviewReq(tmpdir(), name, {}, mode);
      assert.deepEqual(reviewScopeDecision(req, settings), { review: true, reason: 'sensitive-tool' }, `${mode} ${name}`);
    }
    for (const name of ['future_tool', 'terminal_read_extra', 'custom_workflow']) {
      const req = reviewReq(tmpdir(), name, {}, mode);
      assert.deepEqual(reviewScopeDecision(req, settings), { review: true, reason: 'unknown-tool' }, `${mode} ${name}`);
    }
  }
});

test('0.3.0 新增高风险工具始终审查（含 worktree、CUA、定时任务、跨会话消息与主机切换）', () => {
  const cwd = tmpdir();
  for (const name of [
    'enter_worktree', 'exit_worktree', 'cua', 'schedule_create', 'schedule_edit',
    'session_send_message', 'change_host', 'ralph', 'plugin_manager', 'create_worktree',
  ]) {
    assert.deepEqual(classifyToolCall({ cwd, name, arguments: {} }), { review: true, reason: 'sensitive-tool' }, name);
  }
});

test('str_replace_editor：view 按读路径，写命令按写路径，缺 path fail-closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-ar-editor-'));
  try {
    const classify = (args) => classifyToolCall({ cwd: root, name: 'str_replace_editor', arguments: args });
    assert.equal(classify({ command: 'view', path: join(root, 'src', 'index.js') }).review, false);
    assert.equal(classify({ command: 'view', path: join(root, '..', 'secret.txt') }).review, true);
    assert.equal(classify({ command: 'create', path: join(root, 'src', 'new.js') }).review, false);
    assert.equal(classify({ command: 'str_replace', path: join(root, 'package.json') }).review, true);
    assert.equal(classify({ command: 'insert', path: join(root, '..', 'out.txt') }).review, true);
    assert.equal(classify({ command: 'undo_edit', path: join(root, 'src', 'index.js') }).review, false);
    assert.deepEqual(
      classify({ command: 'unknown-command', path: join(root, 'src', 'index.js') }),
      { review: false, reason: 'project-write' },
      '未知命令按写入处理（项目内普通文件仍放行）',
    );
    assert.equal(classify({ command: 'unknown-command', path: join(root, 'package.json') }).review, true);
    assert.deepEqual(classify({ command: 'view' }), { review: true, reason: 'missing-path' });
    assert.deepEqual(classify({ command: 'create', path: '' }), { review: true, reason: 'missing-path' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('document_*：input 必填；项目内放行，项目外或缺失都审查', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-ar-doc-'));
  try {
    for (const name of ['document_render', 'document_convert', 'document_recalculate']) {
      const classify = (input) => classifyToolCall({ cwd: root, name, arguments: input === undefined ? {} : { input } });
      assert.deepEqual(classify(join(root, 'report.docx')), { review: false, reason: 'project-read' }, name);
      assert.deepEqual(classify(join(root, '..', 'secret.docx')), { review: true, reason: 'external-read' }, name);
      assert.deepEqual(classify(undefined), { review: true, reason: 'missing-path' }, name);
      assert.deepEqual(classify('  '), { review: true, reason: 'missing-path' }, name);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
