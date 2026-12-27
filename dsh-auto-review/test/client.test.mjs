import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readSettings } from '../lib/config.js';

function loadClientBundle() {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let registration;
  const windowObj = {
    __ModuleLoader__: {
      load(value) {
        registration = value;
      },
    },
    navigator: {},
    addEventListener() {},
    removeEventListener() {},
  };
  const documentObj = {
    querySelector: () => null,
    createElement: () => ({ dataset: {} }),
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  };
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'console', 'fetch', source)(
    windowObj,
    documentObj,
    console,
    async () => new Response(JSON.stringify({ ok: true })),
  );
  return { registration, exports: registration.factory(() => ({})) };
}

test('面板与后端默认策略一致，保留旧配置的自定义时长和不限时设置', () => {
  const { exports } = loadClientBundle();
  const expectedPolicyDefaults = {
    scope: 'all',
    reviewTimeoutMs: 60_000,
    reviewRetries: 1,
    onBlock: 'deny',
    chineseReason: true,
  };
  for (const [key, value] of Object.entries(expectedPolicyDefaults)) {
    assert.equal(readSettings({})[key], value);
    assert.equal(exports.normalizeDraft({})[key], value);
    assert.equal(exports.defaultDraft({})[key], value);
  }
  for (const [config, expected] of [
    [{ onBlock: 'ask' }, 'ask'],
    [{ onBlock: 'deny' }, 'deny'],
    [{ onBlock: 'invalid' }, 'deny'],
  ]) {
    assert.equal(readSettings(config).onBlock, expected);
    assert.equal(exports.normalizeDraft(config).onBlock, expected);
  }
  for (const [config, expected] of [
    [{}, 60_000],
    [{ reviewTimeoutMs: -1 }, 60_000],
    [{ reviewTimeoutMs: 0 }, 0],
    [{ reviewTimeoutMs: 10_000 }, 10_000],
    [{ reviewTimeoutMs: 99_999_999 }, 99_999_999],
  ]) {
    assert.equal(readSettings(config).reviewTimeoutMs, expected);
    assert.equal(exports.normalizeDraft(config).reviewTimeoutMs, expected);
  }
  for (const [config, expected] of [
    [{}, 1],
    [{ reviewRetries: 0 }, 0],
    [{ reviewRetries: 3 }, 3],
    [{ reviewRetries: 2.9 }, 2],
    [{ reviewRetries: 10 }, 10],
    [{ reviewRetries: 15 }, 10],
    [{ reviewRetries: -1 }, 1],
    [{ reviewRetries: '' }, 1],
    [{ reviewRetries: '4' }, 4],
    [{ reviewRetries: 'invalid' }, 1],
    [{ reviewRetries: false }, 1],
  ]) {
    assert.equal(readSettings(config).reviewRetries, expected);
    assert.equal(exports.normalizeDraft(config).reviewRetries, expected);
  }
});

