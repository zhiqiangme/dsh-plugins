// 把本插件安装 / 更新 / 卸载到 DSH 的 profile，或查看安装状态。
//
// 本插件已停止维护，上层目录的安装脚本不再管理它；这里是它自己的一份，只处理本插件。
// 入口是本目录的 install-plugins.cmd（可双击）。它用 DSH 安装包自带的 node.exe（primary runtime）
// 执行本脚本，所以用户机器上不需要另装 Node.js。
// 本脚本只用 Node 内置模块；不带参数时逐项询问，带参数时跳过对应问题：
//
//   install-plugins.cmd --action install --profiles desktop,web --yes
//
// 真正干活的是 DSH 自带的 `dsh plugin --profile <名> add|remove ...`：它在 profile 锁内跑 DSH 自带的 pnpm，
// 同时维护 package.json 的 dependencies 和 dsh.profile.bundles，并做插件兼容性检查。
// 仅在重装后恢复插件原有的停用状态。
//
// 为什么"更新"要先 remove 再 add：插件以 file: 依赖拷贝进 profile 的 node_modules，源码改动后
// 再次 add（包括 --force）pnpm 都认为"已是最新"不会重新拷贝；只有先移除再添加才会拿到新代码。
// 移除只动 package.json，插件写在 cordis.patch.yml 里的配置行（如模型白名单）原样保留。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** 插件目录：从脚本自身位置推，与 cwd 无关，所以整个目录移动后脚本仍然可用。 */
const PLUGIN_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));

const PLUGIN = { name: '@zhiqiangme/dsh-magpie', dir: PLUGIN_DIR };

/** 面向用户的 profile 选项。CLI 对应 DSH 的 headless profile（`dsh headless "任务"`）：这一版 DSH 没有单独的 tui 模板。 */
const PROFILE_CHOICES = [
  { name: 'desktop', title: 'Desktop（桌面版）' },
  { name: 'web', title: 'Web（dsh web）' },
  { name: 'headless', title: 'CLI（dsh headless）' },
];

// ---------- 输出 ----------

const COLOR = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (COLOR ? `\x1b[${code}m${text}\x1b[0m` : text);
const step = (text) => console.log(`\n${paint(36, `== ${text}`)}`);
const ok = (text) => console.log(paint(32, `  ${text}`));
const warn = (text) => console.log(paint(33, `  ${text}`));
const bad = (text) => console.log(paint(31, `  ${text}`));

// ---------- 交互 ----------

/**
 * 逐行读 stdin。自己排队而不是每次 rl.question：管道输入时多行会一次到达，question 会丢掉后面的行。
 * terminal: false 让控制台保持行编辑模式，不进 raw 模式，调用 dsh 子进程时也不受影响。
 * stdin 结束（如管道读完）后再问一律返回 null：菜单和确认会报错退出，不拿默认值替用户做决定。
 */
const NO_INPUT = '读不到键盘输入（stdin 已关闭）。请在终端里运行，或用 --action / --profiles / --yes 指定全部选项。';

let reader;
function ask(prompt) {
  if (!reader) {
    const rl = createInterface({ input: process.stdin, terminal: false });
    reader = { lines: [], waiter: null, closed: false, rl };
    rl.on('line', (line) => {
      if (reader.waiter) {
        const waiter = reader.waiter;
        reader.waiter = null;
        waiter(line);
      } else {
        reader.lines.push(line);
      }
    });
    rl.on('close', () => {
      reader.closed = true;
      reader.waiter?.(null);
    });
  }
  process.stdout.write(prompt);
  if (reader.lines.length > 0) return Promise.resolve(reader.lines.shift());
  if (reader.closed) return Promise.resolve(null);
  return new Promise((done) => { reader.waiter = done; });
}

