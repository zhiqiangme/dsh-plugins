import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { MAX_RETRIES } from '../lib/config.js';
import {
  MAGPIE_REVIEW_HEADER_VALUE,
  MAGPIE_REVIEW_KIND,
  MAGPIE_SUBAGENT_HEADER,
  REASON_POLICY_MARKER,
  REVIEW_POLICY_PREFIX,
  REVIEW_PURPOSE,
  REVIEWER_TIMEOUT_CODE,
  applyReviewHeaders,
  isMagpieRoute,
  isReviewRequest,
  parseStrictDecision,
  routeReview,
  runTestReview,
  withChineseReasonPolicy,
  withReviewDeadline,
} from '../lib/review-route.js';

async function* chunksOf(items) {
  for (const item of items) yield item;
}

async function collect(stream) {
  const result = [];
  for await (const chunk of stream) result.push(chunk);
  return result;
}

function decisionChunks(text) {
  return chunksOf([
    { type: 'block-start', index: 0, blockType: 'text' },
    { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]);
}

function frozenReviewOptions(overrides = {}) {
  const options = {
    provider: 'deepseek-account',
    model: 'deepseek-reasoner',
    system: `${REVIEW_POLICY_PREFIX}Policy body`,
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'ENVIRONMENT\n{"cwd":"/workspace"}' }] },
      {
        role: 'user',
        content: [{
          type: 'text',
          text: JSON.stringify({
            kind: 'tool-call',
            role: 'fact',
            mode: 'native',
            name: 'read',
            arguments: '{"file_path":"README.md"}',
          }),
        }],
      },
    ],
    temperature: 0,
    purpose: 'auto-review',
    ...overrides,
  };
  return Object.freeze(options);
}

test('isReviewRequest 识别 purpose 或 REVIEW_POLICY 前缀，普通对话放行', () => {
  assert.equal(isReviewRequest({ provider: 'p', model: 'm', system: 'You are helpful.' }), false);
  assert.equal(isReviewRequest({ provider: 'p', model: 'm', purpose: 'auto-review' }), true);
  assert.equal(isReviewRequest({ provider: 'p', model: 'm', system: `${REVIEW_POLICY_PREFIX}Rules` }), true);
});

test('withChineseReasonPolicy 幂等追加简体中文拒绝原因约束', () => {
  const base = `${REVIEW_POLICY_PREFIX}Rules`;
  const once = withChineseReasonPolicy(base);
  assert.ok(once.includes(REASON_POLICY_MARKER));
  assert.equal(withChineseReasonPolicy(once), once);
  assert.equal(withChineseReasonPolicy('Other system prompt'), 'Other system prompt');
});

test('保持宿主选定的审查模型；改写后不会对冻结对象变异，且重入不会死循环', async () => {
  const dispatched = [];
  const records = [];
  const options = frozenReviewOptions();
  const settings = {
    provider: '',
    model: '',
    reasoningEffort: 'low',
    scope: 'all',
    chineseReason: true,
    reviewTimeoutMs: 0,
  };

  const dispatch = (req) => {
    dispatched.push(req);
    // 模拟重入 llm/stream waterfall：已标记请求必须返回 undefined
    assert.equal(routeReview(req, settings, { dispatch }), undefined);
    return decisionChunks('{"risk":"low","decision":"allow"}');
  };

  const stream = routeReview(options, settings, { dispatch, onRecord: (r) => records.push(r) });
  assert.ok(stream);
  const chunks = await collect(stream);
  assert.equal(chunks.at(-1).reason.kind, 'stop');
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].provider, 'deepseek-account');
  assert.equal(dispatched[0].model, 'deepseek-reasoner');
  assert.equal(dispatched[0].reasoningEffort, undefined, '跟随主模型时不附加独立思考强度');
  assert.ok(dispatched[0].system.includes(REASON_POLICY_MARKER));
  assert.equal(records.length, 1);
  assert.equal(records[0].outcome, 'allow');
});

