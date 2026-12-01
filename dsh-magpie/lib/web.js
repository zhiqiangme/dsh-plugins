import { hostService } from './runtime.js';
import { createVersionChecker } from './update.js';
import { createRouterEndpoint } from './router-endpoint.js';
import { ROUTER_BASE_PATH } from './auto-route.js';
import { findEntry, LLM_PACKAGE } from './models.js';
import { isAutoRouteEnabled, PROVIDER_ID } from './config.js';
import { createWebProxy, WEB_UI_PREFIX } from './web-proxy.js';

export const MODELS_PATH = '/plugins/dsh-magpie/models';
export const VERSION_PATH = '/plugins/dsh-magpie/version';
export { WEB_UI_PREFIX };
const BODY_LIMIT = 512 * 1024;
const local = (address = '') => address === '::1' || /^127\./.test(address.replace(/^::ffff:/, ''));

export function rejection(req, connection) {
  if (typeof connection?.requestRejection === 'function') return connection.requestRejection(req);
  if (!local(req.socket?.remoteAddress) || req.headers?.['sec-fetch-site'] === 'cross-site') return 403;
  if (req.headers?.origin) {
    try { if (new URL(req.headers.origin).host !== req.headers.host) return 403; }
    catch { return 403; }
  }
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(payload) });
  res.end(payload);
}

async function bodyOf(req) {
  if (String(req.headers?.['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    const error = new Error('只接受 application/json'); error.status = 415; throw error;
  }
  const parts = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) { const error = new Error('请求超过 512 KiB'); error.status = 413; throw error; }
    parts.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('请求体必须是对象');
  return body;
}

export function handlerFor(ctx, manager) {
  return async (req, res) => {
    try {
      const denied = rejection(req, hostService(ctx, 'connection'));
      if (denied !== undefined) return json(res, denied, { ok: false, reason: '请求来源或会话未获授权' });
      if (req.method === 'GET') return json(res, 200, await manager.describe());
      if (req.method === 'POST') {
        const body = await bodyOf(req);
        if (!['search-test', 'search-key-add', 'search-key-list', 'search-key-remove', 'web-ensure'].includes(body.action)) return json(res, 200, await manager.handle(body));
        const controller = new AbortController();
        const cancel = () => controller.abort();
        res.once('close', cancel);
        try { return json(res, 200, await manager.handle(body, controller.signal)); }
        finally { res.off('close', cancel); }
      }
      return json(res, 405, { ok: false, reason: 'method not allowed' });
    } catch (error) {
      if (!res.destroyed) return json(res, error.status ?? 400, { ok: false, reason: error instanceof SyntaxError ? '请求体不是合法 JSON' : error.message });
    }
  };
}

/** 版本检查与模型路由共用宿主会话校验；失败保留当前运行版本，不写配置或启动更新。 */
export function versionHandlerFor(ctx, checkVersion = createVersionChecker()) {
  return async (req, res) => {
    try {
      const denied = rejection(req, hostService(ctx, 'connection'));
      if (denied !== undefined) return json(res, denied, { ok: false, reason: '请求来源或会话未获授权' });
      if (req.method !== 'GET') return json(res, 405, { ok: false, reason: 'method not allowed' });
      const force = new URL(req.url ?? VERSION_PATH, 'http://localhost').searchParams.get('force') === '1';
      return json(res, 200, await checkVersion({ force }));
    } catch (error) {
      return json(res, 400, { ok: false, reason: error.message });
    }
  };
}

export function registerPanel(ctx, manager, { checkVersion = createVersionChecker() } = {}) {
  const mount = (scoped) => {
    const server = hostService(scoped ?? ctx, 'webServer', (value) => typeof value?.register === 'function');
    if (!server) return;
    const savedBaseURL = findEntry(manager.editor, LLM_PACKAGE)?.options?.config?.providers?.[PROVIDER_ID]?.baseURL;
    const endpoint = createRouterEndpoint({ webServer: server, router: manager.router, savedBaseURL, onError: (error) => (ctx.logger ?? console).warn(`[dsh-magpie] 自动路由兼容监听失败：${error.message}`) });
    manager.routeOrigin = endpoint.baseURL();
    manager.routeReady = (async () => { await endpoint.ready; manager.routeOrigin = endpoint.baseURL(); return manager.routeOrigin; })();
    ctx.effect(() => server.register({ kind: 'exact', path: MODELS_PATH, handler: handlerFor(ctx, manager) }), 'dsh-magpie: routes');
    ctx.effect(() => server.register({ kind: 'exact', path: VERSION_PATH, handler: versionHandlerFor(ctx, checkVersion) }), 'dsh-magpie: version route');
    ctx.effect(() => server.register({ kind: 'prefix', path: ROUTER_BASE_PATH, handler: (req, res) => manager.router.handle(req, res) }), 'dsh-magpie: auto router');
    ctx.effect(() => server.register({ kind: 'prefix', path: WEB_UI_PREFIX, handler: createWebProxy(ctx, manager, { reject: rejection }) }), 'dsh-magpie: web ui proxy');
    ctx.effect(() => endpoint.stop, 'dsh-magpie: router endpoint');
    // webServer 可能晚于 configEditor 就绪；路由地址可用后补一轮，初次过早同步不会留下旧地址。
    manager.routeReady.then(() => { if (!manager.disposed && isAutoRouteEnabled(manager.current?.())) manager.enqueue(() => manager.sync()); });
  };
  if (typeof ctx.inject === 'function') ctx.inject(['webServer'], mount);
  else mount(ctx);
}
