import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';

export const PLUGIN_ID = 'dsh-magpie';
export const PACKAGE_NAME = '@zhiqiangme/dsh-magpie';
// Magpie 原生只维护 magpie、magpie-responses、magpie-anthropic；独立 ID 避免白名单被它回写。
export const PROVIDER_ID = 'dsh-magpie';
export const KEY_REF = 'DSH_MAGPIE_API_KEY';
// Magpie 官方约定的本机应用标识；llm-pi-ai 需要凭据有值，所以本机时会写进凭据，但它不是用户保存的 Key。
export const LOCAL_KEY = 'magpie-dsh';
export const APIS = ['openai-completions', 'openai-responses', 'anthropic-messages'];
export const DEFAULT_URL = 'http://127.0.0.1:3425';
// llm-pi-ai 的 reasoningEfforts 只接受这些键；其它值会让整个 provider 配置校验失败。
export const REASONING_LEVELS = Object.freeze(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
// 侧边栏入口：auto 只在清单还没有模型时显示，引导首次配置；always / never 固定显示或隐藏。
export const SIDEBAR_MODES = Object.freeze(['auto', 'always', 'never']);
export const START_MODES = Object.freeze(['web', 'tray']);
export const AUTO_ROUTE_MODES = Object.freeze(['off', 'channel', 'model', 'custom', 'all']);
export const AUTO_ROUTE_FILTERS = Object.freeze(['include', 'exclude']);
// 卡片上的开关和下拉改完即保存；连接设置与模型清单仍走「保存并同步」。
export const INSTANT_FIELDS = Object.freeze(['startMode', 'autoStart', 'autoUpdate', 'dailyModels', 'closeOnExit', 'autoLightweight', 'sidebarEntry', 'syncEnabled', 'autoRoute', 'autoRouteMode', 'autoRouteChannelFilter', 'autoRouteChannels', 'autoRouteModelFilter', 'autoRouteModels', 'autoRouteCustomChannels', 'autoRouteCustomModels', 'contextWindowLimit', 'hideSmallContext', 'smallContextLimit', 'hideNonVision']);
// 统一上下文长度上限默认值（K 按千计）；0 表示不限制。
export const DEFAULT_CONTEXT_WINDOW_LIMIT = 500_000;
export const object = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
/** 判断配置是否启用了任意形式的自动路由（兼容仅写旧布尔字段的配置对象）。 */
export const isAutoRouteEnabled = (config) => (config?.autoRouteMode ?? (config?.autoRoute === true ? 'all' : 'off')) !== 'off';

/** 按统一上限封顶已知上下文窗口；0 表示不限制，小于上限或未知的模型保持原值。 */
export function effectiveContextWindow(contextWindow, limit = DEFAULT_CONTEXT_WINDOW_LIMIT) {
  if (!contextWindow) return undefined;
  return limit > 0 ? Math.min(contextWindow, limit) : contextWindow;
}

export function gatewayURL(value = DEFAULT_URL) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('网关地址必须是 HTTP(S) 地址，不能包含账号、查询参数或片段');
  }
  return url.href.replace(/\/+$/, '').replace(/\/v1$/, '');
}

export function isLocal(url) {
  const host = new URL(url).hostname;
  return host === 'localhost' || host === '[::1]' || /^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(host);
}

function text(value, label, max, fallback) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f]/.test(value)) {
    throw new Error(`${label}必须是 1–${max} 个字符的文本`);
  }
  return value.trim();
}

function positive(value, label) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`${label}必须是正整数`);
  return n;
}

function stringList(value, label, maxItemLength) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 512) throw new Error(`${label}必须是数组，最多 512 项`);
  return [...new Set(value.map((item) => text(item, label, maxItemLength)))];
}