/** 单选菜单：序号从 0 开始，与返回的下标一致；直接回车取第一项 [0]（默认）。 */
async function choose(question, options) {
  console.log(`\n${question}`);
  options.forEach((option, i) => console.log(`  [${i}] ${option}${i === 0 ? '（默认）' : ''}`));
  for (;;) {
    const answer = (await ask('请输入序号，直接回车用默认：'))?.trim();
    // stdin 已结束：没人在场作答，不能拿默认值替用户做决定（否则会悄悄装进 desktop）
    if (answer === undefined) throw new Error(NO_INPUT);
    if (answer === '') return 0;
    const number = Number(answer);
    if (Number.isInteger(number) && number >= 0 && number < options.length) return number;
    warn(`无效输入：${answer}`);
  }
}

async function confirm(question) {
  const answer = await ask(`${question} [Y/n] `);
  // stdin 已结束（管道读完）说明没人在场确认，不能当作同意；要无人值守请用 --yes
  if (answer === null) throw new Error(NO_INPUT);
  return ['', 'y', 'yes', '是'].includes(answer.trim().toLowerCase());
}

// ---------- DSH 与 profile ----------

/**
 * 找 DSH 自带的命令行入口 dsh.cmd。桌面版安装时会把 resources\runtime\cli\bin 加进用户 PATH；
 * 没加的话按默认安装位置找。也可以用环境变量 DSH_CLI 指定。
 */
function resolveDshCli() {
  const explicit = (process.env.DSH_CLI ?? '').trim();
  if (explicit && existsSync(explicit)) return explicit;
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    const candidate = join(dir.replace(/^"|"$/g, ''), 'dsh.cmd');
    if (dir && existsSync(candidate)) return candidate;
  }
  const fallback = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd');
  if (existsSync(fallback)) return fallback;
  throw new Error('找不到 DSH 的命令行入口 dsh.cmd。请先安装 DeepSeek Harness 桌面版，或用环境变量 DSH_CLI 指向 dsh.cmd。');
}

/** 与 DSH 的 resolveDshHome 一致：DSH_HOME 优先，否则 ~/.dsh。 */
function dshHome() {
  const fromEnv = (process.env.DSH_HOME ?? '').trim();
  return resolve(fromEnv || join(homedir(), '.dsh'));
}

const profileDir = (profile) => join(dshHome(), 'profiles', profile);

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readManifest(profile) {
  const path = join(profileDir(profile), 'package.json');
  return existsSync(path) ? readJson(path) : null;
}

const dependenciesOf = (manifest) => manifest?.dependencies ?? {};
const bundlesOf = (manifest) => manifest?.dsh?.profile?.bundles ?? [];

/** 递归列出目录下的文件（不用 readdirSync 的 recursive 选项，兼容较老的 Node）。 */
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.isFile() ? [full] : [];
  });
}

/**
 * 插件目录里会被 pnpm 拷进 profile 的文件：package.json 的 files 列表 + package.json 本身。
 * 返回 相对路径 → SHA256，用来判断 profile 里那份拷贝和本目录是否一致。
 * files 里的通配只出现在最后一段（如 locale/*.json），这里只支持这种写法。
 */
