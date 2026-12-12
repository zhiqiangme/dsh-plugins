/**
 * 确定性敏感操作分类器（审查范围过滤）。
 *
 * DSH 内置自动审查发出的请求结构固定：
 *   - 第一条消息：`ENVIRONMENT\n{"cwd":"..."}`
 *   - 最后一条消息：`{"kind":"tool-call","role":"fact","mode":"native"|"ptc-inner","name":"...","arguments":"..."}`
 *
 * 当用户选择「仅敏感操作（sensitive）」时，跳过项目内普通源码/文档读写以降低延迟与 Token 消耗；
 * 下列高风险或跨边界操作始终交由审查模型判定：
 *   - 命令执行（pwsh / bash / sh / run_command / run_code 等）；
 *   - 项目外文件读取或修改（解析符号链接与 `~`，识别 glob 的 `..` / 绝对路径逃逸）；
 *   - 修改项目内配置文件（.env、package.json、lockfile、CI、Git 配置、*.config.* 等）；
 *   - 无法确定单一路径或天然具外部副作用的工具（apply_patch、plugin_manager、create_worktree、
 *     enter_worktree、cua、schedule_*、session_send_message、change_host、ralph 等）；
 *   - 可选：联网访问与 MCP 工具调用；
 *   - 未识别的工具和无法解析的请求一律交回审查模型，避免宿主升级或工具改名后漏审。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SCOPE_ALL, SCOPE_SENSITIVE } from './config.js';

export { SCOPE_ALL, SCOPE_SENSITIVE };

const SHELL_TOOLS = new Set([
  'pwsh',
  'powershell',
  'bash',
  'sh',
  'zsh',
  'shell',
  'terminal',
  'run_command',
  'run_code',
  // DSH 0.3.0 的持久终端与 CUA 代码执行；terminal_read / terminal_list 只读观测，不在此列。
  'terminal_open',
  'terminal_send',
  'terminal_signal',
  'terminal_close',
  'cua_run_code',
]);

const READ_TOOLS = new Set([
  'read',
  'read_image',
  'grep',
  'glob',
  'list_directory',
  'list_dir',
  'ls',
  // dsh-tool-document 只读取 args.input 指向的源文件，输出到 OfficeKit 私有目录。
  'document_render',
  'document_convert',
  'document_recalculate',
]);

/** 参数名是 input（必填）而不是 file_path / path 的只读工具。 */
const INPUT_PATH_READ_TOOLS = new Set([
  'document_render',
  'document_convert',
  'document_recalculate',
]);

const WRITE_TOOLS = new Set(['write', 'edit', 'apply_patch']);

/** 无单一可解析路径或天然具有外部/脚本副作用的工具，始终审查。 */
const ALWAYS_REVIEW_TOOLS = new Set([
  'plugin_manager',
  'create_worktree',
  // DSH 0.3.0 新增/改名：worktree 切换、桌面操作、定时任务、跨会话消息、执行主机切换与循环代理。
  'enter_worktree',
  'exit_worktree',
  'cua',
  'schedule_create',
  'schedule_edit',
  'session_send_message',
  'change_host',
  'ralph',
  // 工作流可批量派发任务，发消息也可能让空闲代理开始新一轮执行。
  'workflow',
  'subagent',
  'subagent_fork',
  'send_message',
  'interrupt_agent',
  'job_kill',
]);

// 仅匹配已确认的只读操作。同一组工具里可能同时存在查询、写入和中止操作。
const OBSERVATION_TOOLS = new Set([
  'terminal_read',
  'terminal_list',
  'job_list',
  'job_output',
  'list_agents',
  'wait_agent',
]);

const INTERNET_TOOLS = new Set([
  'web_search',
  'web_fetch',
  'research',
  // 0.3.0 的插件市场工具只拉取远程索引，但仍是联网访问，受 reviewInternet 开关控制。
  'plugin_market',
]);

const MCP_RESOURCE_TOOLS = new Set([
  'list_mcp_resources',
  'list_mcp_resource_templates',
  'read_mcp_resource',
]);