export function normalizeModel(raw) {
  const row = object(raw);
  const id = text(row.id, '模型 ID', 512);
  const name = text(row.name === '' ? undefined : row.name, '模型名称', 200, id);
  const contextWindow = positive(row.contextWindow, '上下文窗口');
  const maxTokens = positive(row.maxTokens, '最大输出');
  if (contextWindow && maxTokens && maxTokens >= contextWindow) throw new Error(`${id} 的最大输出必须小于上下文窗口`);
  if (row.enabled !== undefined && typeof row.enabled !== 'boolean') throw new Error('模型勾选状态必须是布尔值');
  const input = row.input ?? ['text'];
  if (!Array.isArray(input) || !input.includes('text') || input.some((x) => !['text', 'image'].includes(x))) {
    throw new Error('输入能力必须包含 text，可选 image');
  }
  const efforts = row.reasoningEfforts ?? [];
  if (!Array.isArray(efforts) || efforts.some((x) => !REASONING_LEVELS.includes(x))) {
    throw new Error(`思考档位只能使用 ${REASONING_LEVELS.join('、')}`);
  }
  // llm-pi-ai 拒绝只声明 off 的模型；不支持思考时应留空。
  if (efforts.length && efforts.every((x) => x === 'off')) throw new Error('思考档位不能只有 off，不支持思考请留空');
  return {
    id, name, enabled: row.enabled !== false,
    ...(contextWindow ? { contextWindow } : {}), ...(maxTokens ? { maxTokens } : {}),
    input: [...new Set(input)], reasoningEfforts: [...new Set(efforts)],
  };
}

