/**
 * 插件生命周期测试：用替身 Cordis ctx 跑 apply，真的监听一个空闲端口。
 *
 * 钉住的行为：
 *   - 监听后 DSH 形状的请求能走通，key 从凭据服务现取；凭据服务缺席时退回环境变量；
 *   - 端口被同类适配服务占着 → external（不抢端口）；被别的程序占着 → conflict；
 *   - 卸载（effect 的 disposer）后端口释放；
 *   - importEnvFile：凭据库未配置才导入，已配置 / 只读时不动。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { apply, inject, name } from '../lib/index.js';
import { createKeyEntriesResolver, createKeyInspector, createKeyResolver, importLegacyKey, keyTail, ShimRuntime } from '../lib/runtime.js';
import { USAGE_PATH } from '../lib/web.js';
import { dshBody, freePort, memoryLogger, okTavily, post, startMockTavily } from './helpers.mjs';

/** 替身凭据服务：只实现插件用到的 resolve / describe / set。 */
function fakeCredentials(initial = {}, { writable = true } = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    async resolve(ref) {
      return values.has(ref) ? { value: values.get(ref), source: 'store' } : undefined;
    },
    async describe(ref) {
      return { configured: Boolean(values.get(ref)), writable };
    },
    async set(ref, value) {
      values.set(ref, value);
    },
  };
}

/** 替身 ctx：收集 effect 的 disposer，按 name 提供 Host Service。 */
function fakeContext(services = {}) {
  const disposers = [];
  const logger = memoryLogger();
  return {
    logger,
    disposers,
    get: (key) => services[key],
    effect(factory) {
      disposers.push(factory());
    },
    async dispose() {
      for (const dispose of disposers.splice(0)) await dispose?.();
    },
  };
}

async function waitFor(check, timeoutMs = 3000) {
  const started = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error('等待超时');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function healthy(port) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`);
    return response.ok;
  } catch {
    return false;
  }
}

test('入口导出：名字与包名一致，不声明 Host Service 依赖', () => {
  assert.equal(name, 'dsh-tavily-search');
  assert.deepEqual(inject, []);
});

test('apply 后监听端口，key 从凭据服务现取；卸载后端口释放', async (t) => {
  const scenario = { requests: [], handler: okTavily([{ title: 'T', url: 'https://example.com/x', content: 's' }]) };
  const mock = await startMockTavily(scenario);
  t.after(() => mock.server.close());

  const port = await freePort();
  const credentials = fakeCredentials({ TAVILY_API_KEY: 'tvly-from-store' });
  const ctx = fakeContext({ credentials });
  apply(ctx, { port, tavilyBaseUrl: `http://127.0.0.1:${mock.port}` });

  await waitFor(() => healthy(port));
  const { status, json } = await post(`http://127.0.0.1:${port}`, '/v1/messages', dshBody);
  assert.equal(status, 200);
  assert.equal(json.content[1].content[0].url, 'https://example.com/x');
  assert.equal(scenario.requests[0].auth, 'Bearer tvly-from-store');

  // 轮换：凭据库里的值变了，下一次请求就用新值
  credentials.values.set('TAVILY_API_KEY', 'tvly-rotated');
  await post(`http://127.0.0.1:${port}`, '/v1/messages', dshBody);
  assert.equal(scenario.requests[1].auth, 'Bearer tvly-rotated');

  await ctx.dispose();
  assert.equal(await healthy(port), false, '卸载后端口应释放');
});

test('RC1 搜索就绪状态随任意密钥槽增删变化，检查不访问上游也不切换提供方', async t => {
  const credentials = fakeCredentials();
  let provider;
  const ctx = fakeContext({
    credentials,
    web: {
      listProviders: () => ({ search: [provider], fetch: [] }),
      registerSearchProvider(value) { provider = value; return () => {}; },
    },
  });
  apply(ctx, { port: await freePort() });
  t.after(() => ctx.dispose());
  assert.equal(provider.available(), true);
  assert.equal(await provider.ready('deepseek-account'), false);
  credentials.values.set('TAVILY_API_KEY', '   ');
  assert.equal(await provider.ready(), false);
  credentials.values.set('TAVILY_API_KEY_10', 'tvly-example');
  assert.equal(await provider.ready('other'), true);
  credentials.values.set('TAVILY_API_KEY_2', 'tvly-second');
  credentials.values.delete('TAVILY_API_KEY_10');
  assert.equal(await provider.ready(), true);
  credentials.values.clear();
  assert.equal(await provider.ready(), false);
  assert.equal(provider.available(), true);
});