test('客户端 bundle ID、插槽注册、字典类型与纯函数契约', () => {
  const { registration, exports } = loadClientBundle();
  assert.equal(registration.id, '@zhiqiangme/dsh-auto-review');
  assert.equal(exports.name, 'dsh-auto-review-client');
  assert.deepEqual(exports.inject, ['slots', 'locale', 'configForms']);

  const forms = [];
  const registeredSlots = [];
  const registeredLocales = [];
  const fakeCtx = {
    effect(fn) {
      const cleanup = fn();
      return () => cleanup?.();
    },
    inject() {},
    locale: {
      register(ns, dicts) {
        registeredLocales.push({ ns, dicts });
        return () => {};
      },
      bind: () => (key) => key,
    },
    configForms: {
      get(id) {
        forms.push(id);
        return { subscribe: () => () => {}, getSnapshot: () => ({}) };
      },
    },
    slots: {
      inject(_name, cb) { cb(); },
      register(meta) { registeredSlots.push(meta); return () => {}; },
    },
  };
  exports.apply(fakeCtx);
  assert.deepEqual(forms, ['dsh-auto-review', 'auxiliary-model-auto-review', 'auxiliary-model']);

  assert.deepEqual(
    registeredSlots.map((item) => [item.name, item.key]),
    [
      ['plugins.bundle.config', '@zhiqiangme/dsh-auto-review'],
      ['plugins.row.config', '@zhiqiangme/dsh-auto-review#dsh-auto-review'],
    ],
  );
  // 校验字典所有值必须是字符串（DSH locale.bind 不支持函数值），且中英文 key 一致
  assert.equal(registeredLocales.length, 1);
  for (const [lang, dict] of Object.entries(registeredLocales[0].dicts)) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, 'string', `${lang}.${key} 必须是字符串`);
    }
  }
  assert.deepEqual(
    Object.keys(registeredLocales[0].dicts.zh).sort(),
    Object.keys(registeredLocales[0].dicts.en).sort(),
  );

  const legacy = { provider: 'old', model: 'old', reasoningEffort: 'low' };
  for (const key of Object.keys(legacy)) {
    assert.equal(key in exports.normalizeDraft(legacy), false);
    assert.equal(key in readSettings(legacy), false);
    assert.equal(exports.buildSaveOps(legacy).some((op) => op.path[0] === key), false);
  }
  assert.equal('createPluginUpdater' in exports, false);
  assert.equal('connectPluginManager' in exports, false);
  assert.equal('pinnedInstallSpec' in exports, false);
});

test('RC1 原生审批卡片只匹配增强插件的问题，保留倒计时、拒绝和单次放行', async () => {
  const { registration } = loadClientBundle();
  let expanded = false;
  const client = registration.factory(() => ({
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: () => [expanded, change => { expanded = change(expanded); }],
  }));
  const answers = [];
  const item = {
    id: 'dsh-auto-review-choice', header: 'Auto review · 审查拒绝',
    question: '执行工具吗？\n原因：删除文件', detail: '命令\n<test>',
    intent: { kind: 'approval', approve: '放行一次', reject: '拒绝' },
  };
  const pending = {
    kind: 'question', key: 'k', questions: [item],
    snapshot: () => ({ channel: 'active', closed: false }),
    answer: async value => answers.push(value),
  };
  let spec, component;
  const slots = {
    inject(name, fn) { fn(); },
    register(meta, view) {
      if (meta.name === 'conversation.composer') { spec = meta; component = view; }
    },
  };
  client.apply({
    slots, effect: fn => fn(), configForms: { get() {} },
    locale: { register() {}, bind: () => key => key },
    inject([service], fn) {
      assert.equal(service, 'uiSession');
      fn({ slots, uiSession: { pendingInteractions: { getSnapshot: () => new Map([['s', pending]]) } } });
    },
  });
  assert.equal(spec.select({ pendingInteraction: { ...pending, questions: [{ ...item, id: 'other' }] } }), null);
  assert.equal(spec.select({ pendingInteraction: { ...pending, questions: [{ ...item, intent: undefined }] } }), null);
  const hook = spec.inject('s').keyedHooks.questionCard;
  assert.equal(hook('k'), pending);
  assert.equal(hook('other'), undefined);
  const render = () => component({
    matched: spec.select({ pendingInteraction: pending }), t: key => key,
    useQuestionCard: (key, selector) => selector({ autoReject: { remainingMs: 123, hold() {} } }),
    renderFactorySlot(name, props) { assert.equal(name, 'conversation.approval.card'); return props; },
  });
  const card = render();
  assert.equal(card.allowLabel, '放行一次');
  assert.equal(card.remember, undefined);
  assert.equal(card.rejectCountdown.remainingMs, 123);
  assert.equal(card.description.children[0], '原因：删除文件');
  card.description.children[1].props.onClick();
  assert.equal(render().description.children[2].children[0], item.detail);
  await card.onReject();
  await card.onAllow();
  assert.deepEqual(answers.map(v => v.answers[0]), [
    { id: item.id, selected: ['拒绝'] }, { id: item.id, selected: ['放行一次'] },
  ]);
  pending.snapshot = () => ({ channel: 'none', closed: false });
  assert.equal(card.canAnswer(), false);
});