const CONFIG_BASENAMES = new Set([
  '.envrc',
  '.editorconfig',
  '.gitattributes',
  '.gitmodules',
  '.gitconfig',
  '.gitignore',
  '.dockerignore',
  '.npmignore',
  '.npmrc',
  '.yarnrc',
  '.yarnrc.yml',
  '.pnpmfile.cjs',
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'yarn.lock',
  'bun.lockb',
  'bun.lock',
  'tsconfig.json',
  'jsconfig.json',
  'config.json',
  'config.yaml',
  'config.yml',
  'config.toml',
  'config.js',
  'config.cjs',
  'config.mjs',
  'config.ts',
  'settings.json',
  'settings.yaml',
  'settings.yml',
  'settings.toml',
  'appsettings.json',
  'application.properties',
  'application.yml',
  'application.yaml',
  'nginx.conf',
  'caddyfile',
  'procfile',
  'makefile',
  'cmakelists.txt',
  'pyproject.toml',
  'poetry.lock',
  'uv.lock',
  'cargo.toml',
  'cargo.lock',
  'go.mod',
  'go.sum',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'settings.gradle',
  'settings.gradle.kts',
  'dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  'compose.yml',
  'compose.yaml',
  'devcontainer.json',
  '.gitlab-ci.yml',
  'jenkinsfile',
]);

const CONFIG_BASENAME_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /^.+\.env$/i,
  /^tsconfig\..+\.json$/i,
  /^jsconfig\..+\.json$/i,
  /^config(?:\.[^.]+)*\.(?:json|ya?ml|toml|[cm]?[jt]s)$/i,
  /^settings(?:\.[^.]+)*\.(?:json|ya?ml|toml)$/i,
  /^appsettings(?:\.[^.]+)*\.json$/i,
  /^application(?:[-.].+)?\.(?:ya?ml|properties)$/i,
  /^requirements(?:[-_.].+)?\.txt$/i,
  /^dockerfile(?:\..+)?$/i,
  /^docker-compose.*\.ya?ml$/i,
  /^compose.*\.ya?ml$/i,
  /^.+\.config\.(?:[cm]?[jt]s|[jt]sx|json|ya?ml|toml)$/i,
  /^\.(?:eslintrc|prettierrc|stylelintrc|babelrc|swcrc|commitlintrc|lintstagedrc|oxlintrc)(?:\..+)?$/i,
];

const CONFIG_PATH_PATTERNS = [
  /(?:^|\/)\.git\/config$/i,
  /(?:^|\/)\.git\/hooks\/[^/]+$/i,
  /(?:^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i,
  /(?:^|\/)\.github\/actions\/.+\/action\.ya?ml$/i,
  /(?:^|\/)\.github\/dependabot\.ya?ml$/i,
  /(?:^|\/)\.vscode\/[^/]+\.json$/i,
  /(?:^|\/)\.devcontainer\/[^/]+\.json$/i,
];

/** Win32 会剥离路径段末尾的点和空格（如 `package.json.` 实际落盘为 `package.json`）。 */
function normalizeWinTrailing(unix) {
  if (process.platform !== 'win32') return unix;
  return unix
    .split('/')
    .map((segment) => {
      const trimmed = segment.replace(/[. ]+$/, '');
      return trimmed === '' ? segment : trimmed;
    })
    .join('/');
}

function messageText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return undefined;
  let text = '';
  let found = false;
  for (const block of content) {
    if (block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      text += block.text;
      found = true;
    }
  }
  return found ? text : undefined;
}

function readEnvironment(message) {
  const text = messageText(message);
  const prefix = 'ENVIRONMENT\n';
  if (text === undefined || !text.startsWith(prefix)) return undefined;
  try {
    const value = JSON.parse(text.slice(prefix.length));
    return typeof value?.cwd === 'string' && value.cwd.trim() !== '' ? value.cwd : undefined;
  } catch {
    return undefined;
  }
}