test('提供方下拉框：注册 Tavily 并通过宿主搜索，兼容端口被占用时仍能使用', async (t) => {
  const scenario = {
    requests: [],
    handler: okTavily([
      { title: 'T', url: 'https://example.com/x', content: 's', published_date: '2026-11-11' },
      { url: 'https://example.com/y' },
    ]),
  };
  const mock = await startMockTavily(scenario);
  t.after(() => mock.server.close());
  const providers = new Map();
  const credentials = fakeCredentials({ TAVILY_API_KEY: 'tvly-first', TAVILY_API_KEY_2: 'tvly-second' });
  const ctx = fakeContext({
    credentials,
    web: {
      listProviders: () => ({ search: [...providers.values()], fetch: [] }),
      registerSearchProvider(provider) {
        providers.set(provider.id, provider);
        return () => providers.delete(provider.id);
      },
    },
  });
  // 模拟兼容接口绑定失败，同时保留可用的 Tavily 上游。
  apply(ctx, { port: mock.port, tavilyBaseUrl: `http://127.0.0.1:${mock.port}` });
  t.after(() => ctx.dispose());
  const provider = providers.get('dsh-tavily-search');
  assert.equal(provider.title, 'Tavily');
  assert.equal(provider.available(), true);
  assert.deepEqual(await provider.search({ query: ' q ', maxResults: 1 }), {
    sources: [{ title: 'T', url: 'https://example.com/x', snippet: 's', publishedAt: '2026-11-11' }],
    truncated: true,
  });
  await provider.search({ query: 'q' });
  assert.deepEqual(scenario.requests.filter((request) => request.method === 'POST').map(({ auth, body }) => [auth, body.query, body.max_results]), [
    ['Bearer tvly-first', 'q', 1],
    ['Bearer tvly-second', 'q', 8],
  ]);
  await assert.rejects(provider.search({ query: 'q' }, AbortSignal.abort()), { name: 'AbortError' });
  credentials.values.clear();
  await assert.rejects(provider.search({ query: 'q' }), /未配置 Tavily API Key/);
  await ctx.dispose();
  assert.equal(providers.size, 0);
});

test('凭据库里没有 key：请求返回 401，提示去插件页填写', async (t) => {
  const port = await freePort();
  const ctx = fakeContext({ credentials: fakeCredentials() });
  apply(ctx, { port });
  t.after(() => ctx.dispose());

  await waitFor(() => healthy(port));
  const { status, json } = await post(`http://127.0.0.1:${port}`, '/v1/messages', dshBody);
  assert.equal(status, 401);
  assert.match(json.error.message, /插件」页的 Tavily 联网搜索卡片/);
});

test('凭据服务缺席时退回环境变量', async () => {
  const resolve = createKeyResolver({ get: () => undefined }, 'TAVILY_API_KEY', { TAVILY_API_KEY: ' tvly-env ' });
  assert.equal(await resolve(), 'tvly-env');
  const none = createKeyResolver({ get: () => undefined }, 'TAVILY_API_KEY', {});
  assert.equal(await none(), undefined);
});

test('多个 key：按引用顺序现取全部非空 key；凭据服务缺席时从环境变量取', async () => {
  const refs = ['TAVILY_API_KEY', 'TAVILY_API_KEY_2', 'TAVILY_API_KEY_3'];
  const credentials = fakeCredentials({ TAVILY_API_KEY: 'k1', TAVILY_API_KEY_3: ' k3 ' });
  assert.deepEqual(await createKeyResolver({ get: () => credentials }, refs)(), ['k1', 'k3']);
  assert.deepEqual(await createKeyResolver({ get: () => undefined }, refs, { TAVILY_API_KEY_2: 'e2' })(), ['e2']);
  assert.deepEqual(await createKeyResolver({ get: () => undefined }, refs, {})(), []);
});