/** 只在显式保存时校验，不从上游模型名猜能力；空清单和全部取消勾选都是合法状态。 */
export function resolveConfig(raw = {}) {
  const value = object(raw);
  const api = value.api ?? APIS[0];
  if (!APIS.includes(api)) throw new Error('不支持的 API 协议');
  if (value.syncEnabled !== undefined && typeof value.syncEnabled !== 'boolean') throw new Error('同步开关必须是布尔值');
  if (value.autoRoute !== undefined && typeof value.autoRoute !== 'boolean') throw new Error('自动路由开关必须是布尔值');
  if (value.autoRouteMode !== undefined && !AUTO_ROUTE_MODES.includes(value.autoRouteMode)) throw new Error(`自动路由模式只能是 ${AUTO_ROUTE_MODES.join('、')}`);
  // 默认不路由；兼容旧版配置与调用中显式传入的 autoRoute 布尔值。
  // 规范化后的配置只保留 autoRouteMode，不输出冗余的 autoRoute 字段，避免覆盖时出现二义性。
  let autoRouteMode = value.autoRouteMode ?? 'off';
  if (value.autoRoute === false) autoRouteMode = 'off';
  else if (value.autoRoute === true && (value.autoRouteMode === undefined || value.autoRouteMode === 'off')) autoRouteMode = 'all';
  const autoRouteChannelFilter = value.autoRouteChannelFilter ?? 'exclude';
  if (!AUTO_ROUTE_FILTERS.includes(autoRouteChannelFilter)) throw new Error(`渠道筛选方式只能是 ${AUTO_ROUTE_FILTERS.join('、')}`);
  const autoRouteChannels = stringList(value.autoRouteChannels, '自动路由渠道', 200);
  const autoRouteModelFilter = value.autoRouteModelFilter ?? 'exclude';
  if (!AUTO_ROUTE_FILTERS.includes(autoRouteModelFilter)) throw new Error(`模型筛选方式只能是 ${AUTO_ROUTE_FILTERS.join('、')}`);
  const autoRouteModels = stringList(value.autoRouteModels, '自动路由模型', 512);
  // 自定义路由默认全部参与路由，只记录显式设为「不路由」的厂商与同款模型组。
  const autoRouteCustomChannels = stringList(value.autoRouteCustomChannels, '自定义路由排除渠道', 200);
  const autoRouteCustomModels = stringList(value.autoRouteCustomModels, '自定义路由排除模型', 512);
  if (value.hideSmallContext !== undefined && typeof value.hideSmallContext !== 'boolean') throw new Error('屏蔽小上下文开关必须是布尔值');
  if (value.hideNonVision !== undefined && typeof value.hideNonVision !== 'boolean') throw new Error('屏蔽不支持图片的模型开关必须是布尔值');
  // K 按千计；保留旧开关，未指定阈值的旧配置继续使用 500K。
  const smallContextLimit = value.smallContextLimit ?? 500_000;
  if (![200_000, 400_000, 500_000].includes(smallContextLimit)) throw new Error('小上下文屏蔽阈值只能是 200000、400000 或 500000');
  // 统一上下文上限默认 500K（K 按千计）；0 表示不限制，正整数表示自定义封顶值。
  const contextWindowLimit = value.contextWindowLimit === undefined ? DEFAULT_CONTEXT_WINDOW_LIMIT : value.contextWindowLimit;
  if (!Number.isSafeInteger(contextWindowLimit) || contextWindowLimit < 0) throw new Error('模型上下文上限必须是 0 或正整数');
  if (value.closeOnExit !== undefined && typeof value.closeOnExit !== 'boolean') throw new Error('退出时关闭 Magpie 开关必须是布尔值');
  if (value.autoStart !== undefined && typeof value.autoStart !== 'boolean') throw new Error('启动时打开 Magpie 开关必须是布尔值');
  if (value.startMode !== undefined && !START_MODES.includes(value.startMode)) throw new Error(`启动方式只能是 ${START_MODES.join('、')}`);
  if (value.autoUpdate !== undefined && typeof value.autoUpdate !== 'boolean') throw new Error('自动更新 Magpie 开关必须是布尔值');
  if (value.dailyModels !== undefined && typeof value.dailyModels !== 'boolean') throw new Error('每日刷新模型开关必须是布尔值');
  if (value.autoLightweight !== undefined && typeof value.autoLightweight !== 'boolean') throw new Error('自动开启轻量模式开关必须是布尔值');
  if (value.manualOrder !== undefined && typeof value.manualOrder !== 'boolean') throw new Error('手动排序标记必须是布尔值');
  if (value.sidebarEntry !== undefined && !SIDEBAR_MODES.includes(value.sidebarEntry)) throw new Error(`侧边栏入口只能是 ${SIDEBAR_MODES.join('、')}`);
  if (!Array.isArray(value.models ?? []) || (value.models ?? []).length > 512) throw new Error('模型清单必须是数组，最多 512 项');
  const models = (value.models ?? []).map(normalizeModel);
  if (new Set(models.map((x) => x.id)).size !== models.length) throw new Error('模型 ID 不能重复');
  const magpiePath = value.magpiePath === undefined || value.magpiePath === '' ? '' : text(value.magpiePath, 'Magpie 程序路径', 1024);
  if (magpiePath && (!isAbsolute(magpiePath) || !/\.exe$/i.test(magpiePath))) throw new Error('Magpie 程序路径必须是 exe 文件的绝对路径');
  // 同步默认开启、自动路由默认不路由（off）：空清单不会生成 provider；旧配置里显式保存的 autoRoute: true 映射为 all。
  // 排序只有「按模型」和「手动」两种：没有手动排序标记时，全量同步一律按模型名称排好（旧的目录顺序标记直接忽略）。
  return {
    enabled: value.enabled !== false, baseURL: gatewayURL(value.baseURL), api,
    syncEnabled: value.syncEnabled !== false,
    autoRouteMode,
    autoRouteChannelFilter, autoRouteChannels,
    autoRouteModelFilter, autoRouteModels,
    autoRouteCustomChannels, autoRouteCustomModels,
    contextWindowLimit, hideSmallContext: value.hideSmallContext !== false, smallContextLimit, hideNonVision: value.hideNonVision === true,
    closeOnExit: value.closeOnExit === true, autoStart: value.autoStart !== false, startMode: value.startMode ?? 'web',
    autoUpdate: value.autoUpdate !== false, dailyModels: value.dailyModels !== false, autoLightweight: value.autoLightweight !== false,
    manualOrder: value.manualOrder === true, sidebarEntry: value.sidebarEntry ?? 'auto', models, ...(magpiePath ? { magpiePath } : {}),
  };
}

export function revision(config) {
  return createHash('sha256').update(JSON.stringify(resolveConfig(config))).digest('hex');
}