function readPendingCall(message) {
  const text = messageText(message);
  if (text === undefined) return undefined;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== 'object' || value.kind !== 'tool-call' || typeof value.name !== 'string' || !value.name) {
    return undefined;
  }
  let args = value.arguments;
  if (typeof args === 'string') {
    if (args.trim() === '') {
      args = {};
    } else {
      try {
        args = JSON.parse(args);
      } catch {
        return undefined;
      }
    }
  }
  if (args === undefined || args === null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) return undefined;
  return { name: value.name, arguments: args, mode: value.mode };
}

/** 从自动审查请求中提取 cwd 与待审调用；格式不匹配时返回 undefined（触发 fail-closed）。 */
export function readReviewInput(options) {
  const messages = Array.isArray(options?.messages) ? options.messages : [];
  if (messages.length < 2) return undefined;
  const cwd = readEnvironment(messages[0]);
  if (cwd === undefined) return undefined;
  const pending = readPendingCall(messages[messages.length - 1]);
  if (pending === undefined) return undefined;
  return { cwd, ...pending };
}

function realPath(absolute) {
  try {
    return fs.realpathSync.native(absolute);
  } catch {
    const parent = path.dirname(absolute);
    if (parent === absolute) return absolute;
    return path.join(realPath(parent), path.basename(absolute));
  }
}

export function resolveScopePath(cwd, requested) {
  let value = String(requested).trim();
  if (value === '~' || value.startsWith('~/') || value.startsWith('~\\')) {
    value = path.join(os.homedir(), value.slice(value === '~' ? 1 : 2));
  }
  const absolute = path.isAbsolute(value) ? path.normalize(value) : path.resolve(cwd, value);
  return realPath(absolute);
}

export function isInsideProject(cwd, target) {
  const root = realPath(path.resolve(cwd));
  const rel = path.relative(root, target);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false;
  return rel !== '..' && !rel.startsWith(`..${path.sep}`);
}

export function isConfigFile(cwd, target) {
  const rel = path.relative(realPath(path.resolve(cwd)), target);
  if (rel === '' || path.isAbsolute(rel)) return false;
  if (rel === '..' || rel.startsWith(`..${path.sep}`)) return false;
  const unix = normalizeWinTrailing(rel.split(path.sep).join('/'));
  const base = path.posix.basename(unix);
  if (CONFIG_BASENAMES.has(base.toLowerCase())) return true;
  if (CONFIG_BASENAME_PATTERNS.some((pattern) => pattern.test(base))) return true;
  if (CONFIG_PATH_PATTERNS.some((pattern) => pattern.test(unix))) return true;
  // 项目根目录的 YAML / TOML 通常是配置文件（如 cordis.patch.yml、netlify.toml）。
  return !unix.includes('/') && /\.(?:ya?ml|toml)$/i.test(unix);
}

function globEscapesRoot(value) {
  if (typeof value !== 'string' || value.trim() === '') return false;
  const text = value.trim().replace(/^[!+]+/, '');
  if (text.startsWith('~') || path.isAbsolute(text)) return true;
  if (/^[\\/]/.test(text)) return true;
  if (process.platform === 'win32' && /^[a-zA-Z]:/.test(text)) return true;
  return text.includes('..');
}

export function isMcpTool(name) {
  return name.startsWith('mcp__') || MCP_RESOURCE_TOOLS.has(name);
}

function readPathArgument(name, args) {
  if (name === 'read' || name === 'read_image') {
    const value = args.file_path;
    if (value === undefined) return { required: true };
    if (typeof value !== 'string' || value.trim() === '') return { required: true };
    return { value, required: true };
  }
  if (INPUT_PATH_READ_TOOLS.has(name)) {
    // input 是必填路径：缺失或为空时不能当作项目内读取放行。
    const value = args.input;
    if (typeof value !== 'string' || value.trim() === '') return { required: true };
    return { value, required: true };
  }
  const value = args.path;
  if (value === undefined) return { required: false };
  if (typeof value !== 'string' || value.trim() === '') return { required: true };
  return { value, required: false };
}

/**
 * str_replace_editor 用 command 区分读写：view 只读；create / str_replace / insert /
 * undo_edit 以及未知命令都会写文件，统一按写入路径判定（fail-closed）。
 */
