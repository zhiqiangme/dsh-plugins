import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Context, Service } from '@deepseek-ai/cordis';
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
  assert.deepEqual(exports.inject, ['slots', 'locale', 'remote', 'configForms']);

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
    remote: { $on: () => () => {} },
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

  // routeKey 往返，支持包含 /、@、: 等特殊字符的 provider/model ID
  const key = exports.routeKeyOf('openrouter/proxy', 'anthropic/claude-haiku@latest');
  assert.deepEqual(exports.parseRouteKey(key), {
    provider: 'openrouter/proxy',
    model: 'anthropic/claude-haiku@latest',
  });
  assert.deepEqual(exports.parseRouteKey(''), { provider: '', model: '' });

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

test('辅助模型配置遵循系统行格式，自动选择失败时不回退到其他提供商', () => {
  const { reviewPreference, buildModelOps, previewAuxiliary } = loadClientBundle().exports;
  const primary = { provider: 'main', model: 'main' };
  const fixed = { provider: 'proxy', model: 'fast' };
  assert.deepEqual(reviewPreference({}), { model: 'primary', reasoningEffort: '' });
  for (const model of ['auxiliary', 'primary', fixed]) {
    assert.deepEqual(buildModelOps(reviewPreference({ model })), [
      { op: 'set', path: ['model'], value: model },
      { op: 'unset', path: ['reasoningEffort'] },
    ]);
    assert.deepEqual(buildModelOps(reviewPreference({ model, reasoningEffort: 'off' }))[1],
      { op: 'set', path: ['reasoningEffort'], value: 'off' });
  }
  assert.deepEqual(previewAuxiliary({ model: fixed }, {}, primary), fixed);
  assert.deepEqual(previewAuxiliary({}, { auxiliaryAutomatic: fixed }, primary), fixed);
  assert.deepEqual(previewAuxiliary({ model: 'automatic' }, { auxiliaryAutomatic: 'primary' }, primary), primary);
  assert.equal(previewAuxiliary({}, { auxiliaryAutomatic: null }, primary), null);
});

