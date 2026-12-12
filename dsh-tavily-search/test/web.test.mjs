/**
 * 宿主半侧路由测试：状态描述、端到端测试搜索、路由注册与来源校验。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import { resolvePluginConfig } from '../lib/config.js';
import { ShimRuntime } from '../lib/runtime.js';
import {
  describeStatus,
  KEYS_PATH,
  registerPanelRoutes,
  requestRejection,
  runTestSearch,
  STATUS_PATH,
  TEST_PATH,
  USAGE_PATH,
  VERSION_PATH,
} from '../lib/web.js';
import { freePort, memoryLogger, okTavily, startMockTavily } from './helpers.mjs';

async function startRuntime(t, { handler, apiKey = 'tvly-test' } = {}) {
  const scenario = { requests: [], handler: handler ?? okTavily([]) };
  const mock = await startMockTavily(scenario);
  const port = await freePort();
  const resolved = resolvePluginConfig({ port, tavilyBaseUrl: `http://127.0.0.1:${mock.port}` });
  const runtime = new ShimRuntime({
    ...resolved,
    resolveApiKey: async () => apiKey,
    missingKeyHint: '去插件页填写。',
    logger: memoryLogger(),
    label: 'test',
  });
  await runtime.start();
  t.after(async () => {
    await runtime.stop();
    mock.server.close();
  });
  return { scenario, resolved, runtime };
}

test('describeStatus：端点、凭据引用名与运行状态；禁用时 state=disabled', () => {
  const resolved = resolvePluginConfig({ port: 9999 });
  const fakeRuntime = { status: () => ({ state: 'listening', reason: '' }) };
  const status = describeStatus({ resolved, runtime: fakeRuntime });
  assert.equal(status.endpoint, 'http://127.0.0.1:9999/v1');
  assert.equal(status.apiEndpoint, 'http://127.0.0.1:9999/v1/tools');
  assert.equal(status.apiKeyRef, 'TAVILY_API_KEY');
  assert.equal(status.apiKeyRefs[1], 'TAVILY_API_KEY_2');
  assert.equal(status.server.state, 'listening');
  assert.equal(JSON.stringify(status).includes('tvly'), false, '状态里不应出现任何 key');

  assert.equal(describeStatus({ resolved, runtime: undefined }).server.state, 'disabled');
});

test('runTestSearch：按 DSH 的请求形状走通，返回条数与标题', async (t) => {
  const { scenario, resolved } = await startRuntime(t, {
    handler: okTavily([
      { title: '一', url: 'https://example.com/1', content: 'a' },
      { title: '', url: 'https://example.com/2', content: 'b' },
      { title: '三', url: 'https://example.com/3', content: 'c' },
      { title: '四', url: 'https://example.com/4', content: 'd' },
    ]),
  });
  const result = await runTestSearch({ resolved, query: '  hello  ' });
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'messages');
  assert.equal(result.query, 'hello');
  assert.equal(result.count, 4);
  // 标题为空时用 URL 顶上，最多回显 3 条
  assert.deepEqual(result.titles, ['一', 'https://example.com/2', '三']);
  assert.equal(scenario.requests[0].body.query, 'hello');
  assert.ok(result.elapsedMs >= 0);
});

test('runTestSearch（新版）：按 Search API 形状打 /v1/tools/search，返回条数与标题', async (t) => {
  const { scenario, resolved } = await startRuntime(t, {
    handler: okTavily([
      { title: '一', url: 'https://example.com/1', content: 'a' },
      { title: '', url: 'https://example.com/2', content: 'b' },
      { title: '三', url: 'https://example.com/3', content: 'c' },
      { title: '四', url: 'https://example.com/4', content: 'd' },
    ]),
  });
  const result = await runTestSearch({ resolved, query: ' hello ', mode: 'api' });
  assert.equal(result.ok, true);
  assert.equal(result.mode, 'api');
  assert.equal(result.count, 4);
  assert.deepEqual(result.titles, ['一', 'https://example.com/2', '三']);
  assert.equal(scenario.requests[0].body.query, 'hello');
  // 新版请求也把插件 maxResults 作为 count 发给 Tavily
  assert.equal(scenario.requests[0].body.max_results, resolved.shim.maxResults);
});

test('runTestSearch（新版）：缺 key 时返回 ok:false 与补救提示', async (t) => {
  const missing = await startRuntime(t, { apiKey: '' });
  const noKey = await runTestSearch({ resolved: missing.resolved, mode: 'api' });
  assert.equal(noKey.ok, false);
  assert.equal(noKey.mode, 'api');
  assert.match(noKey.reason, /未配置 Tavily API Key。去插件页填写。/);
  assert.equal(missing.scenario.requests.length, 0);
});

test('runTestSearch：缺 key / Tavily 故障 / 连不上接口都返回 ok:false 与原因', async (t) => {
  const missing = await startRuntime(t, { apiKey: '' });
  const noKey = await runTestSearch({ resolved: missing.resolved });
  assert.equal(noKey.ok, false);
  assert.equal(noKey.query, 'DeepSeek');
  assert.match(noKey.reason, /未配置 Tavily API Key。去插件页填写。/);

  const broken = await startRuntime(t, {
    handler: (_req, res) => {
      res.writeHead(401);
      res.end('bad key');
    },
  });
  const upstream = await runTestSearch({ resolved: broken.resolved });
  assert.equal(upstream.ok, false);
  assert.match(upstream.reason, /HTTP 401/);

  const nobody = resolvePluginConfig({ port: await freePort() });
  const unreachable = await runTestSearch({ resolved: nobody });
  assert.equal(unreachable.ok, false);
  assert.match(unreachable.reason, /连不上搜索接口/);
});

test('requestRejection：有 connection 时以宿主结论为准，0.3.0 透传的 peer 直接放行，否则只放行回环同源请求', () => {
  const local = (headers = {}, remoteAddress = '127.0.0.1') => ({ headers: { host: '127.0.0.1:3000', ...headers }, socket: { remoteAddress } });
  assert.equal(requestRejection(local()), undefined);
  assert.equal(requestRejection(local({ origin: 'http://127.0.0.1:3000' })), undefined);
  assert.equal(requestRejection(local({}, '::ffff:127.0.0.1')), undefined);
  assert.equal(requestRejection(local({ origin: 'http://localhost:5173' })), 403);
  assert.equal(requestRejection(local({ origin: 'https://evil.example' })), 403);
  assert.equal(requestRejection(local({ origin: 'not a url' })), 403);
  assert.equal(requestRejection(local({ 'sec-fetch-site': 'cross-site' })), 403);
  assert.equal(requestRejection(local({}, '192.168.1.5')), 403);
  assert.equal(requestRejection(local(), { requestRejection: () => 401 }), 401);
  assert.equal(requestRejection(local({}, '10.0.0.2'), { requestRejection: () => undefined }), undefined);

  // DSH 0.3.0：webServer 默认 auth:'required' 鉴权后把 peer 作为第 3 个参数透传
  assert.equal(requestRejection(local({}, '10.0.0.2'), undefined, {}), undefined);
  assert.equal(requestRejection(local(), { requestRejection: () => 401 }, {}), undefined, 'peer 优先于 connection');
  assert.equal(requestRejection(local(), undefined, { signal: { aborted: true } }), 401);
});

/** 替身 req / res：够路由处理函数用即可。POST 默认带 JSON 头，与卡片的真实请求一致。 */
function fakeRequest(method, { origin, body, url, contentType = method === 'POST' ? 'application/json' : undefined, remoteAddress = '127.0.0.1' } = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  req.method = method;
  req.url = url;
  req.socket = { remoteAddress };
  req.headers = { host: '127.0.0.1:3000', ...(origin ? { origin } : {}), ...(contentType ? { 'content-type': contentType } : {}) };
  return req;
}

