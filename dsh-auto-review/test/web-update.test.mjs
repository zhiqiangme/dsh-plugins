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

test('requestRejection 优先委托宿主 connection，无宿主服务时按回环与同源兜底', () => {
  assert.equal(requestRejection(fakeReq(), { requestRejection: () => 401 }), 401);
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
});
