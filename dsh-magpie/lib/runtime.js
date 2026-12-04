import { INSTANT_FIELDS, isAutoRouteEnabled, KEY_REF, LOCAL_KEY, PACKAGE_NAME, PLUGIN_ID, PROVIDER_ID, isLocal, object, resolveConfig, revision } from './config.js';
import { credential, findEntry, catalogModels, requestGateway, syncModels, LLM_PACKAGE } from './models.js';
import { PROVIDER_NAMES, keepOrderIndexes, normalizeDisplayName, sortModelIndexes, withoutFreeLabel } from './names.js';
import { modelProvider, planAutoRoute } from './auto-route.js';
import { MagpieBackend } from './backend.js';
import { conversationBlock } from './auto-update.js';
import { createMagpieRouter } from './router.js';
import { sessionKey } from './channel-load.js';
import { createMagpieSearchProvider, SEARCH_PROVIDER_ID } from './search.js';
import { validSearchKeyRef } from './web-ui.js';
import { WEB_UI_ENTRY } from './web-proxy.js';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// 本机网关正常时几十毫秒内应答；状态检查会定时重复，超时设短免得卡片长时间显示“检查中”。
const STATUS_TIMEOUT = 2_000;

export function hostService(ctx, name, usable = (value) => value !== undefined) {
  const candidates = [];
  try { candidates.push(ctx?.[name]); } catch { /* 宿主服务可能尚未挂载。 */ }
  try { candidates.push(ctx?.get?.(name)); } catch { /* 兼容没有 getter 的宿主。 */ }
  return candidates.find((value) => value != null && usable(value));
}

