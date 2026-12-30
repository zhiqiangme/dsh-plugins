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
  let lookup = async (_, model) => ({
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
  return { root, create, entry, setLookup(fn) { lookup = fn; } };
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

test('新子代理共用新建和切换偏好，不开启团队，允许手动调档', async t => {
  const { create } = await fixture(t, { newEffort: 'low', switchEffort: 'max' });
  for (const isSeeded of [false, true]) {
    const child = await create({ header: { origin: 'subagent', isSeeded } });
    assert.equal(child.team, undefined);
    assert.deepEqual(child.changes, [route('kimi', 'low')]);
    child.model.select(route('flash'));
    await tick();
    assert.deepEqual(child.model.current(), route('flash', 'max'));
    child.model.select(route('flash'));
    await tick();
    assert.deepEqual(child.model.current(), route('flash'));
    child.model.select(route('free'));
    await tick();
    assert.deepEqual(child.model.current(), route('free', 'high'));
  }
});

test('恢复主会话和子代理、Fork 主会话时不初始化，侧边和回退会话始终跳过', async t => {
  const { create } = await fixture(t);
  for (const opts of [{ source: 'resume' }, { source: 'resume', header: { origin: 'subagent' } },
    { header: { isSeeded: true } }, { header: { origin: 'side' } }, { header: { origin: 'rewind' } }]) {
    const agent = await create(opts);
    assert.equal(agent.team, undefined);
    assert.deepEqual(agent.changes, []);
    agent.model.select(route('flash'));
    await tick();
    const excluded = ['side', 'rewind'].includes(opts.header?.origin);
    assert.equal(agent.model.current().reasoningEffort, excluded ? undefined : 'max');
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

test('原生团队开关实时变化时尊重显式值，未配置时才补开团队', async t => {
  const { entry, create } = await fixture(t);
  const first = await create();
  assert.equal(first.team, true);
  assert.deepEqual(entry.options.config, { maxTasks: 256 });
  for (const defaultEnabled of [false, true]) {
    entry.options.config.defaultEnabled = defaultEnabled;
    // 已设置时由内置团队服务负责，插件不重复调用 setEnabled。
    assert.equal((await create()).team, undefined);
    assert.equal(first.team, true);
  }
  delete entry.options.config.defaultEnabled;
  assert.equal((await create()).team, true);
});
