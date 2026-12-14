import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { Context, Service } from '@deepseek-ai/cordis';
import * as plugin from '../lib/index.js';
import { chooseEffort } from '../lib/effort.js';

const reasoning = (...ids) => ({ efforts: ids.map(id => ({ id })) });
const route = (model, reasoningEffort, provider = 'magpie') => ({ provider, model, reasoningEffort });

async function fixture(t, config = {}, teamConfig = {}) {
  const root = new Context();
  const entry = { options: { id: 'agent-team', name: '@deepseek-ai/dsh-agent-team', config: { maxTasks: 256, ...teamConfig } }, fiber: {} };
  let handler, lookup = async (_, model) => ({
    reasoning: model === 'free' ? reasoning('high') : reasoning('low', 'high', 'max'),
  });
  await root.plugin({ name: 'host', apply(ctx) {
    new class extends Service {
      constructor() { super(ctx, 'agents'); }
      list() { return []; }
    }();
    new class extends Service {
      constructor() { super(ctx, 'llm'); }
      resolveModelInfo(...args) { return lookup(...args); }
    }();
    new class extends Service {
      constructor() { super(ctx, 'agentTeams'); }
      isEnabled(agent) { return agent.team === true; }
      async setEnabled(agent, enabled) { agent.team = enabled; }
    }();
    new class extends Service {
      constructor() { super(ctx, 'configEditor'); }
      entries() { return [entry]; }
      async edit(row, change) { row.options.config = change(row.options.config); }
    }();
    new class extends Service {
      constructor() { super(ctx, 'webServer'); }
      register(options) { handler = options.handler; return () => { handler = undefined; }; }
    }();
    new class extends Service {
      constructor() { super(ctx, 'settings'); }
      configure() { return () => {}; }
    }();
  } });
  const fiber = root.plugin(plugin, config);
  await fiber;
  t.after(() => fiber.dispose());
  async function create({ source = 'startup', header = {}, initial = route('kimi'), events = [] } = {}) {
    const session = { header, snapshotEvents: () => events };
    let selection = initial;
    const agent = { session, changes: [], model: {
      current: () => selection,
      select(next) {
        selection = next;
        agent.changes.push(next);
        root.emit('session/event', session, { type: 'model/selection', data: next });
      },
    } };
    await root.serial('agent/created', { source, agent });
    return agent;
  }
  async function request(value, previous, peer = {}) {
    const res = { writeHead(code) { this.code = code; }, end(data) { this.data = JSON.parse(data); } };
    await handler({ method: value === undefined ? 'GET' : 'POST', headers: {
      'x-dsh-team-default': String(value), 'x-dsh-team-previous': String(previous),
    } }, res, peer);
    return res;
  }
  return { root, create, request, entry, setLookup(fn) { lookup = fn; } };
}

test('新建开启团队协作，切换模型设 Max，手动选 High 和 Default 均保留', async t => {
  const { create } = await fixture(t);
  const agent = await create();
  assert.equal(agent.team, true);
  assert.deepEqual(agent.changes, [route('kimi', 'max')]);
  agent.model.select(route('flash'));
  await tick();
  assert.equal(agent.model.current().reasoningEffort, 'max');
  for (const value of ['high', undefined]) {
    agent.model.select(route('flash', value));
    await tick();
    assert.equal(agent.model.current().reasoningEffort, value);
  }
  agent.model.select(route('flash', 'low', 'another'));
  await tick();
  assert.equal(agent.model.current().reasoningEffort, 'max');
  agent.model.select(route('free'));
  await tick();
  assert.equal(agent.model.current().reasoningEffort, 'high');
});

test('不改历史和派生会话，在恢复后主动切模型时才生效', async t => {
  const { create } = await fixture(t);
  for (const opts of [{ source: 'resume' }, { header: { isSeeded: true } }, { header: { origin: 'side' } }, { header: { origin: 'subagent' } }]) {
    const agent = await create(opts);
    assert.equal(agent.team, undefined);
    assert.deepEqual(agent.changes, []);
    agent.model.select(route('flash'));
    await tick();
    assert.equal(agent.model.current().reasoningEffort, opts.header?.origin ? undefined : 'max');
  }
});

test('可分别禁用新会话与切换偏好，配置不同目标或强制恢复', async t => {
  const first = await fixture(t, { newEffort: 'default', onSwitch: false });
  const a = await first.create();
  a.model.select(route('flash'));
  await tick();
  assert.deepEqual(a.changes, [route('flash')]);
  const second = await fixture(t, { newEffort: 'low', switchEffort: 'high', allowManual: false });
  const b = await second.create();
  await tick();
  assert.deepEqual(b.changes, [route('kimi', 'low')]);
  b.model.select(route('flash', 'low'));
  await tick();
  assert.equal(b.model.current().reasoningEffort, 'high');
  b.model.select(route('flash', 'max'));
  await tick();
  assert.equal(b.model.current().reasoningEffort, 'high');
});

test('能力回退不依赖目录顺序，未知能力和关闭回退时保留原选项', () => {
  assert.equal(chooseEffort(reasoning('high', 'xhigh', 'low'), 'max', true), 'xhigh');
  assert.equal(chooseEffort(reasoning('high'), 'max', false), undefined);
  assert.equal(chooseEffort(reasoning('off', 'custom'), 'max', true), undefined);
  assert.equal(chooseEffort(undefined, 'max', true), undefined);
});

test('慢查询不能覆盖后续手动选择、切换结果或已销毁会话', async t => {
  const { create, setLookup, root } = await fixture(t);
  const a = await create();
  const resolvers = [];
  setLookup(() => new Promise(resolve => resolvers.push(resolve)));
  a.model.select(route('flash'));
  a.model.select(route('flash', 'high'));
  a.model.select(route('kimi'));
  a.model.select(route('flash'));
  resolvers[0]({ reasoning: reasoning('max') });
  resolvers[1]({ reasoning: reasoning('max') });
  await tick();
  assert.deepEqual(a.model.current(), route('flash'));
  root.emit('agent/disposed', { agent: a });
  resolvers[2]({ reasoning: reasoning('max') });
  await tick();
  assert.equal(a.changes.length, 5);
});

test('显式的团队关闭记录优先，模型不提供推理能力时不写入等级', async t => {
  const { create, setLookup } = await fixture(t);
  setLookup(async () => ({}));
  const agent = await create({ events: [{ type: 'team/mode', data: { enabled: false } }] });
  assert.equal(agent.team, undefined);
  assert.deepEqual(agent.changes, []);
});

test('团队原生配置读写需要鉴权和匹配旧值，保留 maxTasks 和显式关闭', async t => {
  const { request, entry, create } = await fixture(t);
  assert.equal((await request()).data.enabled, null);
  assert.equal((await request(false, null, null)).code, 401);
  assert.equal((await request('bad', null)).code, 400);
  assert.equal((await request(false, null)).code, 200);
  assert.equal((await create()).team, undefined);
  assert.equal((await request(true, null)).code, 409);
  assert.equal((await request(true, false)).code, 200);
  assert.deepEqual(entry.options.config, { defaultEnabled: true, maxTasks: 256 });
  assert.equal((await request()).data.enabled, true);
});
