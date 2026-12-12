/**
 * 插件页卡片的宿主半侧路由（经宿主浏览器会话鉴权）：
 *
 *   GET  /plugins/dsh-auto-review/status   内置自动审查就绪状态、当前配置、默认主模型与最近一次审查记录
 *   POST /plugins/dsh-auto-review/test     干跑测试指定（或默认）审查模型的连通性与 JSON 协议合规性
 *   GET  /plugins/dsh-auto-review/version  当前运行版本 vs npm latest（?force=1 绕过缓存）
 */

import { runTestReview } from './review-route.js';
import { createVersionChecker } from './update.js';

export const PLUGIN_ID = 'dsh-auto-review';
export const PANEL_BASE = `/plugins/${PLUGIN_ID}`;
export const STATUS_PATH = `${PANEL_BASE}/status`;
export const TEST_PATH = `${PANEL_BASE}/test`;
export const VERSION_PATH = `${PANEL_BASE}/version`;

const MAX_BODY_BYTES = 8 * 1024;

export function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false;
  const plain = address.startsWith('::ffff:') ? address.slice('::ffff:'.length) : address;
  return plain === '::1' || plain.startsWith('127.');
}

/**
 * 面板路由准入；返回拒绝用的 HTTP 状态码，放行返回 undefined。
 *
 * DSH 0.3.0 起 webServer 默认按 `auth: 'required'` 履行鉴权，通过后把已认证的 peer 作为
 * handler 第 3 个参数透传（`webserver/authorize` 已处理 Host/Origin 与浏览器会话 Cookie）；
 * 拿到 peer 就只需再看会话是否在请求途中被中止。DSH 0.2.x 仍由 connection 服务判定；
 * 更旧的宿主没有这两者，退回回环 + 同源 Origin 校验。
 */
export function requestRejection(req, connection, peer) {
  if (peer !== undefined && peer !== null && typeof peer === 'object') {
    return peer.signal?.aborted ? 401 : undefined;
  }
  if (typeof connection?.requestRejection === 'function') return connection.requestRejection(req);
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return 403;
  if (req.headers?.['sec-fetch-site'] === 'cross-site') return 403;
  const origin = req.headers?.origin;
  if (origin === undefined) return undefined;
  try {
    return new URL(origin).host === req.headers?.host ? undefined : 403;
  } catch {
    return 403;
  }
}

export function isJsonRequest(req) {
  const type = String(req.headers?.['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  return type === 'application/json';
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return { ok: false, reason: `请求体超过 ${MAX_BODY_BYTES} 字节` };
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return { ok: true, value: {} };
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, reason: '请求体必须是 JSON 对象' };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, reason: '请求体不是合法 JSON' };
  }
}

function resolveService(ctx, name, method) {
  for (const read of [() => ctx?.[name], () => ctx?.get?.(name)]) {
    try {
      const value = read();
      if (typeof value?.[method] === 'function') return value;
    } catch {
      /* 服务未就绪 */
    }
  }
  return undefined;
}

function forceFrom(req) {
  try {
    const value = new URL(req.url ?? '', 'http://localhost').searchParams.get('force');
    return value === '1' || value === 'true';
  } catch {
    return false;
  }
}

function readDefaultModel(ctx) {
  const service = resolveService(ctx, 'agentDefaultModel', 'currentSelection');
  if (!service) return undefined;
  try {
    const selection = service.currentSelection();
    if (selection?.provider && selection?.model) {
      return {
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort ? { reasoningEffort: String(selection.reasoningEffort) } : {}),
      };
    }
  } catch {
    /* 未配置默认模型 */
  }
  return undefined;
}

/**
 * 注册面板路由；宿主没有 webServer 时只记一条 warn，不影响核心审查功能。
 */
