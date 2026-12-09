/**
 * Tavily 额度查询：调用 `GET {tavilyBaseUrl}/usage` 读取各已配置 API Key 的套餐与单 Key 额度。
 *
 * 为什么放在宿主半侧并带缓存：
 *   1. 完整 API Key 始终留在宿主进程内，绝不暴露给浏览器半侧；
 *   2. 出站请求沿用 DSH 进程的代理策略，不受浏览器 CSP / 跨源限制；
 *   3. Tavily 的 `/usage` 端点有独立限流（10 次 / 10 分钟，按账号共享），
 *      缓存 10 分钟 + 并发合并避免打开卡片或切页时触发 429，「刷新额度」带 force=1 绕过缓存。
 */

import { createHash } from 'node:crypto';

import { SHIM_DEFAULTS } from './shim.js';

/** `/usage` 响应体积很小，超时比搜索（30s）短，避免慢节点拖住卡片。 */
export const USAGE_TIMEOUT_MS = 8_000;

/** 正常结果缓存 10 分钟，与 Tavily `/usage` 的 10 分钟限流窗口对齐。 */
export const USAGE_CACHE_TTL_MS = 10 * 60_000;

/** 触发 429 时非强制查询的退避下限与默认值，避免反复打开卡片持续撞限流窗口。 */
const RATE_LIMIT_MIN_BACKOFF_MS = 10_000;
const RATE_LIMIT_DEFAULT_BACKOFF_MS = 60_000;

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}

function metric(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function difference(limit, usage) {
  return limit !== null && usage !== null ? Math.max(0, limit - usage) : null;
}

/** 解析 Retry-After 头（支持秒数或 HTTP-date），非法或已过期返回 undefined。 */
export function parseRetryAfterSeconds(value, now = Date.now) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : undefined;
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) return undefined;
  const delta = Math.ceil((timestamp - now()) / 1000);
  return delta > 0 ? delta : undefined;
}

/**
 * 归一化 Tavily `GET /usage` 响应体。
 *
 * `key.limit` 与 `account.paygo_limit` 在未设限时通常为 `null`：
 *   - 有效剩余优先同时受 `key.limit` 与 `account.plan_limit` 约束（取较小的剩余量）；
 *   - 单 Key 触顶即视为该 Key 不可用（即使账号开启了按量付费）；
 *   - 套餐用尽但按量付费仍有余量（或无硬顶且已产生按量消耗）时标记 `paygoActive`，不误判为耗尽。
 */
export function parseUsagePayload(raw) {
  const body = plainObject(raw);
  if (!body) return undefined;
  const rawKey = plainObject(body.key);
  const rawAccount = plainObject(body.account);
  if (!rawKey && !rawAccount) return undefined;

  const keyUsage = metric(rawKey?.usage);
  const keyLimit = metric(rawKey?.limit);
  const keyRemaining = difference(keyLimit, keyUsage);
  const searchUsage = metric(rawKey?.search_usage);

  const plan = typeof rawAccount?.current_plan === 'string' ? rawAccount.current_plan.trim() : '';
  const planUsage = metric(rawAccount?.plan_usage);
  const planLimit = metric(rawAccount?.plan_limit);
  const planRemaining = difference(planLimit, planUsage);
  const paygoUsage = metric(rawAccount?.paygo_usage);
  const paygoLimit = metric(rawAccount?.paygo_limit);
  const paygoRemaining = difference(paygoLimit, paygoUsage);

  const hasAnyMetric = [keyUsage, keyLimit, planUsage, planLimit, paygoUsage, paygoLimit].some((value) => value !== null);
  if (!hasAnyMetric) return undefined;

  let remaining = null;
  let limit = null;
  let usage = null;
  if (keyRemaining !== null && (planRemaining === null || keyRemaining <= planRemaining)) {
    remaining = keyRemaining;
    limit = keyLimit;
    usage = keyUsage;
  } else if (planRemaining !== null) {
    remaining = planRemaining;
    limit = planLimit;
    usage = planUsage;
  } else {
    usage = planUsage ?? keyUsage;
  }

  const keyExhausted = keyRemaining === 0;
  const planExhausted = planRemaining === 0;
  const paygoExhausted = paygoLimit !== null && paygoRemaining === 0;
  const hasPaygoHeadroom =
    (paygoLimit !== null && paygoRemaining > 0) || (paygoLimit === null && paygoUsage !== null && paygoUsage > 0);
  const exhausted = keyExhausted || (planExhausted && !hasPaygoHeadroom) || (planLimit === null && paygoExhausted);
  const paygoActive =
    !keyExhausted &&
    ((planExhausted && hasPaygoHeadroom) || (planLimit === null && paygoUsage !== null && paygoUsage > 0 && !paygoExhausted));

  return {
    key: { usage: keyUsage, limit: keyLimit, remaining: keyRemaining, searchUsage },
    account: {
      plan,
      planUsage,
      planLimit,
      planRemaining,
      paygoUsage,
      paygoLimit,
      paygoRemaining,
    },
    remaining,
    limit,
    usage,
    exhausted,
    paygoActive,
  };
}

