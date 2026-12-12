import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import {
  checkLatestVersion,
  compareVersions,
  createVersionChecker,
} from '../lib/update.js';
import {
  STATUS_PATH,
  TEST_PATH,
  VERSION_PATH,
  registerPanelRoutes,
  requestRejection,
} from '../lib/web.js';

function fakeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(status, headers) {
      this.statusCode = status;
      this.headers = headers;
    },
    end(chunk) {
      this.body = String(chunk ?? '');
    },
    json() {
      return JSON.parse(this.body);
    },
  };
  return res;
}

function fakeReq({ method = 'GET', url = '/', headers = {}, body, remoteAddress = '127.0.0.1' } = {}) {
  const chunks = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const stream = Readable.from(chunks);
  stream.method = method;
  stream.url = url;
  stream.headers = { host: '127.0.0.1:4321', ...headers };
  stream.socket = { remoteAddress };
  return stream;
}

test('版本比较与双源检查：取最高可用版本并缓存成功结果', async () => {
  assert.ok(compareVersions('26.12.11', '26.12.10') > 0);
  assert.ok(compareVersions('27.1.1', '26.12.31') > 0);
  assert.equal(compareVersions('26.12.11', '26.12.11'), 0);
  assert.ok(Number.isNaN(compareVersions('invalid', '26.12.11')));

  const result = await checkLatestVersion({
    name: '@zhiqiangme/dsh-auto-review',
    current: '26.12.11',
    registries: ['https://r1.example', 'https://r2.example'],
    fetchImpl: async (url) => {
      if (url.startsWith('https://r1.example')) return { ok: false, status: 503 };
      return { ok: true, json: async () => ({ latest: '26.12.15' }) };
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.latestVersion, '26.12.15');
  assert.equal(result.updateAvailable, true);

  let calls = 0;
  let now = 1000;
  const checker = createVersionChecker({
    name: '@zhiqiangme/dsh-auto-review',
    current: '26.12.11',
    registries: ['https://r.example'],
    ttlMs: 10_000,
    now: () => now,
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, json: async () => ({ latest: '26.12.11' }) };
    },
  });
  await checker();
  await checker();
  assert.equal(calls, 1, '缓存期内不重复请求');
  await checker({ force: true });
  assert.equal(calls, 2, 'force=true 绕过缓存');
  now += 20_000;
  await checker();
  assert.equal(calls, 3, '过期后重新查询');
});

test('requestRejection：0.3.0 peer 放行、中止拒绝；0.2.x 委托 connection；旧宿主按回环与同源兜底', () => {
  // DSH 0.3.0+：webServer 已按 auth:'required' 鉴权，非回环来源拿到 peer 也直接放行
  assert.equal(requestRejection(fakeReq({ remoteAddress: '192.168.1.5' }), undefined, {}), undefined);
  assert.equal(requestRejection(fakeReq(), { requestRejection: () => 401 }, {}), undefined, 'peer 优先于 connection');
  assert.equal(requestRejection(fakeReq({ remoteAddress: '192.168.1.5' }), undefined, { signal: { aborted: true } }), 401);

  // DSH 0.2.x
  assert.equal(requestRejection(fakeReq(), { requestRejection: () => 401 }), 401);
  assert.equal(requestRejection(fakeReq({ remoteAddress: '192.168.1.5' }), { requestRejection: () => undefined }), undefined);

  // 更旧宿主
  assert.equal(requestRejection(fakeReq({ remoteAddress: '192.168.1.5' })), 403);
  assert.equal(requestRejection(fakeReq({ headers: { 'sec-fetch-site': 'cross-site' } })), 403);
  assert.equal(requestRejection(fakeReq({ headers: { origin: 'http://evil.example' } })), 403);
  assert.equal(requestRejection(fakeReq({ headers: { origin: 'http://127.0.0.1:4321' } })), undefined);
});

