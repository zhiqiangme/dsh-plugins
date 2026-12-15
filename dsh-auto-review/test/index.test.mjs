import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Context, Service } from '@deepseek-ai/cordis';
import * as plugin from '../lib/index.js';

class MockSettings extends Service {
  constructor(ctx) {
    super(ctx, 'settings');
    this.configured = [];
  }

  configure(opts, fiber) {
    this.configured.push({ opts, fiber });
    return () => {};
  }

  describe() {
    return [{ ns: 'locale', value: { preference: 'zh-CN' } }];
  }
}

class MockLlm extends Service {
  constructor(ctx) {
    super(ctx, 'llm');
    this.received = [];
  }

  async resolveModelInfo(provider, model) {
    return {
      provider,
      id: model,
      name: model,
      reasoning: { efforts: [{ id: 'low', name: 'Low' }] },
    };
  }

  stream(options) {
    return this.ctx.waterfall(this, 'llm/stream', options, async function* () {
      this.received.push(options);
      if (this.respond) return yield* this.respond(options);
      const body = JSON.stringify({ risk: 'low', decision: 'allow' });
      yield { type: 'block-start', index: 0, blockType: 'text' };
      yield { type: 'text-delta', index: 0, text: body };
      yield { type: 'block-end', index: 0, block: { type: 'text', text: body } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }.bind(this));
  }
}

class MockPermissionPresets extends Service {
  constructor(ctx) {
    super(ctx, 'permissionPresets');
    this.names = ['workspace-write', 'danger-full-access', 'auto'];
    this.defaultPreset = 'workspace-write';
    this.applied = [];
  }

  current(session) {
    return session.preset ?? this.defaultPreset;
  }

  set(session, name) {
    session.preset = name;
    this.applied.push({ id: session.id, name });
  }
}

test('完整插件集成：真实 Cordis 中同时验证自动表单关闭、默认 auto、审查路由与释放', async () => {
  const root = new Context();
  let settingsSvc;
  let llmSvc;
  let permsSvc;

  await root.plugin({
    name: 'host',
    apply(ctx) {
      settingsSvc = new MockSettings(ctx);
      llmSvc = new MockLlm(ctx);
      permsSvc = new MockPermissionPresets(ctx);
    },
  });

  const fiber = root.plugin(plugin, {
    defaultAutoReview: true,
    provider: 'openrouter',
    model: 'fast-reviewer',
    reasoningEffort: 'low',
    scope: 'all',
    chineseReason: true,
    onBlock: 'ask',
    reviewTimeoutMs: 5000,
  });
  await fiber;

  assert.equal(settingsSvc.configured.length, 1);
  assert.deepEqual(settingsSvc.configured[0].opts, { auto: false });

  // 1. 新建主会话切为 auto
  const session = { id: 's-new', header: { id: 's-new' }, snapshotEvents: () => [] };
  await root.serial('agent/created', { agent: { id: 's-new', session }, source: 'startup' });
  assert.equal(session.preset, 'auto');

  // 2. 自动审查请求被改写到指定模型并附加中文原因策略
  const reviewOptions = Object.freeze({
    provider: 'deepseek-account',
    model: 'deepseek-reasoner',
    system: 'REVIEW_POLICY\nCheck tool.',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'ENVIRONMENT\n{"cwd":"/repo"}' }] }],
    purpose: 'auto-review',
  });
  const chunks = [];
  for await (const chunk of llmSvc.stream(reviewOptions)) chunks.push(chunk);
  assert.equal(chunks.at(-1).reason.kind, 'stop');
  assert.equal(llmSvc.received.length, 1);
  assert.equal(llmSvc.received[0].provider, 'openrouter');
  assert.equal(llmSvc.received[0].model, 'fast-reviewer');
  assert.equal(llmSvc.received[0].reasoningEffort, 'low');
  assert.match(llmSvc.received[0].system, /REVIEW_ADDENDUM_ZH/);

  // 3. 普通对话请求原样放行
  const chatOptions = Object.freeze({
    provider: 'deepseek-account',
    model: 'deepseek-reasoner',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
  });
  for await (const _chunk of llmSvc.stream(chatOptions)) { /* drain */ }
  assert.equal(llmSvc.received.length, 2);
  assert.equal(llmSvc.received[1].provider, 'deepseek-account');
  assert.equal(llmSvc.received[1].model, 'deepseek-reasoner');

  // 4. 卸载插件后不再改写也不再切默认模式
  await fiber.dispose();
  const afterSession = { id: 's-after', header: { id: 's-after' }, snapshotEvents: () => [] };
  await root.serial('agent/created', { agent: { id: 's-after', session: afterSession }, source: 'startup' });
  assert.equal(afterSession.preset, undefined);
});

