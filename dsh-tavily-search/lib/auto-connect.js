import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';

const BUNDLE = '@zhiqiangme/dsh-tavily-search';
const DEFAULT_SEARCH = 'deepseek-search-api';
const LEGACY_CREDENTIAL = 'DSH_TAVILY_SEARCH_PLACEHOLDER';

function bundleSelected(dir) {
  // startedBundles 只记录宿主启动时的组合。热安装后以 profile 清单为准。
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  return manifest.dsh?.profile?.bundles?.includes(BUNDLE) === true;
}

function canSelectTavily(configuration, web, current, resolved) {
  const inheritedProvider = web.inherited.searchProvider;
  // 新版 DSH 未声明 searchProvider 时，运行时按模型线路选择内置搜索。
  if (Object.hasOwn(web.override, 'searchProvider') ||
      (inheritedProvider !== undefined && inheritedProvider !== DEFAULT_SEARCH) ||
      current.searchProvider !== inheritedProvider ||
      process.env.DSH_WEB_SEARCH_PROVIDER !== undefined) return false;

  // 旧版 Tavily 接入和单独配置过的 DeepSeek Search API 都是已有的使用方式。
  for (const { entry, override } of configuration) {
    switch (entry.options.id) {
      case 'web-deepseek-api':
        if (override.searchBaseURL || override.searchApiKeyEnv ||
            override.apiKeyEnv === LEGACY_CREDENTIAL || override.baseURL === resolved.apiEndpoint) return false;
        break;
      case 'web-search-deepseek':
        if (override.apiKeyEnv === LEGACY_CREDENTIAL || override.baseURL === resolved.endpoint) return false;
        break;
    }
  }
  return true;
}

// DSH 在 search 和 searchReady 入口同步选路，等进入 Tavily 提供方再等待已经太晚。
// 仅在首次初始化期间暂缓这两个调用，不阻塞插件加载。恢复后仍由宿主按最新配置选路。
function deferSearchSelection(service, signal, booting) {
  const released = new AbortController();
  const restore = [];
  function release() {
    signal.removeEventListener('abort', release);
    for (const undo of restore.splice(0)) undo();
    released.abort();
  }

  for (const key of ['search', 'searchReady']) {
    const original = service?.[key];
    if (typeof original !== 'function') continue;
    const own = Object.getOwnPropertyDescriptor(service, key);
    async function deferred(...args) {
      const requestSignal = key === 'search' ? args[1] : undefined;
      // DSH 同步依次触发 onReady。让更早注册的回调先等本轮通知结束；
      // 若仍处于挂载阶段，不能反过来等待依赖挂载完成的 onReady。
      if (booting()) await Promise.resolve();
      if (!booting() && !released.signal.aborted) await once(released.signal, 'abort', { signal: requestSignal });
      requestSignal?.throwIfAborted();
      return Reflect.apply(original, this, args);
    }
    if (!Reflect.defineProperty(service, key, {
      value: deferred, configurable: true, writable: true, enumerable: own?.enumerable ?? false,
    })) continue;
    restore.push(() => {
      // Cordis 读取方法会返回代理。比较描述符，避免误删后来挂载的其他插件的方法。
      if (Object.getOwnPropertyDescriptor(service, key)?.value !== deferred) return;
      if (own) Reflect.defineProperty(service, key, own);
      else Reflect.deleteProperty(service, key);
    });
  }
  signal.addEventListener('abort', release, { once: true });
  return release;
}

/** 每个 profile 首次加载时处理一次，保留用户之后在任一设置页做出的选择。 */
export async function autoConnect({ profile, ready, editor, webService, providerId, resolved, signal }) {
  // 临时 overlay 装载的提供方不能写成持久默认值。
  if (!profile?.dir || typeof editor?.configuration !== 'function' || typeof editor.edit !== 'function') return;
  const marker = join(profile.dir, '.dsh-tavily-search-initialized');
  if (signal.aborted || existsSync(marker) || !bundleSelected(profile.dir)) return;

  let booting = typeof ready?.onReady === 'function';
  const release = deferSearchSelection(webService, signal, () => booting);
  try {
    if (booting) {
      const started = Promise.withResolvers();
      const cancel = ready.onReady(() => {
        booting = false;
        started.resolve();
      });
      signal.addEventListener('abort', started.resolve, { once: true });
      await started.promise;
      signal.removeEventListener('abort', started.resolve);
      cancel?.();
    } else {
      // 旧宿主没有 appReady，仍将配置编辑推迟到本轮挂载结束。
      await setImmediate();
    }
    if (signal.aborted || existsSync(marker) || !bundleSelected(profile.dir)) return;
    await selectProvider({ profile, editor, providerId, resolved, signal, marker });
  } finally {
    release();
  }
}

async function selectProvider({ profile, editor, providerId, resolved, signal, marker }) {
  const entries = editor.configuration();
  const web = entries.find(({ entry }) => entry.options.name === '@deepseek-ai/dsh-web' && entry.options.id === 'web');
  if (!web) return;
  if (canSelectTavily(entries, web, web.entry.options.config ?? {}, resolved)) {
    const skipped = new Error('Search settings changed during Tavily setup');
    try {
      await editor.edit(web.entry, (current) => {
        // change 在 DSH 的 profile 锁内运行，安装期间保存的新设置优先。
        if (signal.aborted || existsSync(marker) || !bundleSelected(profile.dir)) throw skipped;
        const latest = editor.configuration();
        const active = latest.find(({ entry }) => entry === web.entry);
        if (!active || !canSelectTavily(latest, active, current, resolved)) throw skipped;
        return { ...current, searchProvider: providerId };
      });
    } catch (error) {
      if (error !== skipped) throw error;
      if (signal.aborted || !bundleSelected(profile.dir)) return;
    }
  }

  // 只有读取到已有选择或成功保存后才标记，保存失败可以在下次加载时重试。
  try {
    await writeFile(marker, '', { flag: 'wx' });
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
  }
}