function fakeResponse() {
  const res = {
    status: 0,
    body: undefined,
    writeHead(status) {
      res.status = status;
    },
    end(payload) {
      res.body = JSON.parse(payload);
    },
  };
  return res;
}

test('registerPanelRoutes：注册五条路由，校验来源与方法，卸载时释放', async () => {
  const routes = new Map();
  const released = [];
  const webServer = {
    register(route) {
      routes.set(route.path, route);
      return () => released.push(route.path);
    },
  };
  const disposers = [];
  const ctx = { webServer, effect: (factory) => disposers.push(factory()) };
  const resolved = resolvePluginConfig({});
  const versionCalls = [];
  const usageCalls = [];
  registerPanelRoutes(ctx, {
    logger: memoryLogger(),
    resolved,
    runtime: { status: () => ({ state: 'listening', reason: '' }) },
    inspectKeys: async () => [{ ref: 'TAVILY_API_KEY', configured: true, writable: true, tail: 'abcd' }],
    checkUsage: async (options) => {
      usageCalls.push(options);
      return { ok: true, checkedAt: '2026-12-09T00:00:00.000Z', keys: [{ ref: 'TAVILY_API_KEY', ok: true, remaining: 880 }] };
    },
    checkVersion: async (options) => {
      versionCalls.push(options);
      return { ok: true, currentVersion: '26.10.11', latestVersion: '26.10.12', updateAvailable: true };
    },
  });

  assert.deepEqual([...routes.keys()].sort(), [STATUS_PATH, TEST_PATH, VERSION_PATH, KEYS_PATH, USAGE_PATH].sort());
  assert.equal(STATUS_PATH, '/plugins/dsh-tavily-search/status');
  assert.equal(USAGE_PATH, '/plugins/dsh-tavily-search/usage');

  const ok = fakeResponse();
  await routes.get(STATUS_PATH).handler(fakeRequest('GET'), ok);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.server.state, 'listening');
  assert.equal(ok.body.apiEndpoint, resolved.apiEndpoint);

  const foreign = fakeResponse();
  await routes.get(STATUS_PATH).handler(fakeRequest('GET', { origin: 'https://evil.example' }), foreign);
  assert.equal(foreign.status, 403);

  // 本机其他端口的网页可用 text/plain 绕开 CORS 预检，test 路由会真实消耗 Tavily 额度。
  const plainText = fakeResponse();
  await routes.get(TEST_PATH).handler(fakeRequest('POST', { body: '{}', contentType: 'text/plain' }), plainText);
  assert.equal(plainText.status, 415);

  const wrongMethod = fakeResponse();
  await routes.get(TEST_PATH).handler(fakeRequest('GET'), wrongMethod);
  assert.equal(wrongMethod.status, 405);

  const badBody = fakeResponse();
  await routes.get(TEST_PATH).handler(fakeRequest('POST', { body: '[1]' }), badBody);
  assert.equal(badBody.status, 400);

  const version = fakeResponse();
  await routes.get(VERSION_PATH).handler(fakeRequest('GET', { url: VERSION_PATH }), version);
  assert.equal(version.status, 200);
  assert.equal(version.body.updateAvailable, true);
  const forced = fakeResponse();
  await routes.get(VERSION_PATH).handler(fakeRequest('GET', { url: `${VERSION_PATH}?force=1` }), forced);
  // 只有 ?force=1 才绕过缓存
  assert.deepEqual(versionCalls, [{ force: false }, { force: true }]);

  const versionPost = fakeResponse();
  await routes.get(VERSION_PATH).handler(fakeRequest('POST'), versionPost);
  assert.equal(versionPost.status, 405);

  const keys = fakeResponse();
  await routes.get(KEYS_PATH).handler(fakeRequest('GET'), keys);
  assert.equal(keys.status, 200);
  assert.deepEqual(keys.body, { ok: true, keys: [{ ref: 'TAVILY_API_KEY', configured: true, writable: true, tail: 'abcd' }] });
  const keysPost = fakeResponse();
  await routes.get(KEYS_PATH).handler(fakeRequest('POST'), keysPost);
  assert.equal(keysPost.status, 405);

  const usage = fakeResponse();
  await routes.get(USAGE_PATH).handler(fakeRequest('GET', { url: USAGE_PATH }), usage);
  assert.equal(usage.status, 200);
  assert.equal(usage.body.keys[0].remaining, 880);
  const usageForced = fakeResponse();
  await routes.get(USAGE_PATH).handler(fakeRequest('GET', { url: `${USAGE_PATH}?force=1&ref=TAVILY_API_KEY_2` }), usageForced);
  assert.deepEqual(usageCalls, [
    { force: false, refs: undefined },
    { force: true, refs: ['TAVILY_API_KEY_2'] },
  ]);
  const usagePost = fakeResponse();
  await routes.get(USAGE_PATH).handler(fakeRequest('POST'), usagePost);
  assert.equal(usagePost.status, 405);
  const usageForeign = fakeResponse();
  await routes.get(USAGE_PATH).handler(fakeRequest('GET', { origin: 'https://evil.example', url: USAGE_PATH }), usageForeign);
  assert.equal(usageForeign.status, 403);

  for (const dispose of disposers) dispose();
  assert.deepEqual(released.sort(), [STATUS_PATH, TEST_PATH, VERSION_PATH, KEYS_PATH, USAGE_PATH].sort());
});