function redactKey(text, apiKey) {
  const source = String(text ?? '');
  return apiKey ? source.replaceAll(apiKey, '[redacted]') : source;
}

/** 从错误响应体里摘取简短可读信息，并抹掉可能被回显的 API Key。 */
function errorDetail(text, apiKey) {
  const cleaned = redactKey(text, apiKey).trim();
  if (!cleaned) return '';
  try {
    const parsed = JSON.parse(cleaned);
    const candidate = parsed?.detail?.error ?? parsed?.detail ?? parsed?.error?.message ?? parsed?.error ?? parsed?.message;
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim().slice(0, 200);
  } catch {
    /* 非 JSON 响应体直接截断原文 */
  }
  return cleaned.slice(0, 200);
}

/**
 * 查询单个 Tavily API Key 的额度；任何失败都返回 `{ ok: false, code, reason }`，不抛错。
 */
export async function fetchKeyUsage({
  apiKey,
  tavilyBaseUrl = SHIM_DEFAULTS.tavilyBaseUrl,
  userAgent = SHIM_DEFAULTS.userAgent,
  fetchImpl = fetch,
  timeoutMs = USAGE_TIMEOUT_MS,
  now = Date.now,
}) {
  const baseUrl = String(tavilyBaseUrl || SHIM_DEFAULTS.tavilyBaseUrl).replace(/\/+$/, '');
  const endpoint = `${baseUrl}/usage`;
  const timeout = AbortSignal.timeout(timeoutMs);

  let response;
  let text;
  try {
    response = await fetchImpl(endpoint, {
      method: 'GET',
      signal: timeout,
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${apiKey}`,
        'user-agent': userAgent,
      },
    });
    text = await response.text();
  } catch (error) {
    const checkedAt = new Date(now()).toISOString();
    const timedOut = timeout.aborted || error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      ok: false,
      checkedAt,
      code: timedOut ? 'timeout' : 'network_error',
      reason: timedOut ? `查询超时（${timeoutMs} ms）` : redactKey(error instanceof Error ? error.message : error, apiKey),
    };
  }

  const checkedAt = new Date(now()).toISOString();
  if (!response.ok) {
    const status = response.status;
    const detail = errorDetail(text, apiKey);
    if (status === 401) return { ok: false, checkedAt, code: 'invalid_key', status, reason: detail || 'HTTP 401' };
    if (status === 403) return { ok: false, checkedAt, code: 'forbidden', status, reason: detail || 'HTTP 403' };
    if (status === 404 || status === 405 || status === 501) {
      return { ok: false, checkedAt, code: 'unsupported', status, reason: detail || `HTTP ${status}` };
    }
    if (status === 429) {
      const retryAfterSec = parseRetryAfterSeconds(response.headers?.get?.('retry-after'), now);
      return {
        ok: false,
        checkedAt,
        code: 'rate_limited',
        status,
        ...(retryAfterSec ? { retryAfterSec } : {}),
        reason: detail || 'HTTP 429',
      };
    }
    return { ok: false, checkedAt, code: 'http_error', status, reason: detail ? `HTTP ${status}：${detail}` : `HTTP ${status}` };
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, checkedAt, code: 'invalid_response', reason: 'Tavily 返回了非 JSON 响应' };
  }
  const parsed = parseUsagePayload(data);
  if (!parsed) {
    return { ok: false, checkedAt, code: 'unsupported', reason: '响应中缺少额度字段' };
  }
  return { ok: true, checkedAt, ...parsed };
}

/** 仅用于宿主内存缓存的指纹：换 key 或改端点都会自然未命中，且内存键不含明文。 */
function keyFingerprint(baseUrl, apiKey) {
  return createHash('sha256').update(`${baseUrl}\0${apiKey}`).digest('hex');
}

/**
 * 创建带按 Key 缓存与并发去重的额度检查器。
 *
 * - 成功结果按 Key 指纹缓存 `ttlMs`（默认 10 分钟），增删/更换其它 Key 不使已有缓存失效；
 * - 遇到 `429` 时对非强制请求短时退避（优先取 Retry-After，否则 60s），避免反复打开卡片继续触发限流；
 * - 其它瞬时失败（网络、超时、5xx）不缓存，下次自动重试；
 * - 同一 Key 已有在途请求时共享它，防止多处卡片或连续触发重复消耗 `/usage` 限流配额。
 */
export function createUsageChecker({
  resolveKeyEntries,
  tavilyBaseUrl = SHIM_DEFAULTS.tavilyBaseUrl,
  userAgent = SHIM_DEFAULTS.userAgent,
  fetchImpl = fetch,
  timeoutMs = USAGE_TIMEOUT_MS,
  ttlMs = USAGE_CACHE_TTL_MS,
  now = Date.now,
}) {
  const baseUrl = String(tavilyBaseUrl || SHIM_DEFAULTS.tavilyBaseUrl).replace(/\/+$/, '');
  const cache = new Map();
  const inflight = new Map();

  const queryOne = async (entry, force) => {
    const fp = keyFingerprint(baseUrl, entry.value);
    if (!force) {
      const hit = cache.get(fp);
      if (hit && now() < hit.expiresAt) {
        return { ref: entry.ref, tail: entry.tail, ...hit.value, cached: true };
      }
    }

    let pending = inflight.get(fp);
    if (!pending) {
      pending = fetchKeyUsage({ apiKey: entry.value, tavilyBaseUrl: baseUrl, userAgent, fetchImpl, timeoutMs, now })
        .then((result) => {
          if (result.ok) {
            cache.set(fp, { expiresAt: now() + ttlMs, value: result });
          } else if (result.code === 'rate_limited') {
            const rawBackoff = result.retryAfterSec ? result.retryAfterSec * 1000 : RATE_LIMIT_DEFAULT_BACKOFF_MS;
            const backoffMs = Math.min(ttlMs, Math.max(RATE_LIMIT_MIN_BACKOFF_MS, rawBackoff));
            cache.set(fp, { expiresAt: now() + backoffMs, value: result });
          } else {
            cache.delete(fp);
          }
          return result;
        })
        .finally(() => {
          inflight.delete(fp);
        });
      inflight.set(fp, pending);
    }

    const result = await pending;
    return { ref: entry.ref, tail: entry.tail, ...result, cached: false };
  };

  return async ({ refs, force = false } = {}) => {
    const entries = await resolveKeyEntries();
    const activeFingerprints = new Set(entries.map((entry) => keyFingerprint(baseUrl, entry.value)));
    for (const fp of cache.keys()) {
      if (!activeFingerprints.has(fp)) cache.delete(fp);
    }

    const filter = Array.isArray(refs) && refs.length > 0 ? new Set(refs) : undefined;
    const targets = filter ? entries.filter((entry) => filter.has(entry.ref)) : entries;
    const keys = await Promise.all(targets.map((entry) => queryOne(entry, force)));
    return {
      ok: true,
      checkedAt: new Date(now()).toISOString(),
      keys,
    };
  };
}