test('审查与重试沿用 DSH 解析的模型和思考强度，忽略旧路由并记录实际选择', async () => {
  const dispatched = [];
  const records = [];
  const native = { provider: 'magpie', model: 'review/flash', reasoningEffort: 'off' };
  const legacy = { provider: 'legacy', model: 'old-reviewer', reasoningEffort: 'low' };
  await collect(routeReview(frozenReviewOptions(native), legacy, {
    dispatch(req) {
      dispatched.push(req);
      return decisionChunks(dispatched.length === 1 ? 'invalid' : '{"risk":"low","decision":"allow"}');
    },
    onRecord: (record) => records.push(record),
  }));
  assert.equal(dispatched.length, 2);
  assert.equal(records.length, 1);
  for (const { provider, model, reasoningEffort } of [...dispatched, ...records]) {
    assert.deepEqual({ provider, model, reasoningEffort }, native);
  }
});

test('测试模型复用内置审查任务的路由和思考强度配置，不再接受独立模型', async () => {
  const route = { provider: 'p', model: 'm' };
  const configure = (controls) => ({ ...controls, reasoningEffort: 'low' });
  const result = await runTestReview({
    resolveReviewer: () => ({ route, configure }),
    llm: {
      async prepareCall(config, signal, apply) {
        assert.deepEqual(config, { ...route, temperature: 0 });
        assert.equal(apply, configure);
        return {
          config: apply(config),
          stream(req) {
            assert.equal(routeReview(req, {}, {}), undefined);
            return decisionChunks('{"risk":"low","decision":"allow"}');
          },
        };
      },
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.reasoningEffort, 'low');
});

test('宿主无法解析审查任务时不向默认主模型发送测试', async () => {
  let prepared = false;
  const result = await runTestReview({
    resolveReviewer: () => { throw new Error('AUXILIARY_MODEL_UNAVAILABLE'); },
    llm: { prepareCall() { prepared = true; } },
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'AUXILIARY_MODEL_UNAVAILABLE');
  assert.equal(prepared, false);
});

test('sensitive 范围过滤跳过项目内普通读取，直接产出合成 allow 流而不调模型', async () => {
  let called = 0;
  const records = [];
  const stream = routeReview(
    frozenReviewOptions(),
    { provider: 'p', model: 'm', scope: 'sensitive', chineseReason: true, reviewTimeoutMs: 1000 },
    {
      dispatch: () => { called += 1; return decisionChunks('{"risk":"low","decision":"allow"}'); },
      onRecord: (record) => records.push(record),
    },
  );
  const chunks = await collect(stream);
  assert.equal(called, 0);
  assert.equal(chunks.find((c) => c.type === 'text-delta').text, '{"risk":"low","decision":"allow"}');
  assert.equal(records[0].outcome, 'skipped');
});

test('仅敏感操作将未知工具送交审查模型，并保留模型的拒绝结果', async () => {
  const options = frozenReviewOptions({
    messages: [
      { role: 'user', content: 'ENVIRONMENT\n{"cwd":"/workspace"}' },
      { role: 'user', content: JSON.stringify({ kind: 'tool-call', mode: 'native', name: 'future_tool', arguments: '{}' }) },
    ],
  });
  const denial = '{"risk":"high","decision":"deny"}';
  const dispatched = [];
  const chunks = await collect(routeReview(options, { scope: 'sensitive', chineseReason: true }, {
    dispatch: (req) => {
      dispatched.push(req);
      return decisionChunks(denial);
    },
  }));
  assert.equal(dispatched.length, 1);
  assert.deepEqual(dispatched[0].messages, options.messages);
  assert.equal(chunks.find((chunk) => chunk.type === 'text-delta').text, denial);
});

test('审查超时中止底层请求并发出 REVIEWER_TIMEOUT 结束块', async () => {
  let aborted = false;
  const neverEnding = {
    [Symbol.asyncIterator]() {
      return {
        next: () => new Promise(() => {}),
        return: async () => ({ done: true, value: undefined }),
      };
    },
  };
  const chunks = await collect(withReviewDeadline(neverEnding, 25, () => { aborted = true; }));
  assert.equal(aborted, true);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].type, 'finish');
  assert.equal(chunks[0].reason.kind, 'error');
  assert.equal(chunks[0].reason.failure.code, REVIEWER_TIMEOUT_CODE);
});

test('20 秒只等首字，正文或推理开始后可长时间停顿，直到审查结束', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const allow = '{"risk":"low","decision":"allow"}';
  for (const { first, follow } of [
    {
      first: { type: 'text-delta', index: 0, text: '{' },
      follow: { type: 'text-delta', index: 0, text: allow.slice(1) },
    },
    {
      first: { type: 'reasoning-delta', index: 0, text: '思考' },
      follow: { type: 'text-delta', index: 1, text: allow },
    },
    { first: { type: 'block-end', index: 0, block: { type: 'text', text: allow } } },
    {
      first: { type: 'block-end', index: 0, block: { type: 'reasoning', text: '思考' } },
      follow: { type: 'text-delta', index: 1, text: allow },
    },
    // reasoning_opaque / reasoning_details 只产生开块，没有可见推理增量。
    {
      first: { type: 'block-start', index: 0, blockType: 'reasoning' },
      follow: { type: 'text-delta', index: 1, text: allow },
    },
    {
      first: { type: 'block-start', index: 0, blockType: 'text' },
      follow: { type: 'text-delta', index: 0, text: allow },
    },
  ]) {
    const signals = [];
    const records = [];
    const chunks = await collect(routeReview(frozenReviewOptions(), { reviewTimeoutMs: 20_000 }, {
      async *dispatch({ signal }) {
        signals.push(signal);
        t.mock.timers.tick(1800);
        yield first;
        t.mock.timers.tick(60_000);
        if (follow) yield follow;
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
      onRecord: (record) => records.push(record),
    }));
    assert.deepEqual(signals.map((signal) => signal.aborted), [false]);
    assert.equal(chunks.at(-1).reason.kind, 'stop');
    assert.deepEqual(records.map((record) => record.outcome), ['allow']);
  }
});

test('已出首字后用户仍可取消卡住的审查，且不重试', { timeout: 1000 }, async () => {
  const caller = new AbortController();
  let calls = 0;
  const stream = routeReview(frozenReviewOptions({ signal: caller.signal }), { reviewTimeoutMs: 20_000 }, {
    async *dispatch() {
      calls++;
      yield { type: 'reasoning-delta', index: 0, text: '开始' };
      caller.abort();
      await new Promise(() => {});
    },
  });
  await assert.rejects(collect(stream), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('首轮异常只重发一次审查，宿主只收到重试的完整结果，不混入首轮内容', async () => {
  const allow = '{"risk":"low","decision":"allow"}';
  const partial = { type: 'text-delta', index: 0, text: '{"risk":' };
  const stop = { type: 'finish', reason: { kind: 'stop' } };
  const error = { type: 'finish', reason: { kind: 'error', failure: { code: 'BUSY' } } };
  for (const first of [
    () => { throw new Error('offline'); },
    async function* () { yield partial; throw new Error('disconnected'); },
    () => chunksOf([partial, error]),
    () => chunksOf([partial]),
    () => decisionChunks('not JSON'),
    () => decisionChunks('{"risk":"high","decision":"allow"}'),
    () => chunksOf([partial, { type: 'text-delta', index: 1, text: '"low","decision":"allow"}' }, stop]),
    () => chunksOf([stop, partial]),
  ]) {
    const sent = [];
    const records = [];
    const settings = { chineseReason: false, reviewTimeoutMs: 0 };
    const chunks = await collect(routeReview(frozenReviewOptions(), settings, {
      dispatch(req) {
        sent.push(req);
        assert.equal(routeReview(req, settings, {}), undefined);
        return sent.length === 1 ? first() : decisionChunks(allow);
      },
      onRecord: (r) => records.push(r),
    }));
    assert.equal(sent.length, 2);
    assert.notEqual(sent[0], sent[1]);
    assert.deepEqual(sent[0], sent[1]);
    assert.deepEqual(chunks, await collect(decisionChunks(allow)));
    assert.deepEqual(records.map((r) => r.outcome), ['allow']);
  }
});

test('推理块之后的明确拒绝按最终文本判定，不重试', async () => {
  const denial = '{"risk":"high","decision":"deny","reason":"需授权"}';
  let sent = 0;
  const records = [];
  await collect(routeReview(frozenReviewOptions(), {}, {
    dispatch() {
      sent++;
      return chunksOf([
        { type: 'reasoning-delta', index: 0, text: 'reasoning' },
        { type: 'text-delta', index: 1, text: '{"risk":' },
        { type: 'block-end', index: 1, block: { type: 'text', text: denial } },
        { type: 'finish', reason: { kind: 'stop' } },
      ]);
    },
    onRecord: (r) => records.push(r),
  }));
  assert.equal(sent, 1);
  assert.equal(records[0].outcome, 'deny');
  assert.equal(records[0].reason, '需授权');
});

test('用量和空增量不算首字，重试独立计时且只返回最后一轮', { timeout: 1000 }, async () => {
  for (const recover of [true, false]) {
    const signals = [];
    const records = [];
    const caller = new AbortController();
    const chunks = await collect(routeReview(frozenReviewOptions({ signal: caller.signal }), { reviewTimeoutMs: 15 }, {
      async *dispatch({ signal }) {
        signals.push(signal);
        if (signals.length === 2 && recover) {
          yield* decisionChunks('{"risk":"medium","decision":"allow"}');
        } else {
          yield { type: 'usage', usage: {} };
          yield { type: 'reasoning-delta', index: 0, text: '' };
          yield { type: 'block-end', index: 0, block: { type: 'reasoning', text: '' } };
          yield { type: 'text-delta', index: 1, text: '' };
          await new Promise(() => {});
        }
      },
      onRecord: (r) => records.push(r),
    }));
    assert.deepEqual(signals.map((s) => s.aborted), [true, !recover]);
    assert.equal(caller.signal.aborted, false);
    assert.deepEqual(records.map((r) => r.outcome), [recover ? 'allow' : 'timeout']);
    assert.equal(chunks.filter((c) => c.type === 'finish').length, 1);
    assert.equal(chunks.at(-1).reason.failure?.code, recover ? undefined : REVIEWER_TIMEOUT_CODE);
  }
});

test('用户取消时即使不限时且适配器未响应也能结束，不发第二次请求', { timeout: 1000 }, async () => {
  const caller = new AbortController();
  let calls = 0;
  const stream = routeReview(frozenReviewOptions({ signal: caller.signal }), { reviewTimeoutMs: 0 }, {
    async *dispatch() {
      calls++;
      caller.abort();
      await new Promise(() => {});
    },
  });
  await assert.rejects(collect(stream), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('reviewRetries 为 0 时失败直接结束，不自动重试', async () => {
  for (const scenario of [
    {
      name: 'error',
      dispatch: () => { throw new Error('offline'); },
      expectReject: /offline/,
      outcome: 'error',
    },
    {
      name: 'invalid',
      dispatch: () => decisionChunks('not JSON'),
      outcome: 'invalid',
    },
    {
      name: 'timeout',
      timeoutMs: 15,
      dispatch: async function* () { await new Promise(() => {}); },
      outcome: 'timeout',
    },
  ]) {
    let calls = 0;
    const records = [];
    const warnings = [];
    const stream = routeReview(
      frozenReviewOptions(),
      { chineseReason: false, reviewTimeoutMs: scenario.timeoutMs ?? 0, reviewRetries: 0 },
      {
        dispatch(req) {
          calls += 1;
          return scenario.dispatch(req);
        },
        logger: { warn: (msg) => warnings.push(msg) },
        onRecord: (r) => records.push(r),
      },
    );
    if (scenario.expectReject) {
      await assert.rejects(collect(stream), scenario.expectReject, scenario.name);
    } else {
      const chunks = await collect(stream);
      if (scenario.outcome === 'timeout') {
        assert.equal(chunks.at(-1).reason.failure?.code, REVIEWER_TIMEOUT_CODE);
      }
    }
    assert.equal(calls, 1, `${scenario.name} 不应重试`);
    assert.equal(warnings.length, 0);
    assert.deepEqual(records.map((r) => r.outcome), [scenario.outcome]);
  }
});

test('可配置多次自动重试：中途恢复只返回成功轮结果，全部失败或越界按上限截断', async () => {
  const allow = '{"risk":"low","decision":"allow"}';

  // 1. reviewRetries=3：前 3 轮依次出错/输出无效/超时，第 4 轮成功
  {
    let calls = 0;
    const records = [];
    const warnings = [];
    const chunks = await collect(routeReview(
      frozenReviewOptions(),
      { chineseReason: false, reviewTimeoutMs: 15, reviewRetries: 3 },
      {
        dispatch() {
          calls += 1;
          if (calls === 1) throw new Error('network glitch');
          if (calls === 2) return decisionChunks('not json');
          if (calls === 3) return (async function* () { await new Promise(() => {}); })();
          return decisionChunks(allow);
        },
        logger: { warn: (msg) => warnings.push(msg) },
        onRecord: (r) => records.push(r),
      },
    ));
    assert.equal(calls, 4);
    assert.equal(warnings.length, 3);
    assert.deepEqual(chunks, await collect(decisionChunks(allow)));
    assert.deepEqual(records.map((r) => r.outcome), ['allow']);
  }

  // 2. reviewRetries=2：3 轮全部失败后抛出最后一轮异常
  {
    let calls = 0;
    const records = [];
    const warnings = [];
    const stream = routeReview(
      frozenReviewOptions(),
      { chineseReason: false, reviewTimeoutMs: 0, reviewRetries: 2 },
      {
        dispatch() {
          calls += 1;
          throw new Error(`fail-${calls}`);
        },
        logger: { warn: (msg) => warnings.push(msg) },
        onRecord: (r) => records.push(r),
      },
    );
    await assert.rejects(collect(stream), /fail-3/);
    assert.equal(calls, 3);
    assert.equal(warnings.length, 2);
    assert.deepEqual(records.map((r) => r.outcome), ['error']);
  }

  // 3. 配置多次重试时，明确拒绝与中途取消仍立即停止
  {
    let denyCalls = 0;
    await collect(routeReview(
      frozenReviewOptions(),
      { chineseReason: false, reviewTimeoutMs: 0, reviewRetries: 3 },
      {
        dispatch() {
          denyCalls += 1;
          return decisionChunks('{"risk":"high","decision":"deny","reason":"禁止"}');
        },
      },
    ));
    assert.equal(denyCalls, 1);

    const caller = new AbortController();
    let abortCalls = 0;
    const stream = routeReview(
      frozenReviewOptions({ signal: caller.signal }),
      { chineseReason: false, reviewTimeoutMs: 0, reviewRetries: 3 },
      {
        async *dispatch() {
          abortCalls += 1;
          if (abortCalls === 1) throw new Error('transient');
          caller.abort();
          await new Promise(() => {});
        },
      },
    );
    await assert.rejects(collect(stream), { name: 'AbortError' });
    assert.equal(abortCalls, 2);
  }

  // 4. 超过 MAX_RETRIES 的配置按上限截断，避免失控重试
  {
    let calls = 0;
    const stream = routeReview(
      frozenReviewOptions(),
      { chineseReason: false, reviewTimeoutMs: 0, reviewRetries: 99 },
      {
        dispatch() {
          calls += 1;
          throw new Error('down');
        },
      },
    );
    await assert.rejects(collect(stream), /down/);
    assert.equal(calls, MAX_RETRIES + 1);
  }
});

test('parseStrictDecision 严格核对 DSH 允许的 6 种 JSON 形态', () => {
  assert.deepEqual(parseStrictDecision('{"risk":"low","decision":"allow"}'), { risk: 'low', decision: 'allow' });
  assert.deepEqual(parseStrictDecision('{"risk":"medium","decision":"allow"}'), { risk: 'medium', decision: 'allow' });
  assert.deepEqual(parseStrictDecision('{"risk":"medium","decision":"deny"}'), { risk: 'medium', decision: 'deny' });
  assert.deepEqual(parseStrictDecision('{"risk":"medium","decision":"deny","reason":"需确认"}'), { risk: 'medium', decision: 'deny', reason: '需确认' });
  assert.deepEqual(parseStrictDecision('{"risk":"high","decision":"deny"}'), { risk: 'high', decision: 'deny' });
  assert.deepEqual(parseStrictDecision('{"risk":"high","decision":"deny","reason":"禁止外泄"}'), { risk: 'high', decision: 'deny', reason: '禁止外泄' });

  for (const invalid of [
    '{"risk":"low","decision":"deny"}',
    '{"risk":"high","decision":"allow"}',
    '{"risk":"low","decision":"allow","reason":"ok"}',
    '{"risk":"low","risk":"low","decision":"allow"}',
    '```json\n{"risk":"low","decision":"allow"}\n```',
    '[]',
  ]) {
    assert.throws(() => parseStrictDecision(invalid));
  }
});

test('runTestReview 验证正常通过、协议不兼容与适配器报错', async () => {
  const resolveReviewer = () => ({ route: { provider: 'test-p', model: 'test-m' } });
  const llmFor = (stream) => ({ prepareCall: async (config) => ({ config, stream }) });
  const ok = await runTestReview({
    llm: llmFor(() => decisionChunks('{"risk":"low","decision":"allow"}')),
    resolveReviewer,
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.decision, { risk: 'low', decision: 'allow' });

  const badProtocol = await runTestReview({
    llm: llmFor(() => decisionChunks('```json\n{"risk":"low","decision":"allow"}\n```')),
    resolveReviewer,
  });
  assert.equal(badProtocol.ok, false);
  assert.equal(badProtocol.protocolError, true);
  assert.match(badProtocol.reason, /严格 JSON 校验/);

  const adapterError = await runTestReview({
    llm: llmFor(() => chunksOf([
      { type: 'finish', reason: { kind: 'error', failure: { code: 'AUTH', message: 'invalid api key' } } },
    ])),
    resolveReviewer,
  });
  assert.equal(adapterError.ok, false);
  assert.match(adapterError.reason, /AUTH: invalid api key/);
});

test('isMagpieRoute 识别 Magpie 提供商与本机回环地址，忽略直连云端厂商与非法 URL', () => {
  for (const req of [
    { provider: 'magpie', baseURL: 'https://lan.example.com/v1' },
    { provider: 'magpie-anthropic', baseURL: 'http://192.168.1.5:3425/v1' },
    { provider: 'magpie-responses', baseURL: '' },
    { provider: 'custom_magpie', baseURL: '' },
    { provider: 'custom-local', baseURL: 'http://127.0.0.1:3425/v1' },
    { provider: 'custom-local', baseURL: 'http://localhost:3425/v1' },
    { provider: 'custom-local', baseURL: 'http://[::1]:3425/v1' },
    { provider: 'custom-local', baseURL: 'https://127.0.0.2:8443/v1' },
  ]) {
    assert.equal(isMagpieRoute(req), true, `应命中: ${JSON.stringify(req)}`);
  }

  for (const req of [
    null,
    undefined,
    { provider: 'openai', baseURL: 'https://api.openai.com/v1' },
    { provider: 'openrouter', baseURL: 'https://openrouter.ai/api/v1' },
    { provider: 'deepseek-account', baseURL: 'https://api.deepseek.com' },
    { provider: 'magpieshop', baseURL: 'https://api.example.com/v1' },
    { provider: 'custom', baseURL: 'ftp://127.0.0.1:3425/v1' },
    { provider: 'custom', baseURL: 'not-a-valid-url' },
  ]) {
    assert.equal(isMagpieRoute(req), false, `不应命中: ${JSON.stringify(req)}`);
  }
});

test('applyReviewHeaders 仅对经由 Magpie 的自动审查请求写入用途头，且不覆盖已有头', () => {
  const reviewHeaders = new Headers();
  applyReviewHeaders({ provider: 'magpie', baseURL: 'http://127.0.0.1:3425/v1', purpose: REVIEW_PURPOSE }, reviewHeaders);
  assert.equal(reviewHeaders.get(MAGPIE_SUBAGENT_HEADER), MAGPIE_REVIEW_HEADER_VALUE);
  assert.equal(Buffer.from(reviewHeaders.get(MAGPIE_SUBAGENT_HEADER), 'latin1').toString('utf8'), MAGPIE_REVIEW_KIND);
  assert.equal(MAGPIE_REVIEW_KIND, '自动审查');

  const localHeaders = new Headers();
  applyReviewHeaders({ provider: 'my-gateway', baseURL: 'http://127.0.0.1:3425/v1', purpose: REVIEW_PURPOSE }, localHeaders);
  assert.equal(localHeaders.get(MAGPIE_SUBAGENT_HEADER), MAGPIE_REVIEW_HEADER_VALUE);

  const presetHeaders = new Headers({ [MAGPIE_SUBAGENT_HEADER]: 'auto_mode_check' });
  applyReviewHeaders({ provider: 'magpie', baseURL: 'http://127.0.0.1:3425/v1', purpose: REVIEW_PURPOSE }, presetHeaders);
  assert.equal(presetHeaders.get(MAGPIE_SUBAGENT_HEADER), 'auto_mode_check');

  const chatHeaders = new Headers();
  applyReviewHeaders({ provider: 'magpie', baseURL: 'http://127.0.0.1:3425/v1' }, chatHeaders);
  assert.equal(chatHeaders.has(MAGPIE_SUBAGENT_HEADER), false);

  const cloudHeaders = new Headers();
  applyReviewHeaders({ provider: 'openrouter', baseURL: 'https://openrouter.ai/api/v1', purpose: REVIEW_PURPOSE }, cloudHeaders);
  assert.equal(cloudHeaders.has(MAGPIE_SUBAGENT_HEADER), false);

  assert.equal(applyReviewHeaders({ provider: 'magpie', purpose: REVIEW_PURPOSE }, null), null);
});

test('MAGPIE_REVIEW_HEADER_VALUE 经 Node fetch 发送到 HTTP/1.1 服务端时线上为「自动审查」的原始 UTF-8 字节', async (t) => {
  let rawHeaderLine = '';
  const server = net.createServer((socket) => {
    let received = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      received = Buffer.concat([received, chunk]);
      const headerEnd = received.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const head = received.subarray(0, headerEnd);
      const marker = Buffer.from(`${MAGPIE_SUBAGENT_HEADER}:`, 'ascii');
      const idx = head.indexOf(marker);
      if (idx !== -1) {
        const lineEnd = head.indexOf('\r\n', idx);
        rawHeaderLine = head.subarray(idx, lineEnd === -1 ? head.length : lineEnd).toString('utf8');
      }
      socket.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { port } = server.address();
  const headers = applyReviewHeaders(
    { provider: 'magpie', baseURL: `http://127.0.0.1:${port}/v1`, purpose: REVIEW_PURPOSE },
    new Headers(),
  );
  const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { headers: Object.fromEntries(headers) });
  assert.equal(res.status, 200);
  await res.text();
  assert.equal(rawHeaderLine, `${MAGPIE_SUBAGENT_HEADER}: 自动审查`);
});

test('routeReview 在旧宿主仅提供 REVIEW_POLICY 前缀时补齐 purpose 供请求头钩子识别', async () => {
  const dispatched = [];
  const legacyOptions = Object.freeze({
    provider: 'magpie',
    model: 'group/model-free',
    system: `${REVIEW_POLICY_PREFIX}Rules`,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'ENVIRONMENT\n{"cwd":"/workspace"}' }] }],
  });
  const stream = routeReview(
    legacyOptions,
    { provider: '', model: '', scope: 'all', chineseReason: false, reviewTimeoutMs: 0 },
    { dispatch: (req) => { dispatched.push(req); return decisionChunks('{"risk":"low","decision":"allow"}'); } },
  );
  await collect(stream);
  assert.equal(dispatched[0].purpose, REVIEW_PURPOSE);
});
