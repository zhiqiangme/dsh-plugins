import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Context, Service } from '@deepseek-ai/cordis';
import * as plugin from '../lib/index.js';
import { installReviewPreparation } from '../lib/review-preparation.js';

const task = { id: 'auto-review' };
const primary = { provider: 'main', model: 'chat' };
const route = { provider: 'review', model: 'flash' };
const selection = { route, configure: controls => controls };
const never = () => new Promise(() => {});

function fixture(t, settings = {}) {
  const records = [];
  const service = {
    auxiliaryModel: { select: async () => selection },
    llm: { prepareCall: async config => ({ config, stream: options => service.llm.stream(options) }) },
  };
  const install = () => {
    const dispose = installReviewPreparation(service, {
      getSettings: () => ({ reviewTimeoutMs: 1000, reviewRetries: 1, ...settings }),
      onRecord: record => records.push(record), logger: { warn() {} },
    });
    t.after(dispose);
    return dispose;
  };
  const select = signal => service.auxiliaryModel.select(task, () => {}, primary, signal);
  const prepare = signal => service.llm.prepareCall(route, signal, selection.configure);
  const stream = (call, signal) => Array.fromAsync(call.stream({
    ...route, signal, purpose: 'auto-review', system: 'REVIEW_POLICY\n', messages: [],
  }));
  return { ...service, install, select, prepare, stream, records };
}

test('解析、准备和流式请求共享重试次数，不重复进入前序阶段', async t => {
  const f = fixture(t, { reviewRetries: 2 });
  const signal = new AbortController().signal;
  const calls = [];
  f.auxiliaryModel.select = async () => {
    calls.push('select');
    if (calls.length === 1) throw new Error('discovery');
    return selection;
  };
  f.llm.prepareCall = async () => {
    calls.push('prepare');
    if (calls.length === 3) throw new Error('prepare');
    return { config: route, async *stream() {
      calls.push('stream');
      yield { type: 'finish', reason: { kind: 'error' } };
    } };
  };
  f.install();
  await f.select(signal);
  const prepared = await f.prepare(signal);
  await f.stream(prepared, signal);
  assert.deepEqual(calls, ['select', 'select', 'prepare', 'prepare', 'stream']);
  assert.equal(f.records.length, 1);
});

test('首轮使用已准备的调用，流失败时才重新发起审查请求', async t => {
  const f = fixture(t);
  const signal = new AbortController().signal;
  const sent = [];
  f.llm.prepareCall = async config => Object.freeze({ config, async *stream(options) {
    sent.push(['prepared', options.model]);
    yield { type: 'finish', reason: { kind: 'error' } };
  } });
  f.llm.stream = async function* (options) {
    sent.push(['retry', options.model]);
    yield { type: 'text-delta', index: 0, text: '{"risk":"low","decision":"allow"}' };
    yield { type: 'finish', reason: { kind: 'stop' } };
  };
  f.install();
  await f.select(signal);
  const prepared = await f.prepare(signal);
  await f.stream(prepared, signal);
  assert.deepEqual(sent, [['prepared', 'flash'], ['retry', 'flash']]);
  assert.equal(f.records[0].outcome, 'allow');
  assert.throws(() => prepared.stream({}), /已经发送/);
});

test('模型解析或准备不响应取消时按时终止，不取消原始工具调用', { timeout: 2000 }, async t => {
  for (const phase of ['select', 'prepare']) {
    const f = fixture(t, { reviewTimeoutMs: 30, reviewRetries: 0 });
    const signal = new AbortController().signal;
    let inner;
    if (phase === 'select') f.auxiliaryModel.select = (...args) => { inner = args[3]; return never(); };
    else f.llm.prepareCall = (_, active) => { inner = active; return never(); };
    f.install();
    await assert.rejects(async () => {
      await f.select(signal);
      await f.prepare(signal);
    }, /REVIEWER_TIMEOUT.*30 ms/);
    assert.equal(inner.aborted, true);
    assert.equal(signal.aborted, false);
    assert.equal(f.records[0].outcome, 'timeout');
  }
});

test('准备已用尽单次时限时不再发送过期模型请求', async t => {
  const f = fixture(t, { reviewRetries: 0 });
  const signal = new AbortController().signal;
  f.install();
  await f.select(signal);
  const prepared = await f.prepare(signal);
  const time = Date.now();
  t.mock.method(Date, 'now', () => time + 2000);
  let sent = false;
  f.llm.stream = () => { sent = true; };
  await f.stream(prepared, signal);
  assert.equal(sent, false);
  assert.equal(f.records[0].outcome, 'timeout');
});

test('不限时时用户取消和插件卸载都能结束准备，不触发重试或覆盖后装的方法', async t => {
  for (const cancel of [true, false]) {
    const f = fixture(t, { reviewTimeoutMs: 0 });
    const caller = new AbortController();
    let calls = 0;
    const original = f.auxiliaryModel.select;
    f.llm.prepareCall = () => { calls++; return never(); };
    const dispose = f.install();
    await f.select(caller.signal);
    const work = f.prepare(caller.signal);
    await Promise.resolve();
    const replacement = () => {};
    f.llm.prepareCall = replacement;
    if (cancel) caller.abort();
    else dispose();
    await assert.rejects(work, { name: 'AbortError' });
    assert.equal(calls, 1);
    assert.equal(f.records[0].outcome, 'aborted');
    assert.equal(f.llm.prepareCall, replacement);
    if (!cancel) assert.equal(f.auxiliaryModel.select, original);
  }
});

test('RC1 Cordis 服务只跟踪内置审查调用，主对话、其他辅助任务和测试按钮原样调用', async t => {
  const root = new Context();
  const calls = [];
  await root.plugin({ name: 'host', apply(ctx) {
    new class extends Service {
      constructor() { super(ctx, 'auxiliaryModel'); }
      async select(task, warn, primary, signal) { calls.push(signal); return selection; }
    }();
    new class extends Service {
      constructor() { super(ctx, 'llm'); }
      async prepareCall(config, signal) { calls.push(signal); return { config }; }
    }();
  } });
  const fiber = root.plugin(plugin, {});
  await fiber;
  t.after(() => fiber.dispose());
  const signal = new AbortController().signal;
  const aux = root.get('auxiliaryModel');
  const llm = root.get('llm');
  await aux.select({ id: 'session-title' }, null, primary, signal);
  await aux.select(task, null, () => primary, signal);
  await aux.select(task, null, primary, signal);
  await llm.prepareCall(primary, signal);
  await llm.prepareCall(route, signal, selection.configure);
  assert.deepEqual(calls.map(s => s === signal), [true, true, false, true, false]);
  await fiber.dispose();
  assert.equal(Object.hasOwn(aux, 'select'), false);
  assert.equal(Object.hasOwn(llm, 'prepareCall'), false);
});
