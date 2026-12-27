import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('插件卡片两个入口共用原生配置表单，可操作团队开关和推理偏好', async () => {
  let registration, locale, cursor;
  const state = [], slots = [], mutations = [], teamWrites = [];
  const react = {
    createElement(type, props, ...children) { return { type, props, children }; },
    useSyncExternalStore(_, snapshot) { return snapshot(); },
    useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = initial;
      return [state[i], value => { state[i] = value; }];
    },
  };
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  new Function('window', source)({
    __ModuleLoader__: { load(value) { registration = value; } },
  });
  const team = { status: 'ready', writable: true, revision: 12, user: {}, value: { defaultEnabled: false } };
  const teamForm = {
    getSnapshot: () => ({ ...team }),
    mutate(ops, revision) { teamWrites.push([ops, revision]); return revision === team.revision; },
  };
  const form = {
    getSnapshot: () => ({ status: 'ready', writable: true, revision: 6,
      value: { newEffort: 'max', onSwitch: true, switchEffort: 'max', highestFallback: true, allowManual: true } }),
    mutate(...args) { mutations.push(args); return true; },
  };
  const client = registration.factory(() => react);
  client.apply({
    effect: run => run(),
    locale: { register(_, dict) { locale = dict; }, bind: () => key => locale.zh[key] },
    configForms: { get(id) { return { 'dsh-session-defaults': form, 'agent-team': teamForm }[id]; } },
    slots: { inject: (_, run) => run(), register: (spec, Card) => slots.push({ spec, Card }) },
  });
  assert.deepEqual(slots.map(s => s.spec.key), [registration.id, registration.id + '#dsh-session-defaults']);
  let pin, notice;
  const render = (slot = 0) => {
    pin = undefined;
    cursor = 0;
    const { Card, spec } = slots[slot];
    const nodes = [];
    function walk(node, ancestors = []) {
      if (!node?.type) return;
      if (node.type === 'button') pin = node;
      if (node.type === 'footer' && node.props?.role) notice = node;
      if (node.props?.role === 'switch') {
        assert.ok(!ancestors.some(a => a.type === 'label' || a.props?.onClick), '点击开关所在行不应切换状态');
        const [title, hint] = ancestors.at(-1).children[0].children;
        assert.equal(node.props['aria-label'], title);
        assert.equal(node.props['aria-description'], hint?.children[0]);
      }
      if (node.type === 'input' || node.type === 'select') nodes.push(node);
      node.children.forEach(child => walk(child, [...ancestors, node]));
    }
    walk(Card(spec.inject()));
    return nodes;
  };
  const controls = render();
  assert.equal(controls.filter(c => c.props.role === 'switch').length, 3);
  assert.deepEqual(controls.map(c => c.props.checked ?? c.props.value), [true, 'max', true, 'max', true, 'true']);
  await pin.props.onClick();
  assert.deepEqual(teamWrites[0], [[{ op: 'set', path: ['defaultEnabled'], value: true }], 12]);
  team.user = { defaultEnabled: false };
  team.revision++;
  assert.equal(render(1)[0].props.checked, false);
  assert.equal(pin, undefined);
  await controls[0].props.onChange({ target: { checked: true } });
  assert.equal(render()[0].props.checked, false);
  assert.equal(notice.props.role, 'alert');
  team.user = { defaultEnabled: true };
  team.revision++;
  const latest = render();
  assert.equal(latest[0].props.checked, true);
  await latest[0].props.onChange({ target: { checked: false } });
  assert.deepEqual(teamWrites.at(-1), [[{ op: 'set', path: ['defaultEnabled'], value: false }], 14]);
  team.writable = false;
  assert.equal(render()[0].props.disabled, true);
  team.status = 'unavailable';
  assert.equal(render()[0].props.value, 'max');
  await controls[3].props.onChange({ target: { value: 'high' } });
  assert.deepEqual(mutations, [[[ { op: 'set', path: ['switchEffort'], value: 'high' } ], 6]]);
  await controls[2].props.onChange({ target: { checked: false } });
  await controls[4].props.onChange({ target: { checked: false } });
  assert.deepEqual(mutations.slice(1), ['onSwitch', 'allowManual'].map(key => [
    [{ op: 'set', path: [key], value: false }], 6,
  ]));
});