test('面板路由支持 /status、/test（含草稿与默认模型兜底）、/version 与鉴权校验', async () => {
  const routes = new Map();
  const ctx = {
    webServer: {
      register(entry) {
        routes.set(entry.path, entry.handler);
        return () => routes.delete(entry.path);
      },
    },
    agentDefaultModel: {
      currentSelection: () => ({ provider: 'deepseek-account', model: 'deepseek-chat' }),
    },
    effect(fn) {
      fn();
    },
  };

  const testCalls = [];
  let forceFlag;
  registerPanelRoutes(ctx, {
    logger: { warn() {} },
    getSettings: () => ({ defaultAutoReview: true, provider: '', model: '', reasoningEffort: '', scope: 'all', chineseReason: true, reviewTimeoutMs: 60000 }),
    getDefaultModeStatus: () => ({ autoAvailable: true, permissionServiceAvailable: true, hostDefaultPreset: 'workspace-write' }),
    getLastReview: () => ({ at: '2026-12-11T00:00:00Z', provider: 'deepseek-account', model: 'deepseek-chat', outcome: 'allow', elapsedMs: 120 }),
    getLlm: () => ({ stream() {} }),
    runTest: async (args) => {
      testCalls.push(args);
      return { ok: true, provider: args.provider, model: args.model, elapsedMs: 88, decision: { risk: 'low', decision: 'allow' } };
    },
    checkVersion: async ({ force }) => {
      forceFlag = force;
      return { ok: true, currentVersion: '26.12.11', latestVersion: '26.12.11', updateAvailable: false };
    },
  });

  // GET /status
  const statusRes = fakeRes();
  await routes.get(STATUS_PATH)(fakeReq({ method: 'GET', url: STATUS_PATH }), statusRes);
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.json().autoAvailable, true);
  assert.equal(statusRes.json().defaultModel.model, 'deepseek-chat');

  // POST /test（跟随主模型时自动回落到宿主默认主模型）
  const fallbackRes = fakeRes();
  await routes.get(TEST_PATH)(fakeReq({
    method: 'POST', url: TEST_PATH, headers: { 'content-type': 'application/json' }, body: { provider: '', model: '' },
  }), fallbackRes);
  assert.equal(fallbackRes.statusCode, 200);
  assert.equal(testCalls[0].provider, 'deepseek-account');
  assert.equal(testCalls[0].model, 'deepseek-chat');

  // POST /test（测试未保存的草稿模型）
  const draftRes = fakeRes();
  await routes.get(TEST_PATH)(fakeReq({
    method: 'POST', url: TEST_PATH, headers: { 'content-type': 'application/json' },
    body: { provider: 'openrouter', model: 'fast-model', reasoningEffort: 'low' },
  }), draftRes);
  assert.equal(draftRes.statusCode, 200);
  assert.equal(testCalls[1].provider, 'openrouter');
  assert.equal(testCalls[1].model, 'fast-model');
  assert.equal(testCalls[1].reasoningEffort, 'low');

  // POST 非 JSON 被 415 拒绝
  const badCt = fakeRes();
  await routes.get(TEST_PATH)(fakeReq({ method: 'POST', url: TEST_PATH, headers: { 'content-type': 'text/plain' }, body: '{}' }), badCt);
  assert.equal(badCt.statusCode, 415);

  // GET /version?force=1
  const verRes = fakeRes();
  await routes.get(VERSION_PATH)(fakeReq({ method: 'GET', url: `${VERSION_PATH}?force=1` }), verRes);
  assert.equal(verRes.statusCode, 200);
  assert.equal(forceFlag, true);

  // DSH 0.3.0：宿主透传 peer 后放行非回环请求；会话在途中被中止则 401
  const peerRes = fakeRes();
  await routes.get(STATUS_PATH)(fakeReq({ method: 'GET', url: STATUS_PATH, remoteAddress: '192.168.1.5' }), peerRes, {});
  assert.equal(peerRes.statusCode, 200);
  const abortedRes = fakeRes();
  await routes.get(STATUS_PATH)(fakeReq({ method: 'GET', url: STATUS_PATH }), abortedRes, { signal: { aborted: true } });
  assert.equal(abortedRes.statusCode, 401);
});

test('面板路由绑定注入回来的 scoped：webServer 重载先释放旧路由，重新注册不撞路径', () => {
  const routes = new Map();
  const webServer = {
    register(entry) {
      if (routes.has(entry.path)) throw new Error(`duplicate route: ${entry.path}`);
      routes.set(entry.path, entry.handler);
      return () => routes.delete(entry.path);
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
  const options = {
    logger: { warn() {} },
    getSettings: () => ({}),
    getDefaultModeStatus: () => ({}),
    getLastReview: () => undefined,
    getLlm: () => ({ stream() {} }),
    runTest: async () => ({ ok: true }),
    checkVersion: async () => ({ ok: true }),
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

  registerPanelRoutes(ctx, options);
  const first = scopeOf();
  mount(first);
  assert.deepEqual([...routes.keys()].sort(), [STATUS_PATH, TEST_PATH, VERSION_PATH].sort());

  first.dispose();
  assert.equal(routes.size, 0, 'scope 释放后旧路由一并注销');

  const second = scopeOf();
  assert.doesNotThrow(() => mount(second), '重载后同一路径可以重新注册');
  assert.equal(routes.size, 3);
  second.dispose();
});