test('只读模型状态区分跟随主模型、共享辅助模型、固定模型及未就绪的设置', () => {
  const { reviewerLabel } = loadClientBundle().exports;
  const ready = (value) => ({ status: 'ready', value });
  const t = (key) => key;
  const fixed = { provider: 'p', model: 'fast' };
  const shared = ready({ model: fixed, reasoningEffort: 'low' });
  assert.equal(reviewerLabel(ready({}), shared, t), 'followMain');
  assert.equal(reviewerLabel(ready({ model: 'primary' }), shared, t), 'followMain');
  assert.equal(reviewerLabel(ready({ model: fixed }), shared, t), 'p / fast');
  assert.equal(reviewerLabel(ready({ model: 'auxiliary' }), shared, t), 'followAuxiliary · p / fast · effortLabel low');
  assert.equal(reviewerLabel(ready({ model: 'auxiliary', reasoningEffort: 'off' }), shared, t),
    'followAuxiliary · p / fast · effortLabel off');
  assert.equal(reviewerLabel(ready({ model: 'auxiliary' }), ready({}), t), 'followAuxiliary · automatic');
  assert.equal(reviewerLabel({ status: 'unavailable' }, shared, t), 'modelUnavailable');
});

test('常规设置只读展示和测试内置审查模型，保存与恢复默认值只写入插件策略', async () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let registration;
  const windowObj = {
    __ModuleLoader__: { load(value) { registration = value; } },
    navigator: {},
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
  };
  const documentObj = {
    body: { tagName: 'BODY' },
    querySelector: () => null,
    createElement: () => ({ dataset: {} }),
    head: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  };
  const testRequests = [];
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'console', 'fetch', source)(
    windowObj,
    documentObj,
    console,
    async (path, init) => {
      if (path.endsWith('/test')) testRequests.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true }));
    },
  );

  // 最小 React 桩：按组件实例维护独立 state 槽位，支持递归渲染子组件与触发点击事件。
  const instances = new Map();
  let currentId = null;
  let hookCursor = 0;
  function getSlot(init) {
    const slots = instances.get(currentId);
    const index = hookCursor++;
    if (!(index in slots)) slots[index] = typeof init === 'function' ? init() : init;
    return [slots, index];
  }
  const fakeReact = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat() };
    },
    useId() { return currentId; },
    useState(init) {
      const [slots, index] = getSlot(init);
      const setState = (next) => {
        slots[index] = typeof next === 'function' ? next(slots[index]) : next;
      };
      return [slots[index], setState];
    },
    useCallback(fn) { return fn; },
    useEffect() {},
    useSyncExternalStore(_sub, snap) { return snap(); },
  };
  const exports = registration.factory((id) => {
    if (id === 'react') return fakeReact;
    throw new Error(`unexpected require: ${id}`);
  });

  function renderTree(node, path = 'root') {
    if (node == null || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      if (!instances.has(path)) instances.set(path, []);
      const prevId = currentId;
      const prevCursor = hookCursor;
      currentId = path;
      hookCursor = 0;
      const out = node.type(node.props);
      currentId = prevId;
      hookCursor = prevCursor;
      return renderTree(out, `${path}>${node.type.name || 'fn'}`);
    }
    return {
      ...node,
      children: (node.children ?? []).map((child, idx) => renderTree(child, `${path}.${idx}`)),
    };
  }

  function findAll(node, pred, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    if (pred(node)) acc.push(node);
    for (const child of node.children ?? []) findAll(child, pred, acc);
    return acc;
  }

  const formState = {
    status: 'ready',
    writable: true,
    revision: 1,
    value: {
      defaultAutoReview: true,
      provider: 'old',
      model: 'legacy-reviewer',
      reasoningEffort: 'off',
      scope: 'sensitive',
      reviewInternet: true,
      reviewMcp: false,
      chineseReason: true,
      onBlock: 'ask',
      reviewTimeoutMs: 60000,
    },
    base: {},
  };
  const writes = [];
  const modelState = {
    status: 'ready', writable: true, revision: 7,
    value: { model: { provider: 'magpie', model: 'group/model-free' }, reasoningEffort: 'low' },
  };
  const sharedState = {
    status: 'ready', value: { model: { provider: 'magpie', model: 'kimi-k3.1-pro' }, reasoningEffort: 'off' },
  };
  const api = {
    form: {
      getSnapshot: () => formState,
      async mutate(ops) { writes.push({ kind: 'policy', ops }); return true; },
    },
    modelForm: { getSnapshot: () => modelState },
    sharedForm: { getSnapshot: () => sharedState },
  };
  const t = (key) => key;

  // 首次渲染：effect 未跑，手动初始化 AutoReviewCard 的 draft 槽位或通过两次渲染校验
  // 先渲染一次以分配 slots，再写入初始 draft 模拟 useEffect 同步后的真实态
  renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  const cardSlots = instances.get('root');
  cardSlots[1] = exports.normalizeDraft(formState.value);

  const closedTree = renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  // 以常规设置为首页，优先展示新会话权限。
  assert.equal(closedTree.children[0].props.className, 'dsm-ar-nav');
  assert.deepEqual(
    findAll(closedTree, (n) => n.props?.role === 'tab').map((n) => n.children.join('')),
    ['tabGeneral', 'tabPolicy'],
  );
  const [panel] = findAll(closedTree, (n) => n.props?.role === 'tabpanel' && !n.props.hidden);
  const [defaults, modelSection, recent] = panel.children;
  assert.equal(findAll(defaults, (n) => n.props?.role === 'switch').length, 1);
  assert.match(recent.props.className, /dsm-ar-recent/);
  assert.equal(findAll(modelSection, (n) => ['input', 'select'].includes(n.type) || n.props?.role === 'combobox').length, 0);
  assert.deepEqual(findAll(modelSection, (n) => n.type === 'button').map((n) => n.children[0]), ['testBtn']);
  assert.deepEqual(findAll(closedTree, (n) => n.props?.role === 'radiogroup').map((n) => n.props.id),
    ['dsm-ar-scope', 'dsm-ar-on-block']);
  const render = () => renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  const byId = (id) => findAll(render(), (n) => n.props?.id === id)[0];
  const byText = (text) => findAll(render(), (n) => n.children?.includes(text))[0];
  assert.ok(byText('magpie / group/model-free · effortLabel low'));
  modelState.value = { model: 'auxiliary' };
  assert.ok(byText('followAuxiliary · magpie / kimi-k3.1-pro · effortLabel off'));
  assert.equal(byText('save').props.disabled, true);
  await byText('testBtn').props.onClick();
  assert.deepEqual(testRequests, [{ chineseReason: true, timeoutMs: 60000 }]);
  assert.equal(writes.length, 0);
  assert.ok(byText('testOk'));
  sharedState.value = { model: 'automatic' };
  assert.equal(byText('testOk'), undefined);
  assert.ok(byText('followAuxiliary · automatic'));
  sharedState.value = { model: { provider: 'magpie', model: 'kimi-k3.1-pro' }, reasoningEffort: 'off' };
  byText('resetDefaults').props.onClick();
  await byText('save').props.onClick();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].ops.some((op) => ['provider', 'model', 'reasoningEffort'].includes(op.path[0])), false);
  assert.ok(byText('followAuxiliary · magpie / kimi-k3.1-pro · effortLabel off'));
  byText('reload').props.onClick();
  modelState.status = 'unavailable';
  assert.ok(byText('modelUnavailable'));
  assert.equal(byText('testBtn').props.disabled, true);
  byId('dsm-ar-default-auto').props.onChange({ target: { checked: false } });
  await byText('save').props.onClick();
  assert.equal(writes.length, 2);
  assert.equal(writes[1].kind, 'policy');
  assert.equal(writes[1].ops.find((op) => op.path[0] === 'defaultAutoReview').value, false);
  byText('tabPolicy').props.onClick();
  const scope = (value) => findAll(byId('dsm-ar-scope'), (n) => n.props?.value === value)[0].props.onChange();
  scope('all');
  assert.equal(byId('dsm-ar-internet'), undefined);
  assert.equal(byId('dsm-ar-mcp'), undefined);
  scope('sensitive');
  assert.equal(byId('dsm-ar-internet').props.checked, true);
  assert.equal(byId('dsm-ar-mcp').props.checked, false);
  assert.equal(byId('dsm-ar-timeout').props.value, '60');
  assert.equal(byId('dsm-ar-retries').props.value, '1');
  assert.equal(byText('retriesReset'), undefined);
  const typeSeconds = (value) => byId('dsm-ar-timeout').props.onChange({ target: { value } });
  for (const invalid of ['', '-1', '0.0001', '2147483.648']) {
    typeSeconds(invalid);
    assert.equal(byText('save').props.disabled, true);
    assert.equal(byId('dsm-ar-timeout').props['aria-invalid'], true);
  }
  for (const [seconds, ms] of [['0', 0], ['1.001', 1001], ['99999.999', 99_999_999]]) {
    typeSeconds(seconds);
    assert.equal(byText('save').props.disabled, false);
    const ops = exports.buildSaveOps(cardSlots[1]);
    assert.equal(ops.find((op) => op.path[0] === 'reviewTimeoutMs').value, ms);
    assert.ok(!ops.some((op) => op.path[0] === 'timeoutInput'));
  }
  byText('timeoutReset').props.onClick();
  assert.equal(byId('dsm-ar-timeout').props.value, '60');

  const typeRetries = (value) => byId('dsm-ar-retries').props.onChange({ target: { value } });
  for (const invalid of ['', '-1', '1.5', '11', 'abc']) {
    typeRetries(invalid);
    assert.equal(byText('save').props.disabled, true);
    assert.equal(byId('dsm-ar-retries').props['aria-invalid'], true);
    assert.ok(byText('retriesInvalid'));
  }
  for (const [input, count] of [['0', 0], ['3', 3], ['10', 10]]) {
    typeRetries(input);
    assert.equal(byText('save').props.disabled, false);
    assert.equal(byId('dsm-ar-retries').props['aria-invalid'], false);
    const ops = exports.buildSaveOps(cardSlots[1]);
    assert.equal(ops.find((op) => op.path[0] === 'reviewRetries').value, count);
    assert.ok(!ops.some((op) => op.path[0] === 'retriesInput'));
  }
  byText('retriesReset').props.onClick();
  assert.equal(byId('dsm-ar-retries').props.value, '1');
  assert.equal(byText('retriesReset'), undefined);
  assert.equal(cardSlots[1].scope, 'sensitive');
  assert.equal(cardSlots[1].reviewMcp, false);
});

test('包清单、补丁声明、图标与本地化资源完整且符合 DSH 商城预检规则', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.name, '@zhiqiangme/dsh-auto-review');
  assert.equal(manifest.repository.directory, 'dsh-auto-review');
  assert.equal(existsSync(new URL(`../${manifest.icon}`, import.meta.url)), true);
  for (const file of ['locale/zh.json', 'locale/en.json', 'locale/detail.zh.md', 'locale/detail.en.md', 'LICENSE', 'README.md']) {
    assert.equal(existsSync(new URL(`../${file}`, import.meta.url)), true, `缺少文件 ${file}`);
  }
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8');
  assert.match(patch, /^\s*-\s*id:\s*dsh-auto-review\s*$/m, 'id 行不能有行尾注释');
  assert.match(patch, /name:\s*'@zhiqiangme\/dsh-auto-review'/);
});