function packageDigest(dir, patterns) {
  const digest = new Map();
  if (!existsSync(dir)) return digest;
  const files = [join(dir, 'package.json')];
  for (const pattern of patterns) {
    const target = join(dir, pattern);
    if (pattern.includes('*')) {
      const slash = Math.max(target.lastIndexOf('\\'), target.lastIndexOf('/'));
      const parent = target.slice(0, slash);
      const matcher = new RegExp(`^${target.slice(slash + 1).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
      if (existsSync(parent)) {
        for (const name of readdirSync(parent)) if (matcher.test(name)) files.push(join(parent, name));
      }
    } else if (existsSync(target)) {
      if (statSync(target).isDirectory()) files.push(...walk(target));
      else files.push(target);
    }
  }
  for (const file of files) {
    if (!existsSync(file) || !statSync(file).isFile()) continue;
    digest.set(relative(dir, file).toLowerCase(), createHash('sha256').update(readFileSync(file)).digest('hex'));
  }
  return digest;
}

/** profile 里的拷贝是否与本目录当前代码一致（文件集合与内容都要相同）。 */
function copyIsCurrent(plugin, profile) {
  const installed = join(profileDir(profile), 'node_modules', plugin.name);
  if (!existsSync(installed)) return false;
  const patterns = readJson(join(plugin.dir, 'package.json')).files ?? [];
  const want = packageDigest(plugin.dir, patterns);
  const have = packageDigest(installed, patterns);
  if (want.size !== have.size) return false;
  for (const [key, hash] of want) if (have.get(key) !== hash) return false;
  return true;
}

/** 依赖是不是指向本目录的 file: 依赖（pnpm 会把反斜杠改写成正斜杠，比较前统一）。 */
function specPointsHere(spec, plugin) {
  if (typeof spec !== 'string' || !spec.startsWith('file:')) return false;
  const normalize = (path) => resolve(path).replace(/[\\/]+$/, '').toLowerCase();
  return normalize(spec.slice(5)) === normalize(plugin.dir);
}

/**
 * 找正在使用该 profile 的 DSH 进程。DSH 的 CLI 和桌面宿主都是 "DeepSeek Harness.exe" 以 Node 模式运行：
 * - 桌面宿主：命令行含 dsh-desktop-host\lib\index.js 和 profile 目录；
 * - CLI（dsh web / dsh headless）：命令行含 dsh-desktop-host\lib\cli.js 和 profile 名（排除 dsh plugin 自己）。
 * 进程命令行只能经 WMI 拿到，借 Windows 自带的 powershell.exe 查；查不到时当作没在运行（只用于提醒）。
 */
function profileProcesses(profile) {
  const command = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; @(Get-CimInstance Win32_Process -Filter \"Name='DeepSeek Harness.exe'\" | Select-Object ProcessId,CommandLine) | ConvertTo-Json -Compress";
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0 || !result.stdout.trim()) return [];
  let processes;
  try {
    processes = [].concat(JSON.parse(result.stdout));
  } catch {
    return [];
  }
  const dir = profileDir(profile).toLowerCase();
  const escaped = profile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const namePattern = new RegExp(`(^|\\s)(--profile\\s+)?"?${escaped}"?(\\s|$)`, 'i');
  return processes.filter(({ CommandLine }) => {
    const line = String(CommandLine ?? '');
    const lower = line.toLowerCase();
    if (lower.includes('dsh-desktop-host\\lib\\index.js')) return lower.includes(dir);
    const at = lower.indexOf('dsh-desktop-host\\lib\\cli.js');
    if (at < 0) return false;
    const rest = line.slice(at + 'dsh-desktop-host\\lib\\cli.js'.length).replace(/^"/, '').trim();
    return !/(^|\s)plugin(\s|$)/.test(rest) && namePattern.test(rest);
  });
}

/**
 * DSH 要求改 desktop profile 的插件前完全退出桌面版（运行中的宿主会和 pnpm 抢 node_modules）；
 * web / CLI 正在运行时装上的插件也要重启才加载。这里等用户关掉，或放弃这个 profile。
 */
async function waitProfileIdle(profile) {
  for (;;) {
    const running = profileProcesses(profile);
    if (running.length === 0) return true;
    if (profile === 'desktop') warn('DSH 桌面版正在运行。请完全退出（包括托盘图标里的"退出"）后再继续。');
    else warn(`有 DSH 进程正在使用 ${profile} profile（PID ${running.map((p) => p.ProcessId).join(', ')}），请先关掉它。`);
    const answer = await ask('关掉后按回车重试；输入 s 跳过这个 profile：');
    if (answer === null || /^s/i.test(answer.trim())) return false;
  }
}

/** cmd 的参数引号：路径里有空格，dsh.cmd 必须经 cmd.exe 运行（Node 不允许不经 shell 直接 spawn .cmd）。 */
function cmdQuote(value) {
  if (/[%"]/.test(value)) throw new Error(`路径里含有 cmd 无法安全传递的字符（% 或 "）：${value}`);
  return /[\s&|<>^()]/.test(value) ? `"${value}"` : value;
}

let dshCli;
/** 调 dsh plugin；pnpm 的输出直接显示在控制台。返回是否成功。 */
function runDshPlugin(profile, args) {
  console.log(paint(90, `  > dsh plugin --profile ${profile} ${args.join(' ')}`));
  const line = [dshCli, 'plugin', '--profile', profile, ...args].map(cmdQuote).join(' ');
  const result = spawnSync(line, { shell: true, stdio: 'inherit' });
  return result.status === 0;
}

// ---------- 三个动作 ----------

function showStatus(profile) {
  const dir = profileDir(profile);
  step(`${profile}  ${dir}`);
  const manifest = readManifest(profile);
  if (!manifest) {
    warn('尚未创建（安装时会自动创建；desktop 需要先打开一次桌面版）');
    return;
  }
  const spec = dependenciesOf(manifest)[PLUGIN.name];
  if (spec === undefined) {
    console.log(`  ${PLUGIN.name} 未安装`);
    return;
  }
  const installedManifest = join(dir, 'node_modules', PLUGIN.name, 'package.json');
  const version = existsSync(installedManifest) ? `v${readJson(installedManifest).version}` : '';
  console.log(`  ${PLUGIN.name} 已安装 ${version}`);
  if (!bundlesOf(manifest).includes(PLUGIN.name)) warn('已在 DSH 里停用');
  if (!specPointsHere(spec, PLUGIN)) warn(`安装来源：${spec}`);
  console.log(`  ${copyIsCurrent(PLUGIN, profile) ? '与归档源码一致' : '与归档源码不同'}`);
}

function restoreDisabled(profile) {
  const manifest = readManifest(profile);
  if (!manifest) throw new Error('安装后的 profile package.json 不存在');
  const bundles = bundlesOf(manifest);
  if (!bundles.includes(PLUGIN.name)) return;
  manifest.dsh.profile.bundles = bundles.filter((name) => name !== PLUGIN.name);
  const file = join(profileDir(profile), 'package.json');
  // 重读并原子替换，保留 CLI 写入的其它依赖和元数据。
  const temp = `${file}.install-magpie-${process.pid}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

export async function installInto(profile, { waitIdle = waitProfileIdle, runPlugin = runDshPlugin } = {}) {
  step(`安装到 ${profile}`);
  if (!(await waitIdle(profile))) {
    warn('已跳过');
    return false;
  }
  const manifest = readManifest(profile);
  if (!manifest && profile === 'desktop') {
    bad('desktop profile 还没初始化：请先打开一次 DSH 桌面版，再完全退出，然后重新运行本脚本。');
    return false;
  }
  const spec = dependenciesOf(manifest)[PLUGIN.name];
  const refresh = spec !== undefined;
  const disabled = refresh && !bundlesOf(manifest).includes(PLUGIN.name);
  if (specPointsHere(spec, PLUGIN) && copyIsCurrent(PLUGIN, profile)) {
    ok(`${PLUGIN.name} 已与归档源码一致`);
    return true;
  }
  if (refresh) {
    console.log('  先移除旧拷贝，再从归档目录安装。DSH 会保留 cordis.patch.yml 中的插件配置。');
    if (!runPlugin(profile, ['remove', PLUGIN.name])) {
      bad('移除旧拷贝失败（详见上面的输出）。');
      return false;
    }
  }
  const installed = runPlugin(profile, ['add', `file:${PLUGIN.dir}`]);
  // CLI 可能先写入依赖，再在后续检查中报错。
  try {
    if (disabled) restoreDisabled(profile);
  } catch (error) {
    bad(`恢复插件停用状态失败：${error instanceof Error ? error.message : String(error)}。请在 DSH 中检查插件开关。`);
    return false;
  }
  if (!installed) {
    bad('安装失败（详见上面的输出），排除问题后可重新运行本脚本。');
    return false;
  }
  ok(`已安装：${PLUGIN.name}${disabled ? '（保持停用）' : ''}`);
  return true;
}

async function uninstallFrom(profile) {
  step(`从 ${profile} 卸载`);
  if (!(await waitProfileIdle(profile))) {
    warn('已跳过');
    return false;
  }
  if (!(PLUGIN.name in dependenciesOf(readManifest(profile)))) {
    ok('没有要卸载的插件');
    return true;
  }
  if (!runDshPlugin(profile, ['remove', PLUGIN.name])) {
    bad('卸载失败（详见上面的输出）');
    return false;
  }
  ok(`已卸载：${PLUGIN.name}`);
  console.log('  插件在 cordis.patch.yml 里的配置行没有删除，重新安装后沿用；不需要的话可以在 DSH 设置里清理。');
  return true;
}

// ---------- 参数解析 ----------

const ACTIONS = ['install', 'uninstall', 'status'];

function resolveProfiles(value) {
  const result = [];
  for (const item of value.split(',')) {
    let key = item.trim().toLowerCase();
    if (!key) continue;
    if (key === 'cli') key = 'headless';
    // 与 DSH 的 resolveProfileDir 校验一致：profile 名只能是一级目录名
    if (key !== 'all' && (/[\\/]/.test(key) || key === '.' || key === '..' || key === 'node_modules')) throw new Error(`无效的 profile 名：${item}`);
    for (const name of key === 'all' ? PROFILE_CHOICES.map((choice) => choice.name) : [key]) {
      if (!result.includes(name)) result.push(name);
    }
  }
  return result;
}

const HELP = `用法：install-plugins.cmd [--action install|uninstall|status] [--profiles desktop|web|cli|all|<其它 profile 名>] [--yes]
只处理 ${PLUGIN.name}。不带参数时逐项询问；--profiles 可用逗号分隔多个值。`;

async function main() {
  const { values } = parseArgs({
    options: {
      action: { type: 'string' },
      profiles: { type: 'string' },
      yes: { type: 'boolean', short: 'y' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (values.action !== undefined && !ACTIONS.includes(values.action)) throw new Error(`未知操作：${values.action}\n${HELP}`);
  if (!existsSync(join(PLUGIN.dir, 'package.json'))) {
    throw new Error(`找不到插件目录 ${PLUGIN.dir}。本脚本需要放在插件目录的 scripts\\ 下运行。`);
  }
  dshCli = resolveDshCli();

  console.log(`DSH Magpie 归档安装脚本   目录：${PLUGIN.dir}`);
  warn('本插件已停止维护，请使用 Magpie 原生接入。https://usemagpie.ai/');
  console.log(`DSH_HOME：${dshHome()}`);

  const action = values.action ?? ACTIONS[await choose('要做什么？', ['安装 / 更新', '卸载', '查看安装状态'])];

  let profiles;
  if (values.profiles !== undefined) {
    profiles = resolveProfiles(values.profiles);
  } else {
    const index = await choose('选择 DSH（profile）：', [...PROFILE_CHOICES.map((choice) => choice.title), '全部三个']);
    profiles = index === PROFILE_CHOICES.length ? PROFILE_CHOICES.map((choice) => choice.name) : [PROFILE_CHOICES[index].name];
  }
  if (profiles.length === 0) throw new Error('没有选中任何 profile');

  if (action === 'status') {
    for (const profile of profiles) showStatus(profile);
    return 0;
  }

  console.log(`\n将要${action === 'install' ? '安装/更新' : '卸载'}：${PLUGIN.name}`);
  console.log(`目标 profile：${profiles.join(', ')}`);
  if (!values.yes && !(await confirm('确认执行？'))) {
    console.log('已取消');
    return 1;
  }

  const failed = [];
  for (const profile of profiles) {
    const done = action === 'install' ? await installInto(profile) : await uninstallFrom(profile);
    if (!done) failed.push(profile);
  }
  console.log('');
  if (failed.length > 0) {
    bad(`未完成的 profile：${failed.join(', ')}`);
    return 1;
  }
  ok('全部完成。重启 DSH 后生效（桌面版要完全退出再打开；dsh web / dsh headless 重新启动即可）。');
  return 0;
}

// 仅 CLI 入口执行，允许测试直接导入；显式退出以关闭交互 readline。
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then(
  (code) => process.exit(code),
  (error) => {
    bad(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