export function registerPanelRoutes(
  ctx,
  {
    logger,
    getSettings,
    getDefaultModeStatus,
    getLastReview,
    getLlm,
    runTest = runTestReview,
    checkVersion = createVersionChecker(),
  },
) {
  const mount = (scoped) => {
    const webServer = resolveService(scoped, 'webServer', 'register')
      ?? resolveService(ctx, 'webServer', 'register');
    if (!webServer) {
      logger?.warn?.(`[${PLUGIN_ID}] 宿主没有可用的 webServer 服务，插件卡片状态与测试路由未注册`);
      return;
    }

    const guard = (handler) => async (req, res, peer) => {
      const rejection = requestRejection(req, resolveService(ctx, 'connection', 'requestRejection'), peer);
      if (rejection !== undefined) {
        json(res, rejection, { ok: false, reason: rejection === 401 ? 'unauthorized' : 'origin-not-trusted' });
        return;
      }
      if (req.method === 'POST' && !isJsonRequest(req)) {
        json(res, 415, { ok: false, reason: 'content-type 必须是 application/json' });
        return;
      }
      try {
        await handler(req, res);
      } catch (error) {
        logger?.warn?.(`[${PLUGIN_ID}] 面板请求处理失败：${error instanceof Error ? error.message : String(error)}`);
        json(res, 500, { ok: false, reason: error instanceof Error ? error.message : String(error) });
      }
    };

    // 路由的生命周期绑在注入回来的 scoped 上：webServer 重载会先释放旧 scope，
    // 旧路由随 effect 清理，重新 mount 时同一路径不会重复注册。
    const scope = typeof scoped?.effect === 'function' ? scoped : ctx;
    scope.effect(() => {
      const disposeStatus = webServer.register({
        kind: 'exact',
        path: STATUS_PATH,
        handler: guard(async (req, res) => {
          if (req.method !== 'GET') {
            json(res, 405, { ok: false, reason: 'method not allowed' });
            return;
          }
          const modeStatus = getDefaultModeStatus();
          json(res, 200, {
            ok: true,
            ...modeStatus,
            defaultModel: readDefaultModel(ctx) ?? null,
            settings: getSettings(),
            lastReview: getLastReview() ?? null,
          });
        }),
      });

      const disposeTest = webServer.register({
        kind: 'exact',
        path: TEST_PATH,
        handler: guard(async (req, res) => {
          if (req.method !== 'POST') {
            json(res, 405, { ok: false, reason: 'method not allowed' });
            return;
          }
          const body = await readJsonBody(req);
          if (!body.ok) {
            json(res, 400, { ok: false, reason: body.reason });
            return;
          }
          const settings = getSettings();
          const draftProvider = typeof body.value.provider === 'string' ? body.value.provider.trim() : undefined;
          const draftModel = typeof body.value.model === 'string' ? body.value.model.trim() : undefined;
          const hasDraftRoute = draftProvider !== undefined || draftModel !== undefined;

          let provider = hasDraftRoute ? (draftProvider ?? '') : settings.provider;
          let model = hasDraftRoute ? (draftModel ?? '') : settings.model;
          let reasoningEffort = typeof body.value.reasoningEffort === 'string'
            ? body.value.reasoningEffort.trim()
            : settings.reasoningEffort;

          // 未指定独立模型（跟随主模型）时，回落到宿主当前默认主模型进行测试。
          if (!provider || !model) {
            const fallback = readDefaultModel(ctx);
            provider = fallback?.provider ?? '';
            model = fallback?.model ?? '';
            reasoningEffort = '';
          }

          const chineseReason = typeof body.value.chineseReason === 'boolean'
            ? body.value.chineseReason
            : settings.chineseReason;
          const rawTimeout = Number(body.value.timeoutMs ?? settings.reviewTimeoutMs);
          const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.min(rawTimeout, 120_000) : 30_000;

          const result = await runTest({
            llm: getLlm(),
            provider,
            model,
            reasoningEffort,
            chineseReason,
            timeoutMs,
            logger,
          });
          json(res, 200, result);
        }),
      });

      const disposeVersion = webServer.register({
        kind: 'exact',
        path: VERSION_PATH,
        handler: guard(async (req, res) => {
          if (req.method !== 'GET') {
            json(res, 405, { ok: false, reason: 'method not allowed' });
            return;
          }
          json(res, 200, await checkVersion({ force: forceFrom(req) }));
        }),
      });

      return () => {
        for (const dispose of [disposeStatus, disposeTest, disposeVersion]) {
          try {
            dispose?.();
          } catch {
            /* 卸载释放失败不影响宿主退出 */
          }
        }
      };
    }, `${PLUGIN_ID}: panel routes`);
  };

  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['webServer'], mount);
      return;
    } catch {
      /* 旧版退回直接挂载 */
    }
  }
  mount(ctx);
}