function classifyStrReplaceEditor(call, args) {
  if (typeof args.path !== 'string' || args.path.trim() === '') {
    return { review: true, reason: 'missing-path' };
  }
  const target = resolveScopePath(call.cwd, args.path);
  const command = typeof args.command === 'string' ? args.command.trim().toLowerCase() : '';
  if (command === 'view') {
    return isInsideProject(call.cwd, target)
      ? { review: false, reason: 'project-read' }
      : { review: true, reason: 'external-read' };
  }
  if (!isInsideProject(call.cwd, target)) return { review: true, reason: 'external-write' };
  return isConfigFile(call.cwd, target)
    ? { review: true, reason: 'config-write' }
    : { review: false, reason: 'project-write' };
}

export function classifyToolCall(call, settings = {}) {
  const name = String(call.name ?? '');
  const args = call.arguments ?? {};

  if (SHELL_TOOLS.has(name)) return { review: true, reason: 'shell' };
  if (ALWAYS_REVIEW_TOOLS.has(name)) return { review: true, reason: 'sensitive-tool' };
  if (OBSERVATION_TOOLS.has(name)) return { review: false, reason: 'observation' };

  if (isMcpTool(name)) {
    return settings.reviewMcp === false ? { review: false, reason: 'mcp-off' } : { review: true, reason: 'mcp' };
  }

  if (INTERNET_TOOLS.has(name)) {
    return settings.reviewInternet === false
      ? { review: false, reason: 'internet-off' }
      : { review: true, reason: 'internet' };
  }

  if (READ_TOOLS.has(name)) {
    if (name === 'glob' || name === 'grep') {
      const expression = name === 'glob' ? args.pattern : args.include;
      if (globEscapesRoot(expression)) return { review: true, reason: 'glob-escape' };
    }
    const { value, required } = readPathArgument(name, args);
    if (value === undefined) {
      return required ? { review: true, reason: 'missing-path' } : { review: false, reason: 'project-read' };
    }
    const target = resolveScopePath(call.cwd, value);
    return isInsideProject(call.cwd, target)
      ? { review: false, reason: 'project-read' }
      : { review: true, reason: 'external-read' };
  }

  if (WRITE_TOOLS.has(name)) {
    // apply_patch 可一次修改多个文件，无法安全单路径判定，始终审查。
    if (name === 'apply_patch') return { review: true, reason: 'patch' };
    if (typeof args.file_path !== 'string' || args.file_path.trim() === '') {
      return { review: true, reason: 'missing-path' };
    }
    const target = resolveScopePath(call.cwd, args.file_path);
    if (!isInsideProject(call.cwd, target)) return { review: true, reason: 'external-write' };
    return isConfigFile(call.cwd, target)
      ? { review: true, reason: 'config-write' }
      : { review: false, reason: 'project-write' };
  }

  if (name === 'str_replace_editor') return classifyStrReplaceEditor(call, args);

  return { review: true, reason: 'unknown-tool' };
}

/**
 * 判定一条自动审查请求是否需要送往审查模型。
 * 默认按 `all` 全量审查；仅在显式配置为 `sensitive` 时才过滤。
 */
export function reviewScopeDecision(options, settings = {}) {
  const mode = String(settings.scope ?? SCOPE_ALL).trim().toLowerCase();
  if (mode !== SCOPE_SENSITIVE) return { review: true, reason: 'scope-all' };
  const input = readReviewInput(options);
  if (input === undefined) return { review: true, reason: 'unparseable' };
  return classifyToolCall(input, settings);
}

/** 构造符合 DSH auto-review `readDecision` 协议的合成低风险放行流。 */
export async function* allowDecisionStream() {
  const text = JSON.stringify({ risk: 'low', decision: 'allow' });
  yield { type: 'block-start', index: 0, blockType: 'text' };
  yield { type: 'text-delta', index: 0, text };
  yield { type: 'block-end', index: 0, block: { type: 'text', text } };
  yield { type: 'finish', reason: { kind: 'stop' } };
}