test('createKeyInspector：逐槽位报告配置 / 可写 / 末 4 位，绝不带出完整 key', async () => {
  const refs = ['TAVILY_API_KEY', 'TAVILY_API_KEY_2', 'TAVILY_API_KEY_3'];
  const credentials = fakeCredentials({ TAVILY_API_KEY: 'tvly-0123456789abcd', TAVILY_API_KEY_3: 'short' });
  const slots = await createKeyInspector({ get: () => credentials }, refs)();
  assert.deepEqual(slots, [
    { ref: 'TAVILY_API_KEY', configured: true, writable: true, tail: 'abcd' },
    { ref: 'TAVILY_API_KEY_2', configured: false, writable: true, tail: '' },
    // 太短的 key 不露尾巴
    { ref: 'TAVILY_API_KEY_3', configured: true, writable: true, tail: '' },
  ]);
  assert.equal(JSON.stringify(slots).includes('0123456789'), false);
  assert.equal(keyTail('tvly-0123456789abcd'), 'abcd');

  const fromEnv = await createKeyInspector({ get: () => undefined }, refs, { TAVILY_API_KEY_2: 'tvly-env-key-wxyz' })();
  assert.deepEqual(fromEnv[1], { ref: 'TAVILY_API_KEY_2', configured: true, writable: false, source: 'env', tail: 'wxyz' });
  assert.equal(fromEnv[0].configured, false);
});

test('createKeyEntriesResolver：只返回已配置槽位的引用名、明文值与末 4 位', async () => {
  const refs = ['TAVILY_API_KEY', 'TAVILY_API_KEY_2', 'TAVILY_API_KEY_3'];
  const credentials = fakeCredentials({ TAVILY_API_KEY: 'tvly-0123456789abcd', TAVILY_API_KEY_3: ' short ' });
  assert.deepEqual(await createKeyEntriesResolver({ get: () => credentials }, refs)(), [
    { ref: 'TAVILY_API_KEY', value: 'tvly-0123456789abcd', tail: 'abcd' },
    { ref: 'TAVILY_API_KEY_3', value: 'short', tail: '' },
  ]);
  assert.deepEqual(await createKeyEntriesResolver({ get: () => undefined }, refs, { TAVILY_API_KEY_2: 'tvly-env-key-wxyz' })(), [
    { ref: 'TAVILY_API_KEY_2', value: 'tvly-env-key-wxyz', tail: 'wxyz' },
  ]);
});

test('apply：面板 /usage 路由可查各已配置 key 额度，禁用状态同样可用且不回显完整 key', async (t) => {
  const scenario = {
    requests: [],
    handler: (req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        key: { usage: 40, limit: null },
        account: { current_plan: 'Researcher', plan_usage: 40, plan_limit: 1000, paygo_usage: 0, paygo_limit: null },
      }));
    },
  };
  const mock = await startMockTavily(scenario);
  t.after(() => mock.server.close());

  const routes = new Map();
  const webServer = {
    register(route) {
      routes.set(route.path, route);
      return () => routes.delete(route.path);
    },
  };
  const secret = 'tvly-live-quota-abcd';
  const ctx = fakeContext({ credentials: fakeCredentials({ TAVILY_API_KEY: secret }), webServer });
  apply(ctx, { enabled: false, tavilyBaseUrl: `http://127.0.0.1:${mock.port}` });
  t.after(() => ctx.dispose());

  let status = 0;
  let body;
  const req = { method: 'GET', url: USAGE_PATH, headers: { host: '127.0.0.1:3000' }, socket: { remoteAddress: '127.0.0.1' } };
  const res = {
    writeHead(code) { status = code; },
    end(payload) { body = JSON.parse(payload); },
  };
  await routes.get(USAGE_PATH).handler(req, res);
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.keys.length, 1);
  assert.equal(body.keys[0].ref, 'TAVILY_API_KEY');
  assert.equal(body.keys[0].tail, 'abcd');
  assert.equal(body.keys[0].remaining, 960);
  assert.equal(JSON.stringify(body).includes(secret), false);
  assert.equal(scenario.requests[0].method, 'GET');
  assert.equal(scenario.requests[0].url, '/usage');
  assert.equal(scenario.requests[0].auth, `Bearer ${secret}`);
});

