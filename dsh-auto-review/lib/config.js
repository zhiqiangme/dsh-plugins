/**
 * 插件配置 schema 与读取归一。
 *
 * 所有字段均声明为 volatile：用户在图形化设置页保存后立刻生效，无需重启 DSH。
 * 审查模型默认留空（跟随当前会话正在使用的主模型）；默认权限模式开关默认开启，
 * 仅在内置自动审查（auto）可用时对新建主会话生效。
 */

import z from '@deepseek-ai/schemastery';

export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_RETRIES = 1;
export const MAX_RETRIES = 10;
export const SCOPE_ALL = 'all';
export const SCOPE_SENSITIVE = 'sensitive';
export const ON_BLOCK_ASK = 'ask';
export const ON_BLOCK_DENY = 'deny';

export const Config = z.object({
  defaultAutoReview: z.boolean().default(true).description('新建会话默认使用自动审查模式').volatile(),
  provider: z.string().default('').description('独立审查模型所属提供商；留空跟随当前会话主模型').volatile(),
  model: z.string().default('').description('独立审查模型 ID；留空跟随当前会话主模型').volatile(),
  reasoningEffort: z.string().default('').description('审查模型思考强度；留空跟随目标模型默认设置').volatile(),
  scope: z.string().default(SCOPE_ALL).description('审查范围：all（全部工具调用）或 sensitive（仅敏感操作）').volatile(),
  reviewInternet: z.boolean().default(true).description('仅敏感操作模式下是否审查联网访问').volatile(),
  reviewMcp: z.boolean().default(true).description('仅敏感操作模式下是否审查 MCP 调用').volatile(),
  chineseReason: z.boolean().default(true).description('要求拒绝原因使用简体中文说明操作影响与拒绝理由').volatile(),
  onBlock: z.string().default(ON_BLOCK_DENY).description('审查拒绝或失败时：deny（沿用 DSH 默认处理）或 ask（询问是否放行一次）').volatile(),
  reviewTimeoutMs: z.number().default(DEFAULT_TIMEOUT_MS).description('审查请求超时毫秒数，0 表示不限时').volatile(),
  reviewRetries: z.number().default(DEFAULT_RETRIES).description('审查失败后的自动重试次数（0 表示不重试，上限 10）').volatile(),
});

/** 归一化审查失败自动重试次数；非法或负数回退默认值，超过上限按 MAX_RETRIES 截断。 */
export function normalizeReviewRetries(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return DEFAULT_RETRIES;
  if (typeof value === 'string' && value.trim() === '') return DEFAULT_RETRIES;
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw < 0) return DEFAULT_RETRIES;
  return Math.min(Math.floor(raw), MAX_RETRIES);
}

/** 兼容 Cordis Volatile 包装对象与单元测试里的普通值。 */
export function readVolatile(entry, fallback) {
  if (entry && typeof entry.get === 'function') {
    const value = entry.get();
    return value === undefined ? fallback : value;
  }
  return entry === undefined ? fallback : entry;
}

/**
 * 读取当前生效的完整配置快照。
 * @param {Record<string, unknown>} config
 */
export function readSettings(config = {}) {
  const provider = String(readVolatile(config.provider, '') ?? '').trim();
  const model = String(readVolatile(config.model, '') ?? '').trim();
  const reasoningEffort = String(readVolatile(config.reasoningEffort, '') ?? '').trim();
  const rawScope = String(readVolatile(config.scope, SCOPE_ALL) ?? SCOPE_ALL).trim().toLowerCase();
  const scope = rawScope === SCOPE_SENSITIVE ? SCOPE_SENSITIVE : SCOPE_ALL;
  const rawOnBlock = String(readVolatile(config.onBlock, ON_BLOCK_DENY) ?? ON_BLOCK_DENY).trim().toLowerCase();
  const onBlock = rawOnBlock === ON_BLOCK_ASK ? ON_BLOCK_ASK : ON_BLOCK_DENY;
  const rawTimeout = Number(readVolatile(config.reviewTimeoutMs, DEFAULT_TIMEOUT_MS));
  const reviewTimeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 0 ? Math.floor(rawTimeout) : DEFAULT_TIMEOUT_MS;
  const reviewRetries = normalizeReviewRetries(readVolatile(config.reviewRetries, DEFAULT_RETRIES));
  return {
    defaultAutoReview: readVolatile(config.defaultAutoReview, true) !== false,
    provider,
    model,
    reasoningEffort,
    scope,
    reviewInternet: readVolatile(config.reviewInternet, true) !== false,
    reviewMcp: readVolatile(config.reviewMcp, true) !== false,
    chineseReason: readVolatile(config.chineseReason, true) !== false,
    onBlock,
    reviewTimeoutMs,
    reviewRetries,
  };
}
