import { once } from 'node:events';
import { createServer } from 'node:http';
import { ROUTER_BASE_PATH } from './auto-route.js';
import { ROUTER_PATH } from './router.js';

/** 只复用本插件保存过的本机路由地址，不能把 Magpie 或用户的其它地址当成监听配置。 */
function savedEndpoint(value) {
  try {
    const url = new URL(value);
    const path = url.pathname.replace(/\/$/, '');
    if (url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(url.hostname) || !url.port
      || url.username || url.password || url.search || url.hash || ![ROUTER_BASE_PATH, ROUTER_PATH].includes(path)) return undefined;
    return url;
  } catch { return undefined; }
}

/**
 * pi-ai 只发送 Magpie Key，因而模型请求需要独立于 DSH 网页会话的回环监听。
 * 优先恢复已保存的端口，端口已被 DSH 或其它进程占用时由系统分配新端口。
 */
export function createRouterEndpoint({ router, savedBaseURL, onError = () => {} }) {
  const saved = savedEndpoint(savedBaseURL);
  const server = createServer((req, res) => router.handle(req, res));
  let baseURL, closing;
  async function listen(host, port) {
    await once(server.listen(port, host), 'listening');
    server.unref();
    return `http://${host === '::1' ? '[::1]' : host}:${server.address().port}`;
  }
  async function bind() {
    if (saved) {
      try { return await listen(saved.hostname === '[::1]' ? '::1' : saved.hostname, Number(saved.port)); }
      catch { /* 旧端口可能被占用，或系统已不支持原有的回环地址。 */ }
    }
    if (!closing) return listen('127.0.0.1', 0);
  }
  const ready = bind().then((origin) => { if (!closing) baseURL = origin; }, onError);
  return {
    baseURL: () => baseURL,
    ready,
    stop() {
      baseURL = undefined;
      closing ??= ready.then(async () => {
        if (!server.listening) return;
        const closed = new Promise((resolve) => server.close(resolve));
        server.closeAllConnections();
        await closed;
      });
      return closing;
    },
  };
}
