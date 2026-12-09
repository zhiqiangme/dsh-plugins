/**
 * 额度查询测试：Tavily /usage 响应解析、各类异常与密钥脱敏、按 Key 缓存、并发去重与限流退避。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createUsageChecker,
  fetchKeyUsage,
  parseRetryAfterSeconds,
  parseUsagePayload,
} from '../lib/usage.js';
import { startMockTavily } from './helpers.mjs';

test('parseUsagePayload：免费套餐、单 Key 限额、按量付费、纯 Key 结构与非法响应', () => {
  const free = parseUsagePayload({
    key: { usage: 120, limit: null, search_usage: 120 },
    account: { current_plan: 'Researcher', plan_usage: 120, plan_limit: 1000, paygo_usage: 0, paygo_limit: null },
  });
  assert.deepEqual(free, {
    key: { usage: 120, limit: null, remaining: null, searchUsage: 120 },
    account: {
      plan: 'Researcher',
      planUsage: 120,
      planLimit: 1000,
      planRemaining: 880,
      paygoUsage: 0,
      paygoLimit: null,
      paygoRemaining: null,
    },
    remaining: 880,
    limit: 1000,
    usage: 120,
    exhausted: false,
    paygoActive: false,
  });

  // 免费套餐用尽（未开按量）
  const freeOut = parseUsagePayload({
    key: { usage: 1000, limit: null },
    account: { current_plan: 'Researcher', plan_usage: 1000, plan_limit: 1000, paygo_usage: 0, paygo_limit: null },
  });
  assert.equal(freeOut.remaining, 0);
  assert.equal(freeOut.exhausted, true);
  assert.equal(freeOut.paygoActive, false);

  // 单 Key 上限比套餐剩余更紧：按更紧的约束计算有效剩余；单 Key 触顶时即使有按量也算耗尽
  const tightKey = parseUsagePayload({
    key: { usage: 450, limit: 500 },
    account: { current_plan: 'Bootstrap', plan_usage: 500, plan_limit: 15000, paygo_usage: 0, paygo_limit: 100 },
  });
  assert.equal(tightKey.remaining, 50);
  assert.equal(tightKey.limit, 500);
  assert.equal(tightKey.exhausted, false);

  const cappedOut = parseUsagePayload({
    key: { usage: 500, limit: 500 },
    account: { current_plan: 'Bootstrap', plan_usage: 500, plan_limit: 15000, paygo_usage: 0, paygo_limit: 100 },
  });
  assert.equal(cappedOut.remaining, 0);
  assert.equal(cappedOut.exhausted, true);
  assert.equal(cappedOut.paygoActive, false);

  // 套餐用尽但按量付费有余量：不误判耗尽，标记 paygoActive
  const paygo = parseUsagePayload({
    key: { usage: 4025, limit: null },
    account: { current_plan: 'Project', plan_usage: 4000, plan_limit: 4000, paygo_usage: 25, paygo_limit: 100 },
  });
  assert.equal(paygo.exhausted, false);
  assert.equal(paygo.paygoActive, true);
  assert.equal(paygo.account.paygoRemaining, 75);

  // 套餐与按量同时用尽
  const paygoOut = parseUsagePayload({
    key: { usage: 4100, limit: null },
    account: { current_plan: 'Project', plan_usage: 4000, plan_limit: 4000, paygo_usage: 100, paygo_limit: 100 },
  });
  assert.equal(paygoOut.exhausted, true);
  assert.equal(paygoOut.paygoActive, false);

  // 只有 key 段或无限额账号
  const keyOnly = parseUsagePayload({ key: { usage: 150, limit: 1000 } });
  assert.equal(keyOnly.remaining, 850);
  assert.equal(keyOnly.limit, 1000);

  const unbounded = parseUsagePayload({ key: { usage: 300, limit: null }, account: { current_plan: 'Enterprise', plan_usage: 300, plan_limit: null } });
  assert.equal(unbounded.remaining, null);
  assert.equal(unbounded.limit, null);
  assert.equal(unbounded.usage, 300);
  assert.equal(unbounded.exhausted, false);

  // 无有效结构 / 缺少任何数值字段
  for (const bad of [null, undefined, [], {}, { key: {} }, { other: 1 }]) {
    assert.equal(parseUsagePayload(bad), undefined);
  }
});

test('parseRetryAfterSeconds：秒数、HTTP-date 与非法值', () => {
  const base = Date.parse('2026-12-09T12:00:00.000Z');
  assert.equal(parseRetryAfterSeconds('45', () => base), 45);
  assert.equal(parseRetryAfterSeconds('12.2', () => base), 13);
  assert.equal(parseRetryAfterSeconds('Wed, 09 Dec 2026 12:01:30 GMT', () => base), 90);
  assert.equal(parseRetryAfterSeconds('Wed, 09 Dec 2026 11:59:00 GMT', () => base), undefined);
  assert.equal(parseRetryAfterSeconds('0', () => base), undefined);
  assert.equal(parseRetryAfterSeconds('not-a-date', () => base), undefined);
});

test('fetchKeyUsage：成功走 GET /usage + Bearer，错误分类清晰且绝不泄露明文 key', async (t) => {
  let responder;
  const scenario = { requests: [], handler: (req, res) => responder(req, res) };
  const mock = await startMockTavily(scenario);
  t.after(() => mock.server.close());
  const baseUrl = `http://127.0.0.1:${mock.port}`;
  const secret = 'tvly-secret-key-9999';

  responder = (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      key: { usage: 20, limit: null },
      account: { current_plan: 'Researcher', plan_usage: 20, plan_limit: 1000, paygo_usage: 0, paygo_limit: null },
    }));
  };
  const ok = await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: `${baseUrl}/` });
  assert.equal(ok.ok, true);
  assert.equal(ok.remaining, 980);
  assert.equal(scenario.requests[0].method, 'GET');
  assert.equal(scenario.requests[0].url, '/usage');
  assert.equal(scenario.requests[0].auth, `Bearer ${secret}`);

  // 401 回显了 key 也必须脱敏
  responder = (_req, res) => {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ detail: { error: `Invalid API key: ${secret}` } }));
  };
  const invalid = await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'invalid_key');
  assert.equal(invalid.reason.includes(secret), false);
  assert.match(invalid.reason, /\[redacted\]/);

  // 403 / 404 / 429(Retry-After) / 500 / 非 JSON / 缺少字段
  responder = (_req, res) => {
    res.writeHead(403);
    res.end('disabled');
  };
  assert.equal((await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl })).code, 'forbidden');

  responder = (_req, res) => {
    res.writeHead(404);
    res.end('Not Found');
  };
  assert.equal((await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl })).code, 'unsupported');

  responder = (_req, res) => {
    res.writeHead(429, { 'retry-after': '120' });
    res.end('Too Many Requests');
  };
  const limited = await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl });
  assert.equal(limited.code, 'rate_limited');
  assert.equal(limited.retryAfterSec, 120);

  responder = (_req, res) => {
    res.writeHead(500);
    res.end('upstream boom');
  };
  const serverErr = await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl });
  assert.equal(serverErr.code, 'http_error');
  assert.equal(serverErr.status, 500);

  responder = (_req, res) => {
    res.writeHead(200);
    res.end('<html>not json</html>');
  };
  assert.equal((await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl })).code, 'invalid_response');

  responder = (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
  };
  assert.equal((await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl })).code, 'unsupported');

  // 超时
  const hang = (_url, { signal }) => new Promise((_resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('did not abort')), 1_000);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    }, { once: true });
  });
  const timedOut = await fetchKeyUsage({ apiKey: secret, tavilyBaseUrl: baseUrl, fetchImpl: hang, timeoutMs: 20 });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.code, 'timeout');
});

test('createUsageChecker：按 Key 缓存、并发去重、增换 Key 增量查、429 退避与 5xx 不缓存', async () => {
  let clock = 1_000;
  let entries = [
    { ref: 'TAVILY_API_KEY', value: 'tvly-key-one-aaaa', tail: 'aaaa' },
    { ref: 'TAVILY_API_KEY_2', value: 'tvly-key-two-bbbb', tail: 'bbbb' },
  ];
  const counts = { one: 100, two: 200 };
  let mode = 'ok';
  const calls = [];
  let releasePending;

  const fetchImpl = async (_url, options) => {
    const token = options.headers.authorization.replace(/^Bearer\s+/, '');
    calls.push(token);
    if (mode === 'hold') {
      await new Promise((resolve) => { releasePending = resolve; });
    }
    if (mode === 'rate_limited') {
      return {
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '30' }),
        text: async () => 'Too Many Requests',
      };
    }
    if (mode === 'error') {
      return {
        ok: false,
        status: 502,
        headers: new Headers(),
        text: async () => 'bad gateway',
      };
    }
    const usage = token.includes('one') ? counts.one : counts.two;
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => JSON.stringify({
        key: { usage, limit: null },
        account: { current_plan: 'Researcher', plan_usage: usage, plan_limit: 1000, paygo_usage: 0, paygo_limit: null },
      }),
    };
  };

  const check = createUsageChecker({
    resolveKeyEntries: async () => entries,
    fetchImpl,
    ttlMs: 10_000,
    now: () => clock,
  });

  // 首次查询：2 把 key 各查一次
  const first = await check();
  assert.equal(first.ok, true);
  assert.deepEqual(
    first.keys.map((item) => [item.ref, item.remaining, item.cached]),
    [
      ['TAVILY_API_KEY', 900, false],
      ['TAVILY_API_KEY_2', 800, false],
    ],
  );
  assert.equal(calls.length, 2);
  assert.equal(JSON.stringify(first).includes('tvly-key-one'), false, '返回结果不含明文 key');

  // TTL 内重复查询走缓存，不发请求
  counts.one = 500;
  const cached = await check();
  assert.deepEqual(cached.keys.map((item) => [item.remaining, item.cached]), [[900, true], [800, true]]);
  assert.equal(calls.length, 2);

  // 仅替换第 2 把 key：第 1 把继续命中缓存，第 2 把重新查
  entries = [
    { ref: 'TAVILY_API_KEY', value: 'tvly-key-one-aaaa', tail: 'aaaa' },
    { ref: 'TAVILY_API_KEY_2', value: 'tvly-key-two-cccc', tail: 'cccc' },
  ];
  counts.two = 250;
  const partial = await check();
  assert.deepEqual(partial.keys.map((item) => [item.tail, item.remaining, item.cached]), [['aaaa', 900, true], ['cccc', 750, false]]);
  assert.equal(calls.length, 3);

  // force + refs 筛选：只强刷指定槽位
  const forcedOne = await check({ force: true, refs: ['TAVILY_API_KEY'] });
  assert.equal(forcedOne.keys.length, 1);
  assert.equal(forcedOne.keys[0].remaining, 500);
  assert.equal(forcedOne.keys[0].cached, false);
  assert.equal(calls.length, 4);

  // 过期后并发触发：同一把 key 只发一次上游请求
  clock += 20_000;
  entries = [{ ref: 'TAVILY_API_KEY', value: 'tvly-key-one-aaaa', tail: 'aaaa' }];
  mode = 'hold';
  const a = check();
  const b = check();
  await new Promise((resolve) => setImmediate(resolve));
  releasePending();
  const [resA, resB] = await Promise.all([a, b]);
  assert.equal(calls.length, 5);
  assert.equal(resA.keys[0].remaining, 500);
  assert.equal(resB.keys[0].remaining, 500);

  // 429 退避：退避窗口内非强制调用直接返回缓存的 429，不继续打上游；force 绕过
  clock += 20_000;
  mode = 'rate_limited';
  const rl1 = await check();
  assert.equal(rl1.keys[0].code, 'rate_limited');
  assert.equal(calls.length, 6);
  const rl2 = await check();
  assert.equal(rl2.keys[0].code, 'rate_limited');
  assert.equal(rl2.keys[0].cached, true);
  assert.equal(calls.length, 6);
  mode = 'ok';
  const afterForce = await check({ force: true });
  assert.equal(afterForce.keys[0].ok, true);
  assert.equal(calls.length, 7);

  // 5xx 不缓存：下一次立即重试
  clock += 20_000;
  mode = 'error';
  assert.equal((await check()).keys[0].ok, false);
  mode = 'ok';
  assert.equal((await check()).keys[0].ok, true);
  assert.equal(calls.length, 9);
});