test('自定义模型选择器搜索、分组归一化与无原生 <select> 约束', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  assert.equal(/h\(\s*['"]select['"]/.test(source), false, '不应继续使用系统原生 <select> 元素');

  const { exports } = loadClientBundle();
  const groups = exports.normalizeModelGroups([
    {
      id: 'deepseek-account',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-v4.1-flash', name: 'DeepSeek-V4.1-Flash' },
        { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      ],
    },
    {
      id: 'magpie',
      name: 'Magpie',
      models: [
        { id: 'group/model-free', name: 'Model Free' },
        { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
      ],
    },
    { id: '', name: 'Broken', models: [{ id: 'x', name: 'X' }] },
  ], 'DeepSeek 账号');

  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, 'DeepSeek 账号');

  // 多词组合（提供商 + 模型名）
  const byProviderAndName = exports.filterModelGroups(groups, 'magpie free');
  assert.equal(byProviderAndName.length, 1);
  assert.deepEqual(byProviderAndName[0].models.map((item) => item.id), ['group/model-free']);

  // 按原始模型 ID 搜索
  const byRawId = exports.filterModelGroups(groups, 'group/model');
  assert.equal(byRawId.length, 1);
  assert.equal(byRawId[0].models[0].id, 'group/model-free');

  // 有序子序列匹配（近似 DSH 原生搜索手感）
  const bySubsequence = exports.filterModelGroups(groups, 'dsv41f');
  assert.equal(bySubsequence.length, 1);
  assert.equal(bySubsequence[0].models[0].id, 'deepseek-v4.1-flash');

  // 空搜索时包含跟随主模型项、全部模型以及不在当前列表的已保存项
  const allItems = exports.buildPickerItems({
    groups,
    query: '',
    followKeywords: ['跟随当前会话主模型', '默认', 'follow', 'default'],
    unlisted: { provider: 'custom', model: 'legacy-model' },
  });
  assert.equal(allItems.showFollow, true);
  assert.equal(allItems.showUnlisted, true);
  assert.equal(allItems.items[0].kind, 'follow');
  assert.equal(allItems.items[0].value, '');
  assert.equal(allItems.items[allItems.items.length - 1].kind, 'unlisted');
  assert.equal(allItems.items[1].value, 'auxiliary');
  assert.equal(allItems.items.length, 7);

  // 搜索特定模型时隐藏不匹配的跟随主模型项与未列出项
  const searched = exports.buildPickerItems({
    groups,
    query: 'kimi',
    followKeywords: ['跟随当前会话主模型', '默认', 'follow', 'default'],
    unlisted: { provider: 'custom', model: 'legacy-model' },
  });
  assert.equal(searched.showFollow, false);
  assert.equal(searched.showUnlisted, false);
  assert.equal(searched.items.length, 1);
  assert.equal(searched.items[0].model.id, 'kimi-k3.1-pro');
});

test('卡片、ModelPicker 与 SegmentedChoice 渲染与交互烟雾测试', async () => {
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
    useRef(init) {
      const [slots, index] = getSlot(() => ({ current: init }));
      return slots[index];
    },
    useCallback(fn) { return fn; },
    useMemo(fn) { return fn(); },
    useEffect() {},
    useLayoutEffect() {},
    useSyncExternalStore(_sub, snap) { return snap(); },
  };
  const fakeReactDOM = {
    createPortal(node) { return { type: '__portal__', props: {}, children: [node] }; },
  };
  const exports = registration.factory((id) => {
    if (id === 'react') return fakeReact;
    if (id === 'react-dom') return fakeReactDOM;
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
  const catalogState = {
    status: 'ready',
    defaultModel: { provider: 'magpie', model: 'auto/deepseek-v4.1-flash' },
    failures: [],
    groups: [
      {
        id: 'deepseek-account',
        name: 'DeepSeek',
        models: [
          { id: 'deepseek-v4.1-flash', name: 'DeepSeek-V4.1-Flash' },
          { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
        ],
      },
      {
        id: 'magpie',
        name: 'Magpie',
        models: [
          {
            id: 'group/model-free',
            name: 'Model Free',
            reasoning: { efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }] },
          },
          { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
          { id: 'glm-5.4', name: 'GLM 5.4' },
        ],
      },
    ],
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
    modelForm: {
      getSnapshot: () => modelState,
      async mutate(ops, revision) {
        writes.push({ kind: 'model', ops, revision });
        if (modelState.revision !== revision) return false;
        modelState.revision++;
        modelState.value = { model: ops[0].value, reasoningEffort: ops[1].value };
        return true;
      },
    },
    sharedForm: { getSnapshot: () => sharedState },
    catalog: { subscribe: () => () => {}, getSnapshot: () => catalogState, load: async () => catalogState },
  };
  const t = (key) => key;

  // 首次渲染：effect 未跑，手动初始化 AutoReviewCard 的 draft 槽位或通过两次渲染校验
  // 先渲染一次以分配 slots，再写入初始 draft 模拟 useEffect 同步后的真实态
  renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  const cardSlots = instances.get('root');
  cardSlots[1] = exports.normalizeDraft(formState.value);

  const closedTree = renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  // 宿主已显示插件名称、版本与介绍，卡片从页签和模型操作开始。
  assert.equal(closedTree.children[0].props.className, 'dsm-ar-nav');
  assert.deepEqual(
    findAll(closedTree, (n) => n.props?.role === 'tab').map((n) => n.children.join('')),
    ['tabModel', 'tabPolicy'],
  );
  const [modelPanel] = findAll(closedTree, (n) => n.props?.role === 'tabpanel' && !n.props.hidden);
  const [modelSection, defaults, recent] = modelPanel.children;
  const [controls] = findAll(modelSection, (n) => n.props?.className === 'dsm-ar-select-row');
  assert.equal(controls.children[0].props.className, 'dsm-ar-picker');
  assert.deepEqual(controls.children.slice(1).map((button) => button.children.at(-1)), ['refreshModels', 'testBtn']);
  assert.equal(findAll(defaults, (n) => n.props?.role === 'switch').length, 1);
  assert.match(recent.props.className, /dsm-ar-recent/);
  assert.equal(findAll(closedTree, (n) => n.children?.includes('reload')).length, 0);
  // 确认整棵树中不存在任何原生 <select>
  assert.equal(findAll(closedTree, (n) => n.type === 'select').length, 0);
  // 思考强度、审查范围、拒绝处理均保留单选组语义。
  const radioGroups = findAll(closedTree, (n) => n.props?.role === 'radiogroup');
  assert.deepEqual(radioGroups.map((n) => n.props.id), ['dsm-ar-effort', 'dsm-ar-scope', 'dsm-ar-on-block']);

  // 点击模型选择器触发按钮，验证自定义弹层与搜索框（>4 个模型）正常展开并能选中模型
  const trigger = findAll(closedTree, (n) => n.props?.id === 'dsm-ar-model')[0];
  assert.ok(trigger, '应渲染自定义 ModelPicker 触发按钮');
  assert.equal(trigger.props.title, 'magpie / group/model-free');
  assert.equal(trigger.props['aria-expanded'], false);
  trigger.props.onClick();

  const openTree = renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  const listbox = findAll(openTree, (n) => n.props?.role === 'listbox')[0];
  assert.ok(listbox, '点击触发按钮后应展开自定义 listbox 弹层');
  const searchInput = findAll(openTree, (n) => n.type === 'input' && n.props?.type === 'text')[0];
  assert.ok(searchInput, '超过 4 个模型时弹层应显示搜索输入框');
  const options = findAll(listbox, (n) => n.props?.role === 'option');
  assert.equal(options.length, 7, '应包含主模型、默认辅助模型和 5 个目录模型项');

  // 点击「跟随主模型」仅修改任务草稿，关闭弹层。
  options[0].props.onClick();
  const afterSelect = renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  assert.equal(findAll(afterSelect, (n) => n.props?.role === 'listbox').length, 0);
  assert.equal(cardSlots[2].value.model, 'primary');
  assert.equal(findAll(afterSelect, (n) => n.children?.includes('reload')).length, 1);

  const render = () => renderTree(fakeReact.createElement(exports.AutoReviewCard, { t, api }));
  const byId = (id) => findAll(render(), (n) => n.props?.id === id)[0];
  const byText = (text) => findAll(render(), (n) => n.children?.includes(text))[0];
  await byText('save').props.onClick();
  assert.deepEqual(writes, [{ kind: 'model', revision: 7, ops: [
    { op: 'set', path: ['model'], value: 'primary' },
    { op: 'unset', path: ['reasoningEffort'] },
  ] }]);
  const select = (index) => {
    byId('dsm-ar-model').props.onClick();
    findAll(render(), (n) => n.props?.role === 'option')[index].props.onClick();
  };
  select(1);
  assert.equal(byId('dsm-ar-model').props.title, 'magpie / kimi-k3.1-pro');
  await byText('testBtn').props.onClick();
  assert.deepEqual(testRequests, [{
    provider: 'magpie', model: 'kimi-k3.1-pro', reasoningEffort: 'off', inherited: true,
    chineseReason: true, timeoutMs: 60000,
  }]);
  sharedState.value = { model: 'automatic' };
  assert.equal(byText('testBtn').props.disabled, true);
  catalogState.auxiliaryAutomatic = { provider: 'magpie', model: 'kimi-k3.1-pro' };
  assert.equal(byText('testBtn').props.disabled, false);
  await byText('save').props.onClick();
  assert.equal(writes[1].ops[0].value, 'auxiliary');
  assert.equal(writes[1].revision, 8);
  select(2);
  // 系统设置同时修改了任务行，保留原草稿版本，不能覆盖其他页面的选择。
  modelState.revision++;
  await byText('save').props.onClick();
  assert.equal(writes[2].revision, 9);
  assert.ok(byText('saveConflict'));
  byText('reload').props.onClick();
  assert.equal(byId('dsm-ar-model').props.title, 'magpie / kimi-k3.1-pro');
  select(2);
  await byText('save').props.onClick();
  assert.deepEqual(writes[3].ops[0].value, { provider: 'deepseek-account', model: 'deepseek-v4.1-flash' });
  modelState.status = 'unavailable';
  assert.ok(byText('modelUnavailable'));
  assert.equal(byId('dsm-ar-model'), undefined);
  byId('dsm-ar-default-auto').props.onChange({ target: { checked: false } });
  await byText('save').props.onClick();
  assert.equal(writes.length, 5);
  assert.equal(writes[4].kind, 'policy');
  assert.equal(writes[4].ops.find((op) => op.path[0] === 'defaultAutoReview').value, false);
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

test('真实 Cordis：模型目录优先接入 remote.models.catalog，旧宿主降级 remote.session.modelCatalog', async () => {
  const { exports } = loadClientBundle();

  class Remote extends Service {
    constructor(ctx) {
      super(ctx, 'remote');
      this.owner = ctx;
    }
    $on() { return () => {}; }
  }

  // 0.4 由 remote:models 通知就绪，返回 DSH 已解析的自动选择预览。
  {
    const catalog = exports.createModelCatalog();
    const target = { provider: 'p', model: 'm' };
    exports.connectModelCatalog({
      inject([name], bind) {
        if (name === 'remote:models') bind({
          remote: { models: { catalog: async () => ({ ok: true, value: { auxiliaryAutomatic: target } }) } },
          effect(fn) { fn(); },
        });
      },
    }, catalog);
    await catalog.load();
    assert.deepEqual(catalog.getSnapshot().auxiliaryAutomatic, target);
  }

  // 场景 1：DSH v0.2.3+ 挂载 remote.models（即使晚于插件挂载）
  {
    const root = new Context();
    await root.plugin({ name: 'host', apply(ctx) { new Remote(ctx); } });
    const catalog = exports.createModelCatalog();
    await root.plugin({
      name: 'client',
      inject: ['remote'],
      apply(ctx) { exports.connectModelCatalog(ctx, catalog); },
    });

    class RemoteModels extends Service {
      constructor(ctx) { super(ctx, 'remote.models'); }
      async catalog() {
        return {
          ok: true,
          value: {
            default: { provider: 'deepseek-account', model: 'deepseek-chat' },
            groups: [{ id: 'deepseek-account', name: 'DeepSeek', models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }] }],
            failures: [],
          },
        };
      }
    }
    await root.get('remote').owner.plugin({ name: 'remote.models', apply(ctx) { new RemoteModels(ctx); } });
    await catalog.load();
    assert.equal(catalog.getSnapshot().status, 'ready');
    assert.equal(catalog.getSnapshot().groups[0].models[0].id, 'deepseek-chat');
  }

  // 场景 2：旧宿主只有 remote.session.modelCatalog
  {
    const root = new Context();
    await root.plugin({ name: 'host', apply(ctx) { new Remote(ctx); } });
    class LegacySession extends Service {
      constructor(ctx) { super(ctx, 'remote.session'); }
      async modelCatalog() {
        return {
          ok: true,
          value: {
            groups: [{ id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-4o-mini', name: 'GPT-4o mini' }] }],
            failures: [],
          },
        };
      }
    }
    await root.get('remote').owner.plugin({ name: 'remote.session', apply(ctx) { new LegacySession(ctx); } });
    const catalog = exports.createModelCatalog();
    await root.plugin({
      name: 'client',
      inject: ['remote'],
      apply(ctx) { exports.connectModelCatalog(ctx, catalog); },
    });
    await catalog.load();
    assert.equal(catalog.getSnapshot().status, 'ready');
    assert.equal(catalog.getSnapshot().groups[0].models[0].id, 'gpt-4o-mini');
  }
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
