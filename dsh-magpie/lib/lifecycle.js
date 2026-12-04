import { spawnSync } from 'node:child_process';
import { anyMagpieRunning, backendPaths, targetPath } from './backend.js';
import { isLocal } from './config.js';

// 仅在开启退出联动时同步等待；为 PowerShell 和 CIM 冷启动留出余量，同时限制退出耗时。
export const CLOSE_TIMEOUT = 10_000;
// 端口探测只用于判断“已有服务在听”，2 秒足够本机回应。
const PORT_TIMEOUT = 2_000;

/** 本机 Magpie 端口是否已被占用；连接被拒绝视为空闲，超时等无法确定的情况按占用处理，宁可不启动也不重复启动。 */
async function portBusy(baseURL, fetchImpl) {
  try {
    await fetchImpl(`${baseURL}/api/hello`, { signal: AbortSignal.timeout(PORT_TIMEOUT), redirect: 'manual' });
    return true;
  } catch (error) {
    const codes = [error?.code, error?.cause?.code, ...(error?.cause?.errors ?? []).map((e) => e?.code)];
    return !codes.includes('ECONNREFUSED');
  }
}

/**
 * DSH 启动、插件激活时，若本机没有 Magpie 在运行，启动程序路径中的 Magpie。
 * 只处理本机地址，且程序必须能验证为 Magpie；远程地址、未下载或正在下载升级时不动。
 */
export async function autoStartMagpie(manager, { platform = process.platform, fetchImpl = manager.fetch, findRunning = anyMagpieRunning } = {}) {
  const config = manager.config, backend = manager.backend;
  if (!config.autoStart || platform !== 'win32' || !isLocal(config.baseURL)) return { state: 'disabled' };
  if (backend.pending) return { state: 'busy' };
  const path = targetPath(config.magpiePath, backend.paths);
  const local = await backend.local(path);
  if (!local.installed) return { state: 'not-installed', path };
  if (!local.version) return { state: 'unverified', path, reason: local.reason };
  // 已在运行时也写入：运行中的 Magpie 保存设置前会重读文件，不会覆盖这次改动。
  if (config.autoLightweight) backend.ensureLightweight();
  if (await portBusy(config.baseURL, fetchImpl) || await findRunning(path)) return { state: 'running', path };
  if (manager.disposed || backend.pending) return { state: 'busy' };
  return { state: 'started', path, pid: await backend.launchConfigured(path, { startMode: config.startMode }) };
}

export function registerAutoStart(ctx, manager, { start = autoStartMagpie } = {}) {
  const logger = ctx.logger ?? console;
  const run = () => start(manager).then((result) => {
    if (result.state === 'started') logger.info(`[dsh-magpie] 本机未运行 Magpie，已启动 ${result.path}（PID ${result.pid}）`);
    else if (result.state === 'unverified') logger.warn(`[dsh-magpie] ${result.path} 未能验证为 Magpie，未自动启动：${result.reason ?? ''}`);
  }, (error) => logger.warn(`[dsh-magpie] 自动启动 Magpie 失败：${error.message}`));
  // 网页模式首次启动需要把密钥保存到宿主凭据库，等服务就绪再启动。
  if (typeof ctx.inject === 'function') ctx.inject(['credentials'], run);
  else run();
}