export class ModelManager {
  constructor(ctx, raw, { env = process.env, fetchImpl = fetch, backend } = {}) {
    this.ctx = ctx;
    this.config = resolveConfig(raw);
    // 同步失败后的重试仍需知道上一轮名称派生 ID；只有完整成功才推进这份快照。
    this.lastSyncedConfig = this.config;
    this.env = env;
    this.fetch = fetchImpl;
    this.backend = backend ?? new MagpieBackend({ env, credentials: () => this.credentials });
    this.pending = Promise.resolve();
    this.disposed = false;
    this.searchAbort = new AbortController();
    this.searchProvider = createMagpieSearchProvider(this);
    this.routeReady = Promise.resolve();
    this.router = createMagpieRouter({ current: () => this.current(), credentials: () => this.credentials, env: this.env, fetchImpl: (...args) => this.fetch(...args),
      orderStatePath: this.backend.paths?.cache ? join(this.backend.paths.cache, 'channel-order.json') : undefined,
      loadQuotas: (config, key) => requestGateway(config.baseURL, '/v1/magpie/quotas', key, this.fetch, 3_000),
      onOrderError: (message) => (this.ctx.logger ?? console).warn(`[dsh-magpie] ${message}`),
      runningSessions: () => {
        const registry = hostService(this.ctx, 'agents');
        const agents = registry?.list?.();
        if (!Array.isArray(agents)) return undefined;
        const running = new Map();
        for (const agent of agents) {
          if (agent?.status !== 'running') continue;
          const id = sessionKey(agent.id);
          if (!id) continue;
          let turn;
          try {
            // DSH 会话投影使用 turn/start 的事件序号区分轮次，工具步骤只推进 step。
            const seq = registry.turnBoundaryOf?.(agent.session)?.openTurnStartSeq;
            if (Number.isSafeInteger(seq) && seq >= 0) turn = seq;
          } catch { /* 宿主没有可用的轮次投影时仍按会话统计负载。 */ }
          running.set(id, turn);
        }
        return running;
      },
    });
  }
  get editor() { return hostService(this.ctx, 'configEditor'); }
  get credentials() { return hostService(this.ctx, 'credentials'); }
  conversationBlock() { return conversationBlock(hostService(this.ctx, 'agents')); }
  current() {
    const entry = findEntry(this.editor, PACKAGE_NAME, PLUGIN_ID);
    return entry ? resolveConfig(entry.options.config) : this.config;
  }
  webSearchStatus() {
    const entry = findEntry(this.editor, '@deepseek-ai/dsh-web', 'web');
    const config = this.current();
    return {
      available: this.searchRegistered === true && config.enabled,
      editable: Boolean(entry && typeof this.editor?.edit === 'function'),
      localKeyEntry: config.enabled && isLocal(config.baseURL),
      provider: entry?.options.config?.searchProvider ?? this.env.DSH_WEB_SEARCH_PROVIDER ?? null,
      id: SEARCH_PROVIDER_ID,
    };
  }
  tavilySignal(signal) {
    const config = this.current();
    if (!config.enabled || !isLocal(config.baseURL)) throw new Error('请在对应的 Magpie 实例中管理 Tavily 密钥');
    return signal ? AbortSignal.any([signal, this.searchAbort.signal]) : this.searchAbort.signal;
  }
  async selectWebSearch(enabled, previous) {
    if (typeof enabled !== 'boolean' || (previous !== null && typeof previous !== 'string')) throw new Error('搜索提供方选择无效');
    const editor = this.editor;
    const entry = findEntry(editor, '@deepseek-ai/dsh-web', 'web');
    if (!entry || typeof editor?.edit !== 'function' || (enabled && !this.webSearchStatus().available)) throw new Error('宿主网页搜索服务尚未就绪');
    await editor.edit(entry, (raw, inherited) => {
      // 与内置网页搜索设置共用同一把 profile 锁，避免旧卡片覆盖用户刚切换的提供方。
      const current = raw.searchProvider ?? this.env.DSH_WEB_SEARCH_PROVIDER ?? null;
      if (current !== previous || (!enabled && current !== SEARCH_PROVIDER_ID)) {
        const error = new Error('DSH 搜索提供方已更改，请重新载入后再操作'); error.status = 409; throw error;
      }
      if (enabled) return { ...raw, searchProvider: SEARCH_PROVIDER_ID };
      const fallback = inherited?.searchProvider ?? this.env.DSH_WEB_SEARCH_PROVIDER;
      if (fallback === SEARCH_PROVIDER_ID) throw new Error('Magpie 是当前部署的默认搜索，请在 DSH「网页搜索与获取」中选择其它提供方');
      const { searchProvider: _override, ...next } = raw;
      return inherited?.searchProvider === undefined ? next : { ...next, searchProvider: inherited.searchProvider };
    });
    return { ok: true, webSearch: this.webSearchStatus() };
  }
  providerIds() {
    const models = findEntry(this.editor, LLM_PACKAGE)?.options?.config?.providers?.[PROVIDER_ID]?.models ?? [];
    return models.map((row) => row?.id).filter((id) => typeof id === 'string');
  }
  enqueue(run) {
    const work = this.pending.then(() => {
      if (this.disposed) throw new Error('插件已关闭');
      return run();
    });
    this.pending = work.catch(() => {});
    return work;
  }
  async describe() {
    const config = this.current();
    const saved = await this.credentials?.resolve?.(KEY_REF);
    const llm = findEntry(this.editor, '@deepseek-ai/dsh-llm-pi-ai');
    const allGroups = planAutoRoute(config, { all: true });
    const autoRouteGroups = allGroups.entries.map((entry) => ({
      id: entry.id,
      name: withoutFreeLabel(normalizeDisplayName(entry.name)),
      members: (allGroups.routes.get(entry.id) ?? []).map((row) => ({
        id: row.id, name: row.name, provider: modelProvider(row),
      })),
    }));
    return {
      ok: true, config, revision: revision(config), lastSync: this.lastSync, providerNames: PROVIDER_NAMES, autoRouteGroups, channelStatus: this.router.channelStatus(), modelRefresh: this.modelRefresh?.status(),
      backend: await this.backend.describe(config.magpiePath), magpieSettings: this.backend.settings?.(), webSearch: this.webSearchStatus(),
      keyConfigured: Boolean(this.env[KEY_REF] || (saved?.value && saved.value !== LOCAL_KEY)),
      keyWritable: !this.env[KEY_REF] && (await this.credentials?.describe?.(KEY_REF))?.writable !== false,
      editable: Boolean(findEntry(this.editor, PACKAGE_NAME, PLUGIN_ID)),
      nativeProviders: Object.keys(object(llm?.options.config?.providers)).filter((id) => ['magpie', 'magpie-responses', 'magpie-anthropic'].includes(id)),
    };
  }
  async refreshCatalog(guard, signal) {
    guard();
    const config = this.current();
    const key = await credential(this.credentials, this.env, config.baseURL);
    const hello = await requestGateway(config.baseURL, '/api/hello', key, this.fetch, 15_000, signal);
    if (hello?.name !== 'magpie') throw new Error('该地址没有返回 Magpie 身份信息');
    const catalog = catalogModels(await requestGateway(config.baseURL, '/v1/models', key, this.fetch, 15_000, signal));
    if (!catalog.length) throw new Error('Magpie 返回空目录，保留现有清单');
    return this.enqueue(async () => {
      guard();
      const entry = findEntry(this.editor, PACKAGE_NAME, PLUGIN_ID);
      if (!entry || typeof this.editor?.edit !== 'function') throw new Error('宿主 configEditor 尚未就绪');
      let saved;
      await this.editor.edit(entry, (raw) => {
        guard();
        const latest = resolveConfig(raw);
        if (latest.baseURL !== config.baseURL) throw new Error('网关地址已更改，稍后重新刷新');
        const incoming = new Map(catalog.map((row) => [row.id, row]));
        // 后台刷新保留最新勾选、显示名与顺序，以及手工/暂时不在目录中的模型；新模型只追加且不勾选。
        const models = latest.models.map((row) => {
          const fresh = incoming.get(row.id); incoming.delete(row.id);
          if (!fresh) return row;
          const merged = { ...row, ...fresh, name: row.name, enabled: row.enabled };
          // 上下文缩小时，目录未再提供的旧输出上限可能已不合法，不能让它阻断整个每日同步。
          if (merged.contextWindow && merged.maxTokens >= merged.contextWindow) delete merged.maxTokens;
          return merged;
        }).concat([...incoming.values()]);
        saved = resolveConfig({ ...latest, models });
        if (isDeepStrictEqual(latest, saved)) return raw;
        const next = { ...object(raw), ...saved };
        delete next.autoRoute;
        return next;
      });
      this.config = saved;
      guard();
      const result = await this.sync(saved);
      if (!result.ok) throw new Error('同步到 DSH 未完成');
      return result;
    });
  }
  async sync(config = this.current(), previousConfig = this.lastSyncedConfig) {
    try {
      if (isAutoRouteEnabled(config)) await this.routeReady;
      // 路由地址优先用 registerPanel 登记的（含旧端口兼容监听）；webServer 已就绪但面板尚未登记时现取。
      const routeOrigin = () => this.routeOrigin ?? hostService(this.ctx, 'webServer', (value) => typeof value?.getOrigin === 'function')?.getOrigin();
      // provider 可能已在引用修复失败时更新，不能用失败后的 ID 反推旧方案。
      const previousProviderIds = this.lastSyncedProviderIds ?? this.providerIds();
      // 首次尝试也要先固定快照；否则 refs 失败后的重试会读到刚更新的 provider。
      if (this.lastSyncedProviderIds === undefined && findEntry(this.editor, LLM_PACKAGE)) this.lastSyncedProviderIds = previousProviderIds;
      const result = await syncModels(config, { editor: this.editor, credentials: this.credentials, env: this.env, routeOrigin, previousConfig, previousProviderIds });
      const lastSync = result.refs?.state === 'failed'
        ? { ok: false, ...result, reason: `模型清单已更新，但旧模型引用修复失败：${result.refs.reason}` }
        : { ok: true, ...result };
      if (lastSync.ok) {
        this.lastSyncedConfig = config;
        this.lastSyncedProviderIds = this.providerIds();
      }
      return (this.lastSync = lastSync);
    } catch (error) {
      return (this.lastSync = { ok: false, reason: error.message });
    }
  }
  assertRevision(expected, config = this.current()) {
    if (typeof expected !== 'string' || expected !== revision(config)) {
      const error = new Error('配置已在其它页面改变，请重新载入后保存');
      error.status = 409;
      throw error;
    }
  }
  /** 开关和下拉改完即生效：只改这些字段，不带上卡片里未保存的连接设置和模型草稿。 */
  async patch(raw, expected) {
    const patch = object(raw);
    const keys = Object.keys(patch);
    if (!keys.length || keys.some((key) => !INSTANT_FIELDS.includes(key))) throw new Error('只能直接修改开关和下拉设置');
    const entry = findEntry(this.editor, PACKAGE_NAME, PLUGIN_ID);
    if (!entry || typeof this.editor?.edit !== 'function') throw new Error('宿主 configEditor 尚未就绪，无法保存');
    const normalizedPatch = Object.hasOwn(patch, 'autoRoute') && !Object.hasOwn(patch, 'autoRouteMode') && typeof patch.autoRoute === 'boolean'
      ? { ...patch, autoRouteMode: patch.autoRoute ? 'all' : 'off' }
      : patch;
    let config;
    await this.editor.edit(entry, (current) => {
      // 返回的新版本号会用于后续保存，不能让旧草稿借即时开关绕过冲突检查。
      this.assertRevision(expected, resolveConfig(current));
      config = resolveConfig({ ...resolveConfig(current), ...normalizedPatch });
      const next = { ...object(current), ...config };
      delete next.autoRoute;
      return next;
    });
    this.config = config;
    if (patch.autoLightweight === true) this.backend.ensureLightweight?.();
    // 同步开关、自动路由和上下文上限会直接影响写入 DSH 的模型目录，改完立即按已保存清单重写。
    const sync = keys.some((key) => ['syncEnabled', 'autoRoute', 'autoRouteMode', 'autoRouteChannelFilter', 'autoRouteChannels', 'autoRouteModelFilter', 'autoRouteModels', 'autoRouteCustomChannels', 'autoRouteCustomModels', 'contextWindowLimit'].includes(key)) ? await this.sync(config) : undefined;
    // describe 等待期间可能又有其它页面保存；只返回本次锁内写入的配置及版本给草稿续用。
    return { ...await this.describe(), config, revision: revision(config), saved: true, ...(sync ? { sync } : {}) };
  }
  async handle(body, signal) {
    if (body.action === 'channel-status') return { ok: true, channelStatus: this.router.channelStatus() };
    if (body.action === 'channel-recover') return this.enqueue(() => ({ ok: true, channelStatus: this.router.recoverChannel(body.provider, body.token) }));
    if (body.action === 'search-select') return this.enqueue(() => this.selectWebSearch(body.enabled, body.previous));
    if (body.action === 'search-key-list') {
      const keys = await this.backend.web.tavilyKeys(body.fresh === true, this.tavilySignal(signal));
      return { ok: true, keys };
    }
    if (body.action === 'search-key-add') {
      const key = typeof body.key === 'string' ? body.key.trim() : '';
      if (!/^[!-~]{1,1024}$/.test(key) || key.includes(',')) throw new Error('请输入一个有效的 Tavily API Key');
      return this.enqueue(async () => {
        const added = await this.backend.web.addTavilyKey(key, this.tavilySignal(signal));
        return { ok: true, added };
      });
    }
    if (body.action === 'search-key-remove') {
      if (!validSearchKeyRef(body.ref)) throw new Error('无效的 Tavily 密钥标识');
      return this.enqueue(async () => {
        await this.backend.web.removeTavilyKey(body.ref, this.tavilySignal(signal));
        return { ok: true };
      });
    }
    if (body.action === 'search-test') {
      return { ok: true, result: await this.searchProvider.search({ query: body.query }, signal) };
    }
    if (['backend-status', 'backend-check', 'backend-install', 'backend-open', 'web-ensure'].includes(body.action)) {
      const config = this.current();
      const path = body.magpiePath ?? config.magpiePath;
      const { autoLightweight: lightweight, startMode } = config;
      if (body.action === 'backend-check') await this.backend.check(path);
      if (body.action === 'backend-install') this.backend.install(path, { lightweight, startMode, getStartMode: () => this.current().startMode, guard: () => this.conversationBlock() });
      if (body.action === 'backend-open') await this.backend.open(path, { lightweight, startMode });
      if (body.action === 'web-ensure') {
        if (!isLocal(config.baseURL)) throw new Error('内嵌 Magpie 页面仅支持本机 Magpie，远程网关请在浏览器中打开');
        await this.backend.ensureWeb(path, { lightweight, startMode, signal });
      }
      return {
        ok: true,
        ...(body.action === 'backend-open' ? { opened: startMode } : {}),
        ...(body.action === 'web-ensure' ? { ready: true, proxyPath: WEB_UI_ENTRY } : {}),
        backend: await this.backend.describe(path),
        magpieSettings: this.backend.settings?.(),
      };
    }
    if (body.action === 'status') {
      // 卡片标题处的网关状态：短超时，读不到就算未连接，不报错。
      const config = this.current();
      let gateway = { online: false };
      try {
        const key = await credential(this.credentials, this.env, config.baseURL);
        const hello = await requestGateway(config.baseURL, '/api/hello', key, this.fetch, STATUS_TIMEOUT);
        if (hello?.name === 'magpie') gateway = { online: true, version: hello.version ?? null };
      } catch { /* 网关离线仍可读取插件状态。 */ }
      return { ok: true, channelStatus: this.router.channelStatus(), modelRefresh: this.modelRefresh?.status(), webSearch: this.webSearchStatus(), gateway };
    }
    if (body.action === 'magpie-settings') {
      // 直接写 Magpie 自己的设置，不属于插件配置，也不需要版本号。
      return { ok: true, magpieSettings: this.backend.updateSettings({ lightweight: body.lightweight, keepAwake: body.keepAwake }) };
    }
    if (body.action === 'patch') return this.enqueue(() => this.patch(body.patch, body.revision));
    if (body.action === 'check') {
      const config = resolveConfig({ ...this.current(), baseURL: body.baseURL ?? this.current().baseURL });
      const key = await credential(this.credentials, this.env, config.baseURL, body.apiKey);
      const hello = await requestGateway(config.baseURL, '/api/hello', key, this.fetch);
      if (hello?.name !== 'magpie') throw new Error('该地址没有返回 Magpie 身份信息');
      return { ok: true, version: hello.version };
    }
    if (!['save', 'sync', 'sync-catalog'].includes(body.action)) throw new Error('不支持的操作');
    return this.enqueue(async () => {
      this.assertRevision(body.revision);
      if (body.action === 'sync') return { ok: true, sync: await this.sync(), ...await this.describe() };
      if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) throw new Error('保存需要完整的配置对象');
      const mirror = body.action === 'sync-catalog';
      // 按同步前已保存的完整目录比较 ID，草稿删行、筛选和 DSH 同款合并都不影响新增数量。
      const previousIds = mirror ? new Set(this.current().models.map((model) => model.id)) : undefined;
      let catalogChanges;
      // 全量同步替换草稿模型，允许用户用同步按钮修复尚未填完的手工条目。
      let config = resolveConfig(mirror ? { ...body.config, enabled: true, syncEnabled: true, models: [] } : body.config);
      if (body.apiKey !== undefined && typeof body.apiKey !== 'string') throw new Error('Key 必须是文本');
      const entry = findEntry(this.editor, PACKAGE_NAME, PLUGIN_ID);
      if (!entry || typeof this.editor?.edit !== 'function') throw new Error('宿主 configEditor 尚未就绪，无法保存');
      const key = body.apiKey?.trim();
      if (key && (this.env[KEY_REF] || typeof this.credentials?.set !== 'function' || (await this.credentials.describe?.(KEY_REF))?.writable === false)) {
        throw new Error('DSH 凭据不可写，未保存');
      }
      if (mirror) {
        const gatewayKey = await credential(this.credentials, this.env, config.baseURL, body.apiKey);
        const hello = await requestGateway(config.baseURL, '/api/hello', gatewayKey, this.fetch);
        if (hello?.name !== 'magpie') throw new Error('该地址没有返回 Magpie 身份信息');
        const catalog = catalogModels(await requestGateway(config.baseURL, '/v1/models', gatewayKey, this.fetch));
        catalogChanges = { added: catalog.filter((model) => !previousIds.has(model.id)).length };
        const draft = Array.isArray(body.config.models) ? body.config.models : [];
        // 全量同步只替换目录内容，不清空用户已做的选择；新出现的模型保持目录导入时的未勾选状态。
        // 草稿里的 enabled 可能尚未保存，因此以本次卡片提交为准；缺省值沿用手工模型默认勾选的兼容规则。
        const selections = new Map(draft.filter((m) => typeof m?.id === 'string').map((m) => [m.id.trim(), m.enabled !== false]));
        // 默认按模型名称排好再保存，与卡片「按模型排序」一致；用户手动排过序时保留卡片上的现有顺序，新模型接在末尾。
        const order = config.manualOrder
          ? keepOrderIndexes(catalog, draft.map((m) => m?.id))
          : sortModelIndexes(catalog, 'model');
        config = resolveConfig({ ...config, models: order.map((index) => ({ ...catalog[index], enabled: selections.get(catalog[index].id) ?? false })) });
      }
      // 在宿主锁内核对版本，旧页面不能覆盖其它页面刚保存的模型清单。
      await this.editor.edit(entry, (raw) => {
        this.assertRevision(body.revision, resolveConfig(raw));
        const next = { ...object(raw), ...config };
        // 空路径和已废弃的旧布尔开关在规范化配置中会被省略，合并时主动清除旧字段。
        if (!config.magpiePath) delete next.magpiePath;
        delete next.autoRoute;
        return next;
      });
      this.config = config;
      if (key) {
        try { await this.credentials.set(KEY_REF, key); }
        catch { return { ...await this.describe(), saved: true, ...(catalogChanges ? { catalogChanges } : {}), sync: { ok: false, reason: '清单已保存，Key 保存失败；请重新输入 Key 后同步' } }; }
      }
      const sync = await this.sync(config);
      return { ...await this.describe(), saved: true, sync, ...(catalogChanges ? { catalogChanges } : {}) };
    });
  }
}