test('registerPanelRoutes：宿主没有 webServer 时只记 warn，不抛', () => {
  const logger = memoryLogger();
  registerPanelRoutes({ effect: () => {} }, { logger, resolved: resolvePluginConfig({}), runtime: undefined });
  assert.ok(logger.lines.some((line) => line.level === 'warn' && line.text.includes('webServer')));
});

test('registerPanelRoutes：路由绑定注入回来的 scoped，webServer 重载先释放旧路由再重新注册', () => {
  const routes = new Map();
  const webServer = {
    register(route) {
      if (routes.has(route.path)) throw new Error(`duplicate route: ${route.path}`);
      routes.set(route.path, route);
      return () => routes.delete(route.path);
    },
  };
  let mount;
  const ctx = {
    webServer,
    inject(_names, callback) {
      mount = callback;
    },
    effect() {
      throw new Error('路由不应绑在外层 ctx.effect 上');
    },
  };
  const scopeOf = () => {
    const disposers = [];
    return {
      effect(factory) {
        disposers.push(factory());
      },
      dispose() {
        for (const dispose of disposers.splice(0)) dispose?.();
      },
    };
  };

  registerPanelRoutes(ctx, { logger: memoryLogger(), resolved: resolvePluginConfig({}), runtime: undefined });
  const first = scopeOf();
  mount(first);
  assert.equal(routes.size, 5);

  first.dispose();
  assert.equal(routes.size, 0);

  const second = scopeOf();
  assert.doesNotThrow(() => mount(second));
  assert.equal(routes.size, 5);
  second.dispose();
});