test('apply：多个 key 轮流用，被拒的 key 自动跳过', async (t) => {
  const scenario = {
    requests: [],
    handler: (req, res) => {
      const bad = req.headers.authorization === 'Bearer tvly-exhausted';
      res.writeHead(bad ? 432 : 200, { 'content-type': 'application/json' });
      res.end(bad ? '{}' : JSON.stringify({ results: [] }));
    },
  };
  const mock = await startMockTavily(scenario);
  t.after(() => mock.server.close());

  const port = await freePort();
  const credentials = fakeCredentials({ TAVILY_API_KEY: 'tvly-exhausted', TAVILY_API_KEY_2: 'tvly-good' });
  const ctx = fakeContext({ credentials });
  apply(ctx, { port, tavilyBaseUrl: `http://127.0.0.1:${mock.port}` });
  t.after(() => ctx.dispose());

  await waitFor(() => healthy(port));
  for (let index = 0; index < 2; index += 1) {
    const { status } = await post(`http://127.0.0.1:${port}`, '/v1/messages', dshBody);
    assert.equal(status, 200);
  }
  assert.deepEqual(
    scenario.requests.map((request) => request.auth),
    ['Bearer tvly-exhausted', 'Bearer tvly-good', 'Bearer tvly-good'],
  );
});

test('enabled:false 时不监听', async () => {
  const port = await freePort();
  const ctx = fakeContext();
  apply(ctx, { enabled: false, port });
  assert.equal(ctx.disposers.length, 0);
  assert.equal(await healthy(port), false);
});

test('端口上已有同类适配服务 → external；被别的程序占着 → conflict', async (t) => {
  const logger = memoryLogger();

  // 同类：/health 返回同样的服务标识
  const shimLike = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'tavily-anthropic-search', provider: 'tavily' }));
  });
  await new Promise((resolve) => shimLike.listen(0, '127.0.0.1', resolve));
  t.after(() => shimLike.close());
  const external = new ShimRuntime({
    host: '127.0.0.1',
    port: shimLike.address().port,
    endpoint: 'x',
    shim: {},
    resolveApiKey: async () => 'k',
    logger,
    label: 'test',
  });
  assert.equal((await external.start()).state, 'external');

  // 异类：随便一个不认识的 HTTP 服务
  const other = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
  t.after(() => other.close());
  const conflict = new ShimRuntime({
    host: '127.0.0.1',
    port: other.address().port,
    endpoint: 'x',
    shim: {},
    resolveApiKey: async () => 'k',
    logger,
    label: 'test',
  });
  const status = await conflict.start();
  assert.equal(status.state, 'conflict');
  assert.match(status.reason, /已被其它程序占用/);
});

test('importLegacyKey：只在未配置且可写时写入', async () => {
  const empty = fakeCredentials();
  assert.equal(await importLegacyKey(empty, { ref: 'TAVILY_API_KEY', value: 'tvly-file' }), 'imported');
  assert.equal(empty.values.get('TAVILY_API_KEY'), 'tvly-file');

  const configured = fakeCredentials({ TAVILY_API_KEY: 'tvly-kept' });
  assert.equal(await importLegacyKey(configured, { ref: 'TAVILY_API_KEY', value: 'tvly-file' }), 'configured');
  assert.equal(configured.values.get('TAVILY_API_KEY'), 'tvly-kept');

  const readOnly = fakeCredentials({}, { writable: false });
  assert.equal(await importLegacyKey(readOnly, { ref: 'TAVILY_API_KEY', value: 'tvly-file' }), 'read-only');
  assert.equal(readOnly.values.size, 0);

  assert.equal(await importLegacyKey(empty, { ref: 'TAVILY_API_KEY', value: '' }), 'absent');
  assert.equal(await importLegacyKey(undefined, { ref: 'TAVILY_API_KEY', value: 'v' }), 'unavailable');
});

test('apply 配了 importEnvFile：从 .env 导入到凭据库', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tavily-import-'));
  const file = join(dir, '.env');
  writeFileSync(file, 'TAVILY_API_KEY=tvly-legacy\n', 'utf8');

  const port = await freePort();
  const credentials = fakeCredentials();
  const ctx = fakeContext({ credentials });
  apply(ctx, { port, importEnvFile: file });
  t.after(() => ctx.dispose());

  await waitFor(() => credentials.values.get('TAVILY_API_KEY'));
  assert.equal(credentials.values.get('TAVILY_API_KEY'), 'tvly-legacy');
  assert.ok(ctx.logger.lines.some((line) => line.text.includes('导入 DSH 凭据库')));
});