// exit 阶段不允许异步等待。固定脚本通过环境变量接收路径和端口，不拼接用户输入。
const CLOSE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$target = [IO.Path]::GetFullPath($env:DSH_MAGPIE_CLOSE_TARGET)
$targetName = [IO.Path]::GetFileName($target).Replace('\', '\\').Replace("'", "\'")
# 只读取可能属于目标实例的进程；名称用于过滤查询，关闭前仍需核对完整路径。
$filter = "Name = '$targetName' OR Name = 'magpie.exe' OR Name = 'magpie-windows-amd64.exe' OR Name = 'magpie-windows-arm64.exe' OR Name = 'magpie-bun.exe'"
$processes = @(Get-CimInstance Win32_Process -Filter $filter -Property ProcessId, ParentProcessId, ExecutablePath, CreationDate)
$magpieCandidates = @()
if ($env:DSH_MAGPIE_CLOSE_EXPLICIT -ne '1' -and $env:DSH_MAGPIE_CLOSE_PORT) {
  $port = [int]$env:DSH_MAGPIE_CLOSE_PORT
  $owners = @(& "$env:SystemRoot\System32\netstat.exe" -ano -p tcp | ForEach-Object {
    $parts = $_.Trim() -split '\s+'
    if ($parts.Count -eq 5 -and $parts[0] -eq 'TCP' -and $parts[1] -match ":$port$" -and $parts[3] -eq 'LISTENING') { [int]$parts[4] }
  })
  foreach ($owner in @($processes | Where-Object { $_.ProcessId -in $owners -and $_.ExecutablePath })) {
    if ([IO.Path]::GetFileName($owner.ExecutablePath) -match '^magpie(?:-windows-(?:amd64|arm64))?\.exe$') {
      $magpieCandidates += $owner
    } elseif ([IO.Path]::GetFileName($owner.ExecutablePath) -eq 'magpie-bun.exe') {
      # 新版网关也可能由 Bun 监听；只沿快照中的父子关系找到 Magpie，不按 Bun 的名称批量关闭。
      $magpieCandidates += @($processes | Where-Object {
        $_.ProcessId -eq $owner.ParentProcessId -and $_.ExecutablePath -and
        $_.CreationDate -le $owner.CreationDate -and
        [IO.Path]::GetFileName($_.ExecutablePath) -match '^magpie(?:-windows-(?:amd64|arm64))?\.exe$'
      })
    }
  }
}
if ($magpieCandidates.Count -eq 0) {
  $magpieCandidates = @($processes | Where-Object { $_.ExecutablePath -and [IO.Path]::GetFullPath($_.ExecutablePath) -eq $target })
}
$closed = @()
$targets = @()
foreach ($candidate in @($magpieCandidates | Sort-Object ProcessId -Unique)) {
  $targets += $candidate
  # 升级后启动的 Bun 托盘/运行时也必须结束；在关闭主程序前固定子进程快照，避免它变为孤儿后漏掉。
  $targets += @($processes | Where-Object {
    $_.ParentProcessId -eq $candidate.ProcessId -and $_.ExecutablePath -and
    $_.CreationDate -ge $candidate.CreationDate -and
    [IO.Path]::GetFileName($_.ExecutablePath) -eq 'magpie-bun.exe'
  })
}
foreach ($candidate in @($targets | Sort-Object ProcessId -Unique)) {
  $current = Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue
  # 再核对 PID 当前的完整路径；只读一次 Path，避免进程退出瞬间二次读取变空导致 GetFullPath 抛错。
  $currentPath = if ($current) { try { $current.Path } catch { $null } } else { $null }
  if ([string]::IsNullOrWhiteSpace($currentPath) -or [IO.Path]::GetFullPath($currentPath) -ne [IO.Path]::GetFullPath($candidate.ExecutablePath)) { continue }
  try { Stop-Process -InputObject $current -ErrorAction Stop }
  catch { if (Get-Process -Id $candidate.ProcessId -ErrorAction SilentlyContinue) { throw }; continue }
  $closed += @{ pid = $candidate.ProcessId; path = $candidate.ExecutablePath }
}
ConvertTo-Json -InputObject @($closed) -Compress
`;

/** 只关闭明确的本机目标；网关自动识别额外限制 Magpie 文件名，避免关闭占用同端口的其它软件。 */
export function closeMagpieSync(config, { env = process.env, platform = process.platform, run = spawnSync } = {}) {
  if (!config.closeOnExit || platform !== 'win32') return [];
  const target = targetPath(config.magpiePath, backendPaths(env));
  const url = new URL(config.baseURL);
  const port = isLocal(url.href) ? url.port || (url.protocol === 'https:' ? '443' : '80') : '';
  const result = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', CLOSE_SCRIPT], {
    windowsHide: true, encoding: 'utf8', timeout: CLOSE_TIMEOUT, maxBuffer: 64 * 1024,
    env: { ...env, DSH_MAGPIE_CLOSE_TARGET: target, DSH_MAGPIE_CLOSE_EXPLICIT: config.magpiePath ? '1' : '0', DSH_MAGPIE_CLOSE_PORT: port },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr?.trim() || `Magpie 退出检查失败（${result.status}）`);
  return JSON.parse(result.stdout.trim() || '[]');
}

const CORDIS_ROOT = Symbol.for('cordis.root');

/**
 * 兼容新旧 Cordis 获取根 Fiber：
 * Cordis 4.2+ 将根上下文改为 `ctx[Symbol.for('cordis.root')]`，直接读 `ctx.root` 会在插件 Proxy 上抛错；
 * 优先读该 Symbol，其次沿 `ctx.fiber.parent` 向上找到自指的根 Fiber，最后回退到旧版 `ctx.root`。
 */
function rootFiber(ctx) {
  const symbolRoot = ctx?.[CORDIS_ROOT];
  if (symbolRoot?.fiber) return symbolRoot.fiber;
  try {
    let fiber = ctx?.fiber;
    const seen = new Set();
    while (fiber && !seen.has(fiber)) {
      seen.add(fiber);
      const parent = fiber.parent?.fiber;
      if (!parent) break;
      if (parent === fiber) return fiber;
      fiber = parent;
    }
  } catch { /* 兼容非标准宿主上下文。 */ }
  try { return ctx?.root?.fiber; }
  catch { return undefined; }
}

/** 普通插件停用/重载只解绑；根上下文关闭或进程正式退出才执行联动。 */
export function registerExitClose(ctx, manager, { hostProcess = process, close = closeMagpieSync } = {}) {
  ctx.effect(() => {
    let attempted = false;
    const onExit = () => {
      if (attempted || !manager.config.closeOnExit) return;
      attempted = true;
      try {
        const closed = close(manager.config, { env: manager.env });
        if (closed.length) (ctx.logger ?? console).info(`[dsh-magpie] DSH 退出，已关闭 Magpie（PID ${closed.map((p) => p.pid).join(', ')}）`);
      } catch (error) { (ctx.logger ?? console).warn(`[dsh-magpie] 退出时关闭 Magpie 失败：${error.message}`); }
    };
    hostProcess.once('exit', onExit);
    return async () => {
      // 当前 Cordis 在根 fiber.dispose() 时先进入 UNLOADING(5)，再卸载插件；插件自身重载时根仍为 ACTIVE(2)。
      if (rootFiber(ctx)?.state === 5) {
        // 升级收尾可能还在异步启动 Magpie；先中止并等待程序任务，避免关闭后又启动一个新进程。
        // 等待期间保留 exit 兜底监听：若宿主超时强退（process.exit），仍能在退出前同步关闭 Magpie。
        // 不依赖不同 effect 的释放顺序；普通插件重载仍只解绑，不触发关闭。
        try { await manager.backend?.dispose(); await manager.pending; }
        finally { hostProcess.removeListener('exit', onExit); onExit(); }
        return;
      }
      hostProcess.removeListener('exit', onExit);
    };
  }, 'dsh-magpie: close on host exit');
}
