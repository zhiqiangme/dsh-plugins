import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as tick } from 'node:timers/promises';

test('插件卡片两个入口共用原生配置表单，可操作团队开关和推理偏好', async () => {
  let registration, locale, cursor;
  const state = [], slots = [], mutations = [], requests = [];
  const react = {
    createElement(type, props, ...children) { return { type, props, children }; },
    useSyncExternalStore(_, snapshot) { return snapshot(); },
    useState(initial) {
      const i = cursor++;
      if (!(i in state)) state[i] = initial;
      return [state[i], value => { state[i] = value; }];
    },
    useEffect(run) { if (requests.length === 0) run(); },
  };
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  new Function('window', 'fetch', source)({
    __ModuleLoader__: { load(value) { registration = value; } },
  }, async (url, options) => {
    requests.push({ url, options });
    return { ok: true, json: async () => ({ enabled: options.method === 'POST' ? false : null }) };
  });
  const form = {
    getSnapshot: () => ({ status: 'ready', writable: true, revision: 6,
      value: { newEffort: 'max', onSwitch: true, switchEffort: 'max', highestFallback: true, allowManual: true } }),
    mutate(...args) { mutations.push(args); return true; },
  };
  const client = registration.factory(() => react);
  client.apply({
    effect: run => run(),
    locale: { register(_, dict) { locale = dict; }, bind: () => key => locale.zh[key] },
    configForms: { get(id) { assert.equal(id, 'dsh-session-defaults'); return form; } },
    slots: { inject: (_, run) => run(), register: (spec, Card) => slots.push({ spec, Card }) },
  });
  assert.deepEqual(slots.map(s => s.spec.key), [registration.id, registration.id + '#dsh-session-defaults']);
  const render = () => {
    cursor = 0;
    const { Card, spec } = slots[0];
    const nodes = [];
    function walk(node) {
      if (!node?.type) return;
      if (node.type === 'label') nodes.push(node.children[1]);
      node.children.forEach(walk);
    }
    walk(Card(spec.inject()));
    return nodes;
  };
  render();
  await tick();
  const controls = render();
  assert.deepEqual(controls.map(c => c.props.checked ?? c.props.value), [true, 'max', true, 'max', true, 'true']);
  await controls[0].props.onChange({ target: { checked: false } });
  assert.equal(requests[1].options.headers['X-DSH-Team-Default'], 'false');
  assert.equal(requests[1].options.headers['X-DSH-Team-Previous'], 'null');
  await controls[3].props.onChange({ target: { value: 'high' } });
  assert.deepEqual(mutations, [[[ { op: 'set', path: ['switchEffort'], value: 'high' } ], 6]]);
});