test('Cordis 中只重发审查请求，恢复成功不提问，连续失败只提问一次，取消后不提问', async (t) => {
  const root = new Context();
  const trace = [];
  let llm;
  class Questions extends Service {
    constructor(ctx) { super(ctx, 'userQuestions'); }
    async ask() {
      trace.push('ask');
      return { answers: [] };
    }
  }
  await root.plugin({
    name: 'host',
    apply(ctx) {
      llm = new MockLlm(ctx);
      new Questions(ctx);
    },
  });
  const fiber = root.plugin(plugin, { chineseReason: false, reviewTimeoutMs: 0, onBlock: 'ask' });
  await fiber;
  t.after(() => fiber.dispose());

  for (const scenario of ['recover', 'fail', 'cancel']) {
    trace.length = 0;
    const caller = new AbortController();
    llm.respond = async function* () {
      trace.push('review');
      if (scenario === 'cancel') caller.abort();
      if (scenario === 'fail' || trace.length === 2) throw new Error('unavailable');
      yield { type: 'text-delta', index: 0, text: '{"risk":"low","decision":"allow"}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    };
    const exec = { name: 'read', agent: {}, signal: caller.signal };
    const result = await root.waterfall('tools/pre-execute', exec, async () => {
      trace.push('gate');
      // 模拟内置 auto-review 把审查流异常转为 AUTO_REVIEW_FAILED。
      try {
        const stream = llm.stream({ provider: 'p', model: 'm', purpose: 'auto-review', signal: caller.signal });
        for await (const _chunk of stream) { /* drain */ }
        return { kind: 'allow' };
      } catch (error) {
        return { kind: 'deny', info: { code: 'AUTO_REVIEW_FAILED', reason: error.message } };
      }
    });
    assert.equal(result.kind, scenario === 'recover' ? 'allow' : 'deny');
    assert.deepEqual(trace, {
      recover: ['gate', 'review', 'review'],
      fail: ['gate', 'review', 'review', 'ask'],
      cancel: ['gate', 'review'],
    }[scenario]);
  }
});

test('Cordis 默认配置下连续失败沿用 DSH 默认处理，不弹出询问卡片', async (t) => {
  const root = new Context();
  const trace = [];
  let llm;
  class Questions extends Service {
    constructor(ctx) { super(ctx, 'userQuestions'); }
    async ask() {
      trace.push('ask');
      return { answers: [] };
    }
  }
  await root.plugin({
    name: 'host',
    apply(ctx) {
      llm = new MockLlm(ctx);
      new Questions(ctx);
    },
  });
  const fiber = root.plugin(plugin, { chineseReason: false, reviewTimeoutMs: 0 });
  await fiber;
  t.after(() => fiber.dispose());

  llm.respond = async function* () {
    trace.push('review');
    throw new Error('unavailable');
  };
  const exec = { name: 'read', agent: {} };
  const result = await root.waterfall('tools/pre-execute', exec, async () => {
    trace.push('gate');
    try {
      const stream = llm.stream({ provider: 'p', model: 'm', purpose: 'auto-review' });
      for await (const _chunk of stream) { /* drain */ }
      return { kind: 'allow' };
    } catch (error) {
      return { kind: 'deny', info: { code: 'AUTO_REVIEW_FAILED', reason: error.message } };
    }
  });
  assert.equal(result.kind, 'deny');
  assert.deepEqual(trace, ['gate', 'review', 'review']);
});

test('Cordis 中按 reviewRetries 配置执行 0 次与多次自动重试，失败用尽后仅询问一次', async () => {
  for (const { reviewRetries, succeedAt, expectedKind, expectedTrace } of [
    { reviewRetries: 0, succeedAt: Infinity, expectedKind: 'deny', expectedTrace: ['gate', 'review', 'ask'] },
    { reviewRetries: 2, succeedAt: 3, expectedKind: 'allow', expectedTrace: ['gate', 'review', 'review', 'review'] },
    { reviewRetries: 2, succeedAt: Infinity, expectedKind: 'deny', expectedTrace: ['gate', 'review', 'review', 'review', 'ask'] },
  ]) {
    const root = new Context();
    const trace = [];
    let llm;
    class Questions extends Service {
      constructor(ctx) { super(ctx, 'userQuestions'); }
      async ask() {
        trace.push('ask');
        return { answers: [] };
      }
    }
    await root.plugin({
      name: 'host',
      apply(ctx) {
        llm = new MockLlm(ctx);
        new Questions(ctx);
      },
    });
    const fiber = root.plugin(plugin, { chineseReason: false, reviewTimeoutMs: 0, reviewRetries, onBlock: 'ask' });
    await fiber;
    try {
      let attempt = 0;
      llm.respond = async function* () {
        attempt += 1;
        trace.push('review');
        if (attempt < succeedAt) throw new Error('unavailable');
        yield { type: 'text-delta', index: 0, text: '{"risk":"low","decision":"allow"}' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      };
      const exec = { name: 'read', agent: {} };
      const result = await root.waterfall('tools/pre-execute', exec, async () => {
        trace.push('gate');
        try {
          const stream = llm.stream({ provider: 'p', model: 'm', purpose: 'auto-review' });
          for await (const _chunk of stream) { /* drain */ }
          return { kind: 'allow' };
        } catch (error) {
          return { kind: 'deny', info: { code: 'AUTO_REVIEW_FAILED', reason: error.message } };
        }
      });
      assert.equal(result.kind, expectedKind);
      assert.deepEqual(trace, expectedTrace);
    } finally {
      await fiber.dispose();
    }
  }
});

test('真实 Cordis：兄弟插件触发 llm-pi-ai/request-headers 时为 Magpie 自动审查请求注入用途头，卸载后停止注入', async () => {
  const root = new Context();
  let piAiCtx;

  await root.plugin({
    name: 'mock-llm-pi-ai',
    apply(ctx) {
      piAiCtx = ctx;
    },
  });

  const fiber = root.plugin(plugin, {});
  await fiber;

  const prepare = (request, initial = new Headers()) =>
    piAiCtx.waterfall('llm-pi-ai/request-headers', Object.freeze(request), initial, () => initial);

  // 1. Magpie 自动审查请求附带 x-openai-subagent（UTF-8 字节对应「自动审查」）
  const reviewHeaders = prepare({
    provider: 'magpie',
    model: 'group/model-free',
    baseURL: 'http://127.0.0.1:3425/v1',
    purpose: 'auto-review',
  });
  assert.equal(Buffer.from(reviewHeaders.get('x-openai-subagent'), 'latin1').toString('utf8'), '自动审查');

  // 2. 普通会话与非 Magpie 云端请求不注入
  const chatHeaders = prepare({
    provider: 'magpie',
    model: 'auto/deepseek-v4.1-flash',
    baseURL: 'http://127.0.0.1:3425/v1',
  });
  assert.equal(chatHeaders.has('x-openai-subagent'), false);

  const cloudHeaders = prepare({
    provider: 'openrouter',
    model: 'fast-reviewer',
    baseURL: 'https://openrouter.ai/api/v1',
    purpose: 'auto-review',
  });
  assert.equal(cloudHeaders.has('x-openai-subagent'), false);

  // 3. 已有自定义 x-openai-subagent 头时保持原值不被覆盖
  const preset = prepare(
    {
      provider: 'magpie-anthropic',
      model: 'group/model-free',
      baseURL: 'http://127.0.0.1:3425',
      purpose: 'auto-review',
    },
    new Headers({ 'x-openai-subagent': 'auto_mode_check' }),
  );
  assert.equal(preset.get('x-openai-subagent'), 'auto_mode_check');

  // 4. 卸载插件后不再注入
  await fiber.dispose();
  const afterDispose = prepare({
    provider: 'magpie',
    model: 'group/model-free',
    baseURL: 'http://127.0.0.1:3425/v1',
    purpose: 'auto-review',
  });
  assert.equal(afterDispose.has('x-openai-subagent'), false);
});
