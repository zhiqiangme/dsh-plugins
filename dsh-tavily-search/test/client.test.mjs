/**
 * 客户端半侧的契约测试（在 Node 里跑，不需要浏览器）。
 *
 * 卡片在浏览器里出问题时只会整块消失，看不到原因。这里把 bundle 放进沙箱执行，钉住：
 *   1) 文案字典的值必须是字符串、中英文 key 一致（DSH 的 t() 只做 `{name}` 插值）；
 *   2) 两个 slot 的 key 逐字正确（写错不报错，只是卡片不出现）；
 *   3) 凭据只经 remote.credentials 写入，卡片没有任何读回密钥值的路径；
 *   4) renderCard 在各状态下的关键输出（接入/未接入、端口冲突、只读 key、测试结果、插件更新）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
/** 宿主按 npm 包名登记客户端模块、寻址插件页卡片；行 id 则沿用改作用域包之前的名字。 */
const PACKAGE = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const PACKAGE_NAME = PACKAGE.name;
const ROW_ID = 'dsh-tavily-search';
const NAMESPACE = 'settings.dsh-tavily-search';

/** 替身 React：createElement 产出普通对象；hooks 走最简实现（useState 返回初值）。 */
const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useCallback: (fn) => fn,
  useEffect: () => {},
};

function loadModule({ withPrimitives = true, react = React, fetchImpl = globalThis.fetch, clipboard, crypto = webcrypto } = {}) {
  let registration;
  const window = { __ModuleLoader__: { load: (value) => { registration = value; } }, navigator: { clipboard }, crypto };
  const document = {
    querySelector: () => null,
    createElement: () => ({ dataset: {}, textContent: '' }),
    head: { appendChild: () => {} },
  };
  // eslint-disable-next-line no-new-func -- 故意在沙箱里跑浏览器 bundle
  new Function('window', 'document', 'console', 'fetch', SOURCE)(window, document, console, fetchImpl);
  assert.equal(registration.id, PACKAGE_NAME);
  const primitives = { SettingsSecretField: (props) => react.createElement('host-secret-field', props) };
  return registration.factory((id) => {
    if (id === 'react') return react;
    if (id === '@deepseek-ai/dsh-client-ui-primitives') {
      if (withPrimitives) return primitives;
      throw new Error('not available');
    }
    throw new Error(`未预期的 require：${id}`);
  });
}

/**
 * 跑一遍 apply，收集字典、卡片注册、凭据调用。
 * options.webSnapshot / options.apiSnapshot / options.selectionSnapshot 给三个设置命名空间的快照；
 * selectionSnapshot 为 undefined 时 `web` 命名空间不存在（模拟 0.2.1-rc.1 及更早），
 * apiSnapshot 缺省时 web-deepseek-api 未加载。
 */
function boot(options = {}) {
  const module = loadModule(options);
  const dicts = new Map();
  const cards = [];
  const calls = [];
  const events = new Map();
  const formOf = (snapshot) => ({
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    set: async () => true,
    unset: async () => true,
  });
  const form = formOf(options.webSnapshot ?? { status: 'loading' });
  const forms = { 'web-search-deepseek': form, 'web-deepseek-api': formOf(options.apiSnapshot ?? { status: 'unavailable' }) };
  if (options.selectionSnapshot) forms.web = formOf(options.selectionSnapshot);
  const ctx = {
    inject: () => {},
    effect: (factory) => factory(),
    locale: {
      register: (ns, dict) => {
        dicts.set(ns, dict);
        return () => {};
      },
      bind: (ns) => (key, params) => interpolate(dicts.get(ns)?.zh?.[key], params),
    },
    slots: {
      inject: (_name, callback) => callback(),
      register: (spec, component) => {
        cards.push({ spec, component });
        return () => {};
      },
    },
    remote: {
      // options.$on 可模拟宿主不认识某个事件；默认记下订阅，测试可取出监听器
      $on: options.$on ?? ((event, listener) => {
        events.set(event, listener);
        return () => events.delete(event);
      }),
      credentials: {
        describe: async (refs) => {
          calls.push(['describe', refs]);
          return { ok: true, value: Object.fromEntries(refs.map((ref) => [ref, { configured: false, writable: true }])) };
        },
        set: async (ref, value) => {
          calls.push(['set', ref, value]);
          return { ok: true, value: undefined };
        },
        unset: async (ref) => {
          calls.push(['unset', ref]);
          return { ok: true, value: undefined };
        },
      },
    },
    configForms: { get: (ns) => forms[ns] },
  };
  module.apply(ctx);
  const t = (key, params) => interpolate(dicts.get(NAMESPACE)?.zh?.[key], params);
  return { module, dicts, cards, calls, events, t, form };
}

function interpolate(value, params) {
  if (typeof value !== 'string') return value;
  return value.replace(/\{(\w+)\}/g, (match, key) => (params && key in params ? String(params[key]) : match));
}

/** 展开函数组件（替身 React 不执行组件），再收集文本。 */
function render(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(render);
  if (typeof node.type === 'function') return render(node.type({ ...node.props, children: node.children }));
  if (Array.isArray(node.children)) return { ...node, children: node.children.map(render) };
  return node;
}

function collectText(node, out = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectText(item, out);
    return out;
  }
  if (typeof node === 'object') {
    if (typeof node.props?.label === 'string') out.push(node.props.label);
    if (typeof node.props?.stateLabel === 'string') out.push(node.props.stateLabel);
    if (typeof node.props?.hint === 'string') out.push(node.props.hint);
    if (Array.isArray(node.children)) collectText(node.children, out);
  }
  return out;
}

function collect(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collect(item, predicate, out);
    return out;
  }
  if (predicate(node)) out.push(node);
  if (Array.isArray(node.children)) collect(node.children, predicate, out);
  return out;
}

const buttons = (tree) => collect(tree, (node) => node.type === 'button');
const buttonByLabel = (tree, label) => buttons(tree).find((node) => collectText(node.children).join('') === label);

/**
 * keys 路由形状的槽位列表（共 10 个）：tails 里第 i 项非空 → 第 i 个槽位已配置、末 4 位为该值；
 * 传对象可覆盖该槽位的其它字段（如 writable:false）。
 */
function slots(tails = []) {
  return Array.from({ length: 10 }, (_, index) => {
    const ref = index === 0 ? 'TAVILY_API_KEY' : `TAVILY_API_KEY_${index + 1}`;
    const item = tails[index];
    if (!item) return { ref, configured: false, writable: true, tail: '' };
    return typeof item === 'string'
      ? { ref, configured: true, writable: true, tail: item }
      : { ref, configured: true, writable: true, tail: '', ...item };
  });
}

/** 接入时网页搜索改读的占位凭据引用（与 lib/client.js 一致）。 */
const SHIM_REF = 'DSH_TAVILY_SEARCH_PLACEHOLDER';
/** 本插件的两个接口地址（与 lib/config.js 默认值一致）。 */
const ENDPOINT = 'http://127.0.0.1:8787/v1';
const API_ENDPOINT = 'http://127.0.0.1:8787/v1/tools';
/** webModel 输出的字段对：旧版 baseURL / apiKeyEnv，0.3.0 的 web-deepseek-api 用 search*。 */
const LEGACY_FIELDS = { baseURL: 'baseURL', apiKeyEnv: 'apiKeyEnv' };
const SEARCH_API_FIELDS = { baseURL: 'searchBaseURL', apiKeyEnv: 'searchApiKeyEnv' };
/** 完整接入后的网页搜索快照（旧版 Messages 协议）：接口地址与凭据引用都由本插件覆盖，占位凭据有值。 */
const WIRED_WEB = {
  phase: 'ready',
  fields: LEGACY_FIELDS,
  baseURL: ENDPOINT,
  apiKeyEnv: SHIM_REF,
  overridden: true,
  keyRefOverridden: true,
  writable: true,
  keyConfigured: true,
};
/** 完整接入后的新版 Search API 快照（旧版 web-deepseek-api 字段）。 */
const WIRED_API = { ...WIRED_WEB, baseURL: API_ENDPOINT };
/** 0.3.0 的 web-deepseek-api：baseURL / apiKeyEnv 已拆成 searchBaseURL / searchApiKeyEnv。 */
const WIRED_API_03 = { ...WIRED_API, fields: SEARCH_API_FIELDS };
/** 部署默认（base 层）的提供方选择，与 DSH 自带 bundle 一致。 */
const SELECTION_BASE = { searchProvider: 'deepseek-official', fetchProvider: 'http' };
/** 旧版 Messages 搜索的选择（开关关闭时的状态）。 */
const MESSAGES_SELECTION = {
  phase: 'ready',
  searchProvider: 'deepseek-official',
  fetchProvider: 'http',
  base: SELECTION_BASE,
  writable: true,
};
/** 新版开关打开、且还没由本插件修过抓取提供方的选择。 */
const API_SELECTION = {
  phase: 'ready',
  searchProvider: 'deepseek-search-api',
  fetchProvider: 'deepseek-fetch-api',
  base: SELECTION_BASE,
  writable: true,
};
/** 新版开关打开、并按本插件要求把抓取改回本地 HTTP 之后的选择（完全接入态）。 */
const API_WIRED_SELECTION = { ...API_SELECTION, fetchProvider: 'http' };

/** 一份"一切就绪"的基准 model，各用例在此基础上改。 */
function readyModel(overrides = {}) {
  return {
    status: {
      phase: 'ready',
      endpoint: 'http://127.0.0.1:8787/v1',
      apiEndpoint: 'http://127.0.0.1:8787/v1/tools',
      apiKeyRef: 'TAVILY_API_KEY',
      server: { state: 'listening', reason: '' },
    },
    keys: { phase: 'ready', slots: slots(['abcd']) },
    draft: '',
    keyBusy: undefined,
    confirmRemove: undefined,
    keyNotice: undefined,
    web: WIRED_WEB,
    api: { phase: 'unavailable' },
    selection: MESSAGES_SELECTION,
    webBusy: false,
    webNotice: undefined,
    test: { busy: false, result: undefined },
    ...overrides,
  };
}

const noop = () => {};
const actions = new Proxy({}, { get: () => noop });

test('字典：值全是字符串，中英文 key 一致', () => {
  const { dicts } = boot();
  const { zh, en } = dicts.get(NAMESPACE);
  for (const [lang, dict] of Object.entries({ zh, en })) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, 'string', `${lang}.${key} 必须是字符串`);
    }
  }
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
});

test('卡片注册到两个 slot，key 逐字等于包名与行 id；宿主 UI 组件声明为 external', () => {
  const { cards, module } = boot();
  assert.deepEqual(
    cards.map((card) => [card.spec.name, card.spec.key]),
    [
      ['plugins.bundle.config', PACKAGE_NAME],
      ['plugins.row.config', `${PACKAGE_NAME}#${ROW_ID}`],
    ],
  );
  assert.equal(module.name, 'dsh-tavily-search-client');
  assert.deepEqual(module.inject, ['slots', 'locale', 'remote', 'remote.credentials', 'configForms']);
  // 0.3.0 的模块加载器只保证预加载 external 列表里的模块，未声明时可能退化成普通输入框
  assert.deepEqual(PACKAGE.dsh.client.external, ['@deepseek-ai/dsh-client-ui-primitives']);
});

test('注入给卡片的 api 只有写凭据与描述的能力，没有读值路径', async () => {
  const { cards, calls } = boot();
  const { api } = cards[0].spec.inject();
  assert.deepEqual(Object.keys(api).sort(), ['apiForm', 'describe', 'onCredentialUpdated', 'selectionForm', 'setKey', 'unsetKey', 'updater', 'webForm']);
  await api.setKey('TAVILY_API_KEY', 'tvly-x');
  await api.unsetKey('TAVILY_API_KEY');
  assert.deepEqual(calls, [
    ['set', 'TAVILY_API_KEY', 'tvly-x'],
    ['unset', 'TAVILY_API_KEY'],
  ]);
});

test('首屏（全部加载中）能渲染，不抛错', () => {
  const { cards, t } = boot();
  const { component, spec } = cards[0];
  const tree = render(component({ ...spec.inject(), view: 'page' }));
  const text = collectText(tree).join('|');
  assert.match(text, /Tavily 联网搜索/);
  assert.match(text, /正在读取插件状态/);
  assert.match(text, /正在读取网页搜索设置/);
  assert.match(text, /正在检查更新/);
  assert.equal(typeof t('title'), 'string');
});

test('summary 视图只给一句话', () => {
  const { cards } = boot();
  const { component, spec } = cards[0];
  const tree = component({ ...spec.inject(), view: 'summary' });
  assert.deepEqual(collectText(tree), ['用 Tavily 给 DSH 的网页搜索供数。']);
});

test('密钥输入框优先用宿主的 SettingsSecretField，拿不到时退回自带输入框', () => {
  const withHost = boot();
  const hostTree = render(withHost.module.renderCard(readyModel(), actions, withHost.t));
  assert.equal(collect(hostTree, (node) => node.type === 'host-secret-field').length, 1);

  const fallback = boot({ withPrimitives: false });
  const fallbackTree = render(fallback.module.renderCard(readyModel(), actions, fallback.t));
  const inputs = collect(fallbackTree, (node) => node.type === 'input');
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].props.type, 'password');
  assert.equal(inputs[0].props.autoComplete, 'new-password');
});

test('已接入：显示"已接入"与"恢复默认"，不显示"接入网页搜索"', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(readyModel(), actions, t));
  const text = collectText(tree).join('|');
  assert.match(text, /已接入/);
  assert.ok(buttonByLabel(tree, '恢复默认'));
  assert.equal(buttonByLabel(tree, '接入网页搜索'), undefined);
});

test('未接入：显示"接入网页搜索"与将要写入的地址；末尾斜杠不影响判断', () => {
  const { module, t } = boot();
  const notWired = render(
    module.renderCard(readyModel({ web: { phase: 'ready', baseURL: '', overridden: false, writable: true } }), actions, t),
  );
  assert.ok(buttonByLabel(notWired, '接入网页搜索'));
  assert.match(collectText(notWired).join('|'), /默认（DeepSeek 官方接口）/);
  assert.match(collectText(notWired).join('|'), /接口地址改为 http:\/\/127\.0\.0\.1:8787\/v1/);

  assert.match(collectText(notWired).join('|'), /改读本插件的占位凭据 DSH_TAVILY_SEARCH_PLACEHOLDER/);

  const slash = render(module.renderCard(readyModel({ web: { ...WIRED_WEB, baseURL: 'http://127.0.0.1:8787/v1/' } }), actions, t));
  assert.match(collectText(slash).join('|'), /已接入/);
});

test('旧版接入（只改了接口地址、仍读 DEEPSEEK_API_KEY）：标"待修复"，给"修复接入"并说明会与聊天 key 混用', () => {
  const { module, t } = boot();
  const calls = [];
  const spy = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });
  const legacy = { ...WIRED_WEB, apiKeyEnv: 'DEEPSEEK_API_KEY', keyRefOverridden: false, keyConfigured: false };
  const tree = render(module.renderCard(readyModel({ web: legacy }), spy, t));
  const text = collectText(tree).join('|');
  assert.match(text, /待修复/);
  assert.doesNotMatch(text, /已接入/);
  assert.match(text, /仍读凭据 DEEPSEEK_API_KEY/);
  buttonByLabel(tree, '修复接入').props.onClick();
  assert.deepEqual(calls, [['wire']]);
  assert.ok(buttonByLabel(tree, '恢复默认'), '接口地址仍是本插件写的，可以撤销');
});

test('已改读占位凭据但它被清空：标"待修复"，提示重新写入', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(readyModel({ web: { ...WIRED_WEB, keyConfigured: false } }), actions, t));
  const text = collectText(tree).join('|');
  assert.match(text, /待修复/);
  assert.match(text, /占位凭据 DSH_TAVILY_SEARCH_PLACEHOLDER 是空的/);
  assert.ok(buttonByLabel(tree, '修复接入'));
});

test('wireWebSearch（旧版 Messages）：占位凭据为空时先写入，再一次 mutate 改凭据引用与接口地址', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    describe: async (refs) => (calls.push(['describe', refs]), { ok: true, value: { [SHIM_REF]: { configured: false } } }),
    setKey: async (ref, value) => (calls.push(['setKey', ref, value]), { ok: true, value: undefined }),
    webForm: { mutate: async (ops) => (calls.push(['mutate', ops]), true) },
  };
  assert.equal(await module.wireWebSearch(api, { mode: 'messages', endpoint: ENDPOINT, apiEndpoint: API_ENDPOINT, selection: MESSAGES_SELECTION }), true);
  assert.deepEqual(calls, [
    ['describe', [SHIM_REF]],
    ['setKey', SHIM_REF, 'dsh-tavily-search'],
    [
      'mutate',
      [
        { op: 'set', path: ['apiKeyEnv'], value: SHIM_REF },
        { op: 'set', path: ['baseURL'], value: ENDPOINT },
      ],
    ],
  ]);
});

test('wireWebSearch：占位凭据已有值时不覆盖；表单没有 mutate 时逐个 set，被拒即停', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    describe: async () => ({ ok: true, value: { [SHIM_REF]: { configured: true } } }),
    setKey: async (...args) => (calls.push(['setKey', ...args]), { ok: true }),
    webForm: { set: async (field, value) => (calls.push(['set', field, value]), field !== 'apiKeyEnv') },
  };
  assert.equal(
    await module.wireWebSearch(api, { mode: 'messages', endpoint: 'http://e/v1', apiEndpoint: 'http://e/v1/tools', selection: MESSAGES_SELECTION }),
    false,
  );
  assert.deepEqual(calls, [['set', 'apiKeyEnv', SHIM_REF]], '不写占位凭据；apiKeyEnv 被拒后不再改接口地址');
});

test('wireWebSearch（新版 Search API）：写基础地址与占位凭据，并把抓取提供方从 deepseek-fetch-api 改回本地 HTTP', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    describe: async () => ({ ok: true, value: { [SHIM_REF]: { configured: true } } }),
    setKey: async () => ({ ok: true }),
    webForm: { mutate: async (ops) => (calls.push(['web-search-deepseek', ops]), true) },
    apiForm: { mutate: async (ops) => (calls.push(['web-deepseek-api', ops]), true) },
    selectionForm: { mutate: async (ops) => (calls.push(['web', ops]), true) },
  };
  assert.equal(await module.wireWebSearch(api, { mode: 'api', endpoint: ENDPOINT, apiEndpoint: API_ENDPOINT, selection: API_SELECTION }), true);
  assert.deepEqual(calls, [
    [
      'web-deepseek-api',
      [
        { op: 'set', path: ['apiKeyEnv'], value: SHIM_REF },
        { op: 'set', path: ['baseURL'], value: API_ENDPOINT },
      ],
    ],
    ['web', [{ op: 'unset', path: ['fetchProvider'] }]],
  ]);

  // 基础地址被拒：不再动提供方选择，免得抓取被迫切走而搜索又没接好
  calls.length = 0;
  api.apiForm.mutate = async (ops) => (calls.push(['web-deepseek-api', ops]), false);
  assert.equal(await module.wireWebSearch(api, { mode: 'api', endpoint: ENDPOINT, apiEndpoint: API_ENDPOINT, selection: API_SELECTION }), false);
  assert.deepEqual(calls.map(([ns]) => ns), ['web-deepseek-api']);

  // 搜索提供方被别的插件占着时，接入新版还要把 searchProvider 改到 deepseek-search-api
  calls.length = 0;
  api.apiForm.mutate = async (ops) => (calls.push(['web-deepseek-api', ops]), true);
  const other = { ...API_SELECTION, searchProvider: 'brave', fetchProvider: 'http' };
  assert.equal(await module.wireWebSearch(api, { mode: 'api', endpoint: ENDPOINT, apiEndpoint: API_ENDPOINT, selection: other }), true);
  assert.deepEqual(calls, [
    [
      'web-deepseek-api',
      [
        { op: 'set', path: ['apiKeyEnv'], value: SHIM_REF },
        { op: 'set', path: ['baseURL'], value: API_ENDPOINT },
      ],
    ],
    ['web', [{ op: 'set', path: ['searchProvider'], value: 'deepseek-search-api' }]],
  ]);
});

test('wireWebSearch（DSH 0.3.0 web-deepseek-api）：改读写 searchBaseURL 与 searchApiKeyEnv', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    describe: async () => ({ ok: true, value: { [SHIM_REF]: { configured: true } } }),
    setKey: async () => ({ ok: true }),
    apiForm: {
      getSnapshot: () => ({ status: 'ready', value: { searchBilling: 'auto', fetchBilling: 'auto' }, user: {}, writable: true }),
      mutate: async (ops) => (calls.push(['web-deepseek-api', ops]), true),
    },
    selectionForm: { mutate: async (ops) => (calls.push(['web', ops]), true) },
  };
  assert.equal(await module.wireWebSearch(api, { mode: 'api', endpoint: ENDPOINT, apiEndpoint: API_ENDPOINT, selection: API_SELECTION }), true);
  assert.deepEqual(calls, [
    [
      'web-deepseek-api',
      [
        { op: 'set', path: ['searchApiKeyEnv'], value: SHIM_REF },
        { op: 'set', path: ['searchBaseURL'], value: API_ENDPOINT },
      ],
    ],
    ['web', [{ op: 'unset', path: ['fetchProvider'] }]],
  ]);
});

test('restoreWebSearch：只撤销本插件写的覆盖，撤销凭据引用后删掉占位凭据；没东西可撤销时不写', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    unsetKey: async (ref) => (calls.push(['unsetKey', ref]), { ok: true }),
    webForm: { mutate: async (ops) => (calls.push(['mutate', ops]), true) },
  };
  const ownedOf = (messages, searchApi = { web: false, webKeyRef: false }, extra = {}) => ({
    messages,
    api: searchApi,
    any: messages.web || messages.webKeyRef || searchApi.web || searchApi.webKeyRef,
    deletePlaceholder: messages.webKeyRef || searchApi.webKeyRef,
    restoreFetch: false,
    ...extra,
  });
  assert.equal(await module.restoreWebSearch(api, ownedOf({ web: true, webKeyRef: true }), MESSAGES_SELECTION), true);
  assert.deepEqual(calls, [
    ['mutate', [{ op: 'unset', path: ['baseURL'] }, { op: 'unset', path: ['apiKeyEnv'] }]],
    ['unsetKey', SHIM_REF],
  ]);

  calls.length = 0;
  assert.equal(await module.restoreWebSearch(api, ownedOf({ web: true, webKeyRef: false }), MESSAGES_SELECTION), true);
  assert.deepEqual(calls, [['mutate', [{ op: 'unset', path: ['baseURL'] }]]], '凭据引用不是本插件写的就不碰，也不删占位凭据');

  calls.length = 0;
  assert.equal(await module.restoreWebSearch(api, ownedOf({ web: false, webKeyRef: false }), MESSAGES_SELECTION), undefined);
  assert.deepEqual(calls, []);
});

test('restoreWebSearch（新版）：撤销 Search API 覆盖，并把抓取提供方改回开关配对的 deepseek-fetch-api', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    unsetKey: async (ref) => (calls.push(['unsetKey', ref]), { ok: true }),
    webForm: { mutate: async (ops) => (calls.push(['web-search-deepseek', ops]), true) },
    apiForm: { mutate: async (ops) => (calls.push(['web-deepseek-api', ops]), true) },
    selectionForm: { mutate: async (ops) => (calls.push(['web', ops]), true) },
  };
  const owned = {
    messages: { web: false, webKeyRef: false },
    api: { web: true, webKeyRef: true },
    any: true,
    deletePlaceholder: true,
    restoreFetch: true,
  };
  assert.equal(await module.restoreWebSearch(api, owned, API_WIRED_SELECTION), true);
  assert.deepEqual(calls, [
    ['web-deepseek-api', [{ op: 'unset', path: ['baseURL'] }, { op: 'unset', path: ['apiKeyEnv'] }]],
    ['web', [{ op: 'set', path: ['fetchProvider'], value: 'deepseek-fetch-api' }]],
    ['unsetKey', SHIM_REF],
  ]);

  // 抓取提供方被用户换成了别的（不是开关配对的 deepseek-fetch-api）：恢复时不碰
  calls.length = 0;
  await module.restoreWebSearch({ ...api, selectionForm: undefined }, owned, API_WIRED_SELECTION);
  assert.deepEqual(calls.map(([name]) => name), ['web-deepseek-api', 'unsetKey']);
});

test('restoreWebSearch（DSH 0.3.0）：按 searchBaseURL / searchApiKeyEnv 撤销覆盖', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    unsetKey: async (ref) => (calls.push(['unsetKey', ref]), { ok: true }),
    apiForm: { mutate: async (ops) => (calls.push(['web-deepseek-api', ops]), true) },
  };
  const owned = {
    messages: { fields: LEGACY_FIELDS, web: false, webKeyRef: false },
    api: { fields: SEARCH_API_FIELDS, web: true, webKeyRef: true },
    any: true,
    deletePlaceholder: true,
    restoreFetch: false,
  };
  assert.equal(await module.restoreWebSearch(api, owned, API_WIRED_SELECTION), true);
  assert.deepEqual(calls, [
    ['web-deepseek-api', [{ op: 'unset', path: ['searchBaseURL'] }, { op: 'unset', path: ['searchApiKeyEnv'] }]],
    ['unsetKey', SHIM_REF],
  ]);
});

test('网页搜索插件未加载 / 设置只读', () => {
  const { module, t } = boot();
  const unavailable = render(module.renderCard(readyModel({ web: { phase: 'unavailable' } }), actions, t));
  assert.match(collectText(unavailable).join('|'), /网页搜索插件当前未加载/);

  const readOnly = render(
    module.renderCard(readyModel({ web: { phase: 'ready', baseURL: '', overridden: false, writable: false } }), actions, t),
  );
  assert.equal(buttonByLabel(readOnly, '接入网页搜索').props.disabled, true);
  assert.match(collectText(readOnly).join('|'), /设置为只读/);
});

test('端口被占用：显示原因，测试按钮禁用；外部实例时仍可测试', () => {
  const { module, t } = boot();
  const conflict = render(
    module.renderCard(
      readyModel({
        status: { ...readyModel().status, server: { state: 'conflict', reason: '端口 8787 已被其它程序占用' } },
      }),
      actions,
      t,
    ),
  );
  const text = collectText(conflict).join('|');
  assert.match(text, /端口被占用/);
  assert.match(text, /端口 8787 已被其它程序占用/);
  assert.equal(buttonByLabel(conflict, '测试搜索').props.disabled, true);

  const external = render(
    module.renderCard(readyModel({ status: { ...readyModel().status, server: { state: 'external', reason: 'x' } } }), actions, t),
  );
  assert.equal(buttonByLabel(external, '测试搜索').props.disabled, false);
});

test('API Key：多个 key 逐个列出（末 4 位 + 引用名），每个各有删除按钮，并提示轮流使用', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(readyModel({ keys: { phase: 'ready', slots: slots(['aaaa', '', 'cccc']) } }), actions, t));
  const rows = collect(tree, (node) => node.type === 'li' && node.props.className === 'dsm-tv-keyrow');
  assert.deepEqual(
    rows.map((row) => collectText(row.children).join('|')),
    ['#1|…aaaa|TAVILY_API_KEY|删除', '#3|…cccc|TAVILY_API_KEY_3|删除'],
  );
  const text = collectText(tree).join('|');
  assert.match(text, /2 个/);
  assert.match(text, /轮流使用/);
  // 中间空出来的 _2 是下一个添加位置
  assert.match(text, /存入 DSH 凭据库（TAVILY_API_KEY_2）/);
});

test('API Key：删除某个 key 只确认那一个；删最后一个时警告搜索会失败', () => {
  const { module, t } = boot();
  const calls = [];
  const spy = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });
  const two = render(
    module.renderCard(readyModel({ keys: { phase: 'ready', slots: slots(['aaaa', 'bbbb']) }, confirmRemove: 'TAVILY_API_KEY_2' }), spy, t),
  );
  const rows = collect(two, (node) => node.type === 'li');
  assert.equal(collect(rows[0], (node) => node.props?.className === 'dsm-tv-confirm').length, 0);
  assert.match(collectText(rows[1].children).join('|'), /删除 …bbbb？/);
  buttonByLabel(rows[1], '确认删除').props.onClick();
  buttonByLabel(rows[0], '删除').props.onClick();
  assert.deepEqual(calls, [
    ['removeKey', 'TAVILY_API_KEY_2'],
    ['askRemove', 'TAVILY_API_KEY'],
  ]);

  const last = render(module.renderCard(readyModel({ confirmRemove: 'TAVILY_API_KEY' }), actions, t));
  assert.match(collectText(last).join('|'), /…abcd 是最后一个 key/);
});

test('API Key：草稿为空时添加禁用；写入第一个空槽位；只读 key 无删除按钮；申请链接常驻描述下方；满了不能再加', () => {
  const { module, t } = boot();
  const empty = render(module.renderCard(readyModel(), actions, t));
  assert.equal(buttonByLabel(empty, '添加').props.disabled, true);

  const added = [];
  const typed = render(
    module.renderCard(readyModel({ draft: 'tvly-new' }), { ...actions, addKey: (ref) => added.push(ref) }, t),
  );
  const add = buttonByLabel(typed, '添加');
  assert.equal(add.props.disabled, false);
  add.props.onClick();
  assert.deepEqual(added, ['TAVILY_API_KEY_2']);

  const readOnly = render(module.renderCard(readyModel({ keys: { phase: 'ready', slots: slots([{ writable: false, source: 'env' }]) } }), actions, t));
  assert.equal(buttonByLabel(readOnly, '删除'), undefined);
  assert.match(collectText(readOnly).join('|'), /启动环境变量提供/);

  const unset = render(module.renderCard(readyModel({ keys: { phase: 'ready', slots: slots([]) } }), actions, t));
  const text = collectText(unset).join('|');
  assert.match(text, /未配置密钥/);
  assert.match(text, /存入 DSH 凭据库（TAVILY_API_KEY）/);
  // 有没有 key 都给申请链接（加第二个 key 也要去控制台拿），且只出现一次
  for (const tree of [unset, empty]) {
    const links = collect(tree, (node) => node.type === 'a');
    assert.equal(links.length, 1);
    assert.equal(links[0].props.target, '_blank');
    assert.equal(links[0].props.href, 'https://app.tavily.com/home');
    assert.match(collectText(tree).join('|'), /获取 Tavily API Key：/);
  }

  const full = render(
    module.renderCard(readyModel({ draft: 'x', keys: { phase: 'ready', slots: slots(Array(10).fill('zzzz')) } }), actions, t),
  );
  assert.equal(buttonByLabel(full, '添加').props.disabled, true);
  assert.match(collectText(full).join('|'), /已达到上限（10 个）/);

  const failed = render(module.renderCard(readyModel({ keys: { phase: 'error', slots: [], reason: 'HTTP 500' } }), actions, t));
  assert.match(collectText(failed).join('|'), /读取密钥列表失败：HTTP 500/);
  assert.equal(buttonByLabel(failed, '添加').props.disabled, true);
});

test('测试结果：成功列出条数与标题，失败显示原因', () => {
  const { module, t } = boot();
  const ok = render(
    module.renderCard(
      readyModel({ test: { busy: false, result: { ok: true, query: 'DeepSeek', count: 5, elapsedMs: 321, titles: ['A', 'B'] } } }),
      actions,
      t,
    ),
  );
  const okText = collectText(ok).join('|');
  assert.match(okText, /「DeepSeek」返回 5 条结果，用时 321 ms/);
  assert.match(okText, /\|A\|B/);

  const failed = render(
    module.renderCard(readyModel({ test: { busy: false, result: { ok: false, reason: 'Tavily 返回 HTTP 401' } } }), actions, t),
  );
  assert.match(collectText(failed).join('|'), /搜索失败：Tavily 返回 HTTP 401/);
});

test('webModel：按用户层"有没有这个键"判断覆盖，缺省凭据引用回到 DEEPSEEK_API_KEY', () => {
  const { module } = boot();
  assert.deepEqual(module.webModel(undefined), { phase: 'loading' });
  assert.deepEqual(module.webModel({ status: 'unavailable' }), { phase: 'unavailable' });
  assert.deepEqual(
    module.webModel({ status: 'ready', value: { baseURL: 'http://x/v1' }, user: { baseURL: 'http://x/v1' }, writable: true }),
    {
      phase: 'ready',
      fields: LEGACY_FIELDS,
      baseURL: 'http://x/v1',
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      overridden: true,
      keyRefOverridden: false,
      writable: true,
    },
  );
  assert.equal(module.webModel({ status: 'ready', value: { apiKeyEnv: SHIM_REF }, user: { apiKeyEnv: SHIM_REF } }).keyRefOverridden, true);
  assert.equal(module.webModel({ status: 'ready', value: {}, user: {}, writable: true }).overridden, false);
  assert.equal(module.webModel({ status: 'ready', value: { apiKeyEnv: 'K' }, writable: false }).apiKeyEnv, 'K');
});

test('webModel（DSH 0.3.0）：web-deepseek-api 改用 searchBaseURL / searchApiKeyEnv', () => {
  const { module } = boot();
  const model = module.webModel({
    status: 'ready',
    value: { searchBilling: 'auto', fetchBilling: 'auto', searchBaseURL: API_ENDPOINT, searchApiKeyEnv: SHIM_REF },
    user: { searchBaseURL: API_ENDPOINT, searchApiKeyEnv: SHIM_REF },
    writable: true,
  });
  assert.deepEqual(model, {
    phase: 'ready',
    fields: SEARCH_API_FIELDS,
    baseURL: API_ENDPOINT,
    apiKeyEnv: SHIM_REF,
    overridden: true,
    keyRefOverridden: true,
    writable: true,
  });
  // 只配了搜索基础地址：凭据引用回落 DEEPSEEK_API_KEY（与 0.3.0 的解析规则一致）
  const partial = module.webModel({
    status: 'ready',
    value: { searchBilling: 'auto', searchBaseURL: API_ENDPOINT },
    user: { searchBaseURL: API_ENDPOINT },
  });
  assert.equal(partial.apiKeyEnv, 'DEEPSEEK_API_KEY');
  assert.equal(partial.keyRefOverridden, false);
  // 用户层只写了旧字段时，不能算成新字段的覆盖
  const staleUser = module.webModel({
    status: 'ready',
    value: { searchBilling: 'auto' },
    user: { baseURL: ENDPOINT },
  });
  assert.equal(staleUser.overridden, false);
});

/** 「插件更新」区块的基准状态：宿主有官方更新接口、列出了兼容新版本，没有进行中的任务。 */
function updateModel(overrides = {}) {
  return readyModel({
    update: {
      version: { phase: 'ready', ok: true, currentVersion: '26.10.11', latestVersion: '26.10.12', updateAvailable: true },
      manager: { phase: 'ready', candidate: '26.10.12', registry: 'https://registry.npmjs.org/', installedVersion: '26.10.11' },
      busy: false,
      ...overrides,
    },
  });
}

const VERSION_ROUTE = '/plugins/dsh-tavily-search/version';
const UP_TO_DATE = { phase: 'ready', ok: true, currentVersion: '26.10.12', latestVersion: '26.10.12', updateAvailable: false };
const text = (tree) => collectText(tree).join('|');
const pinnedOf = (tree) => collect(tree, (node) => node.type === 'details' && node.props.key === 'pinnedInstall')[0];
const hasUpdateButton = (tree) => buttons(tree).some((node) => collectText(node.children).join('').startsWith('更新到'));
/** 让挂起的 promise 链跑完。 */
const flush = () => new Promise((resolve) => setImmediate(resolve));

/** rc.3 的插件管理器：listBundles 带安装来源，没有 listVersions / updateBundle。 */
function legacyManager(extra = {}) {
  const bundle = { name: PACKAGE_NAME, version: '26.10.11', source: `${PACKAGE_NAME}@26.10.11`, availability: 'profile', official: false, ...extra };
  return { bundle, manager: { listBundles: async () => ({ ok: true, value: [bundle] }) } };
}

/**
 * 直接驱动共享更新器：manager 缺省是带官方更新接口的宿主。
 * version 是 version 路由的答复，测试可以改它模拟 npm 上出了新版。
 */
function updaterHarness({ manager, result, versions, bundle, crypto, version } = {}) {
  const calls = [];
  const events = new Map();
  const versionPayload = version ?? { ...updateModel().update.version };
  const fetcher = async (path, options = {}) => {
    calls.push(['fetch', path, options.method ?? 'GET']);
    assert.match(path, /^\/plugins\/dsh-tavily-search\/version(?:\?force=1)?$/);
    return { ok: true, status: 200, json: async () => versionPayload };
  };
  const module = loadModule({ fetchImpl: fetcher, crypto });
  const remote = {
    $on: (event, listener) => { events.set(event, listener); return () => events.delete(event); },
    pluginManager: manager ?? {
      listBundles: async () => ({ ok: true, value: [bundle ?? { name: PACKAGE_NAME, version: '26.10.11', source: PACKAGE_NAME + '@26.10.11', availability: 'profile', updatable: true }] }),
      listVersions: async (name, options) => {
        calls.push(['listVersions', name, options]);
        return { ok: true, value: versions ?? { status: 'listed', installed: '26.10.11', registry: 'https://registry.example/', versions: [
          { version: '26.10.12', bundle: true, prerelease: false, tags: ['latest'] },
        ] } };
      },
      updateBundle: async (...args) => {
        calls.push(['updateBundle', ...args]);
        return typeof result === 'function' ? result(...args) : { ok: true, value: result ?? {
          from: '26.10.11', to: '26.10.12', step: 'install',
          result: { changed: true, application: 'restart-required', version: '26.10.12' },
        } };
      },
    },
  };
  return { module, updater: module.createPluginUpdater(remote), remote, calls, events, versionPayload };
}

const fetched = (calls) => calls.filter((call) => call[0] === 'fetch').map((call) => call[1]);

test('官方更新：宿主缺少更新接口时只读取版本信息', async () => {
  for (const variant of ['none', 'legacy', 'throws']) {
    const h = updaterHarness({ manager: variant === 'legacy' ? legacyManager().manager : {} });
    if (variant === 'throws') {
      // 读未声明的 remote.pluginManager 时 cordis 直接抛错
      Object.defineProperty(h.remote, 'pluginManager', { get: () => { throw new Error('cannot get property without inject'); } });
    }
    await h.updater.check();
    const snapshot = h.updater.getSnapshot();
    assert.equal(snapshot.manager.phase, 'unsupported');
    assert.equal(snapshot.version.latestVersion, '26.10.12');
    await h.updater.startUpdate();
    assert.deepEqual(fetched(h.calls), [VERSION_ROUTE]);
    assert.equal(h.updater.getSnapshot().operation, undefined);
    assert.equal(h.calls.some((call) => call[0] !== 'fetch'), false);
    await h.updater.check(true);
    assert.ok(fetched(h.calls).includes(`${VERSION_ROUTE}?force=1`));
  }
});

test('官方更新：明确版本和查询注册表传给宿主，重复点击只提交一次，进度按 requestId 隔离', async () => {
  let finish;
  const h = updaterHarness({ result: () => new Promise(resolve => { finish = resolve; }) });
  await h.updater.check();
  const first = h.updater.startUpdate();
  assert.equal(h.updater.startUpdate(), first);
  await flush();
  const call = h.calls.find(c => c[0] === 'updateBundle');
  assert.equal(call[1], PACKAGE_NAME);
  assert.equal(call[2], '26.10.12');
  assert.deepEqual(Object.keys(call[3]).sort(), ['registry', 'requestId']);
  assert.equal(call[3].registry, 'https://registry.example/');
  assert.match(call[3].requestId, /^[0-9a-f-]{36}$/);
  const emit = h.events.get('plugin-manager/update-state');
  emit({ requestId: 'other', step: 'restoring' });
  assert.equal(h.updater.getSnapshot().operation.step, 'checking');
  emit({ requestId: call[3].requestId, step: 'installing' });
  assert.equal(h.updater.getSnapshot().operation.step, 'installing');
  finish({ ok: true, value: { from: '26.10.11', to: '26.10.12', step: 'install',
    result: { application: 'restart-required', version: '26.10.12' } } });
  await first;
  assert.equal(h.updater.getSnapshot().operation.state, 'succeeded');
  assert.equal(h.updater.getSnapshot().operation.outcome.restartRequired, true);
  assert.equal(h.updater.getSnapshot().manager.candidate, undefined);
  assert.equal(h.events.size, 0);
  assert.equal(h.calls.filter(c => c[0] === 'updateBundle').length, 1);
  assert.deepEqual(fetched(h.calls), [VERSION_ROUTE]);
});

test('官方更新：卡片取消订阅不取消宿主操作，新卡片能读共享进度与结果', async () => {
  let finish;
  const h = updaterHarness({ result: () => new Promise(resolve => { finish = resolve; }) });
  await h.updater.check();
  let observed = 0;
  const off = h.updater.subscribe(() => observed++);
  const pending = h.updater.startUpdate();
  off();
  await flush();
  assert.equal(h.updater.getSnapshot().busy, true);
  const seen = observed;
  finish({ ok: true, value: { from: '26.10.11', to: '26.10.12', step: 'install', result: { application: 'applied', version: '26.10.12' } } });
  await pending;
  assert.equal(observed, seen);
  assert.equal(h.updater.getSnapshot().operation.state, 'succeeded');
});

test('官方更新：非安全 HTTP 页面没有 randomUUID 时仍能提交合法请求 ID', async () => {
  const h = updaterHarness({ crypto: { getRandomValues: value => webcrypto.getRandomValues(value) } });
  await h.updater.check();
  await h.updater.startUpdate();
  const call = h.calls.find(c => c[0] === 'updateBundle');
  assert.match(call[3].requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(h.updater.getSnapshot().operation.state, 'succeeded');
});

test('官方更新：本地、托管及不可更新安装不查询可用版本，也不提交更新', async () => {
  for (const extra of [{ source: 'file:D:/source', updatable: false }, { official: true, availability: 'installation', updatable: false }, { updatable: false }]) {
    const h = updaterHarness({ bundle: { name: PACKAGE_NAME, version: '26.10.11', ...extra } });
    await h.updater.check();
    assert.equal(h.updater.getSnapshot().manager.phase, 'blocked');
    await h.updater.startUpdate();
    assert.deepEqual(h.calls.map(c => c[0]), ['fetch']);
  }
});

test('官方更新：跳过不兼容、弃用、预发布、非 bundle 版本，采用宿主兼容正式版', async () => {
  const versions = { status: 'listed', installed: '26.10.11', registry: null, versions: [
    { version: '27.1.1', bundle: true, prerelease: false, incompatible: {} },
    { version: '26.11.2', bundle: true, prerelease: false, deprecated: 'retired' },
    { version: '26.11.1-rc.1', bundle: true, prerelease: true },
    { version: '26.10.31', bundle: false, prerelease: false },
    { version: '26.10.12', bundle: true, prerelease: false },
  ] };
  const h = updaterHarness({ versions });
  await h.updater.check();
  assert.equal(h.updater.getSnapshot().manager.candidate, '26.10.12');
  versions.versions.pop();
  await h.updater.check(true);
  assert.equal(h.updater.getSnapshot().manager.candidate, undefined);
  await h.updater.startUpdate();
  assert.equal(h.calls.some(c => c[0] === 'updateBundle'), false);
});

test('官方更新：版本列表按已装版本缓存；npm 已是最新时不列，「检查更新」照样去列', async () => {
  const listed = (h) => h.calls.filter((call) => call[0] === 'listVersions').length;
  const h = updaterHarness();
  await h.updater.check();
  await h.updater.check();
  assert.equal(listed(h), 1, '重新挂载复用缓存，不在宿主上再跑一串 pnpm view');
  await h.updater.check(true);
  assert.equal(listed(h), 2);

  const quiet = updaterHarness({ version: { ...UP_TO_DATE, currentVersion: '26.10.11', latestVersion: '26.10.11' } });
  await quiet.updater.check();
  assert.equal(listed(quiet), 0);
  assert.equal(quiet.updater.getSnapshot().manager.phase, 'ready');
  assert.equal(quiet.updater.getSnapshot().manager.candidate, undefined);
  await quiet.updater.check(true);
  assert.equal(listed(quiet), 1);
  assert.equal(quiet.updater.getSnapshot().manager.candidate, '26.10.12', 'npm 落后于宿主注册表时，手动检查仍能找到新版本');
  await quiet.updater.check();
  assert.equal(listed(quiet), 1);
  assert.equal(quiet.updater.getSnapshot().manager.candidate, '26.10.12', '缓存期内重新挂载不丢掉刚查到的版本');
});

test('官方更新：查询失败与不支持分开显示，恢复连接后可以重新检查', async () => {
  const versions = { status: 'refused', problem: 'network', reason: 'offline' };
  const h = updaterHarness({ versions });
  await h.updater.check();
  assert.equal(h.updater.getSnapshot().manager.phase, 'error');
  assert.equal(h.updater.getSnapshot().manager.reason, 'offline');
  await h.updater.startUpdate();
  assert.equal(h.calls.some(c => c[0] === 'updateBundle'), false);
  Object.assign(versions, { status: 'listed', installed: '26.10.11', versions: [], registry: null });
  await h.updater.check();
  assert.equal(h.updater.getSnapshot().manager.phase, 'ready');
});

test('官方更新：失败、取消、回滚成功、回滚失败、版本不符与连接中断不会误报成功', async () => {
  const failed = { application: 'failed', error: { diagnostic: 'install failed' } };
  const cases = [
    [{ from: '26.10.11', step: 'install', result: failed }, 'failed'],
    [{ from: '26.10.11', step: 'install', result: { application: 'cancelled' } }, 'cancelled'],
    [{ from: '26.10.11', step: 'install', result: failed, restore: { application: 'applied', version: '26.10.11' } }, 'rolled-back'],
    [{ from: '26.10.11', step: 'install', result: failed, restore: failed }, 'failed'],
    [{ from: '26.10.11', step: 'install', result: { application: 'applied', version: '26.10.10' } }, 'failed'],
    [{ from: '26.10.11', step: 'remove', result: { application: 'applied', version: '26.10.12' } }, 'failed'],
  ];
  for (const [result, state] of cases) {
    const h = updaterHarness({ result });
    await h.updater.check();
    await h.updater.startUpdate();
    assert.equal(h.updater.getSnapshot().operation.state, state);
    assert.equal(h.updater.getSnapshot().busy, false);
    if (result.restore?.application === 'failed') assert.equal(h.updater.getSnapshot().operation.restoreFailure, 'install failed');
  }
  for (const result of [async () => { throw new Error('connection reset'); }, async () => ({ ok: false, error: { message: 'host lost' } })]) {
    const h = updaterHarness({ result });
    await h.updater.check();
    await h.updater.startUpdate();
    assert.equal(h.updater.getSnapshot().operation.unknown, true);
    assert.equal(h.updater.getSnapshot().operation.state, 'failed');
  }
});

test('官方更新：重新检查以实际安装版本为准，不沿用外部重装之前的成功状态', async () => {
  const bundle = { name: PACKAGE_NAME, version: '26.10.11', updatable: true };
  const versions = { status: 'listed', installed: '26.10.11', registry: null, versions: [
    { version: '26.10.12', bundle: true, prerelease: false },
  ] };
  const h = updaterHarness({ bundle, versions });
  await h.updater.check();
  await h.updater.startUpdate();
  bundle.version = versions.installed = '26.10.12';
  versions.versions = [];
  await h.updater.check();
  assert.equal(h.updater.getSnapshot().operation.state, 'succeeded');
  bundle.version = versions.installed = '26.10.11';
  versions.versions = [{ version: '26.10.12', bundle: true, prerelease: false }];
  await h.updater.check();
  assert.equal(h.updater.getSnapshot().operation, undefined);
  assert.equal(h.updater.getSnapshot().manager.candidate, '26.10.12');
});

test('官方更新：插件管理器广播变更时静默重读；宿主不认识该事件也不影响卡片注册', async () => {
  const h = updaterHarness();
  await h.updater.check();
  const pending = h.updater.refresh();
  assert.equal(h.updater.getSnapshot().version.phase, 'ready', '静默重读不把区块切成"正在检查"');
  assert.equal(h.updater.getSnapshot().manager.phase, 'ready');
  await pending;
  assert.equal(h.updater.getSnapshot().manager.candidate, '26.10.12');

  const { events } = boot();
  assert.equal(typeof events.get('plugin-manager/changed'), 'function');
  const original = console.warn;
  console.warn = () => {};
  try {
    const { cards } = boot({ $on: (event) => {
      if (event === 'plugin-manager/changed') throw new Error('unknown event');
      return () => {};
    } });
    assert.equal(cards.length, 2);
  } finally {
    console.warn = original;
  }
});

test('插件更新 UI：官方接口只给宿主确认的兼容正式版；本地、托管与不可更新安装不给按钮，也不给指定版本安装', () => {
  const { module, t } = boot();
  const view = (overrides) => render(module.renderCard(updateModel(overrides), actions, t));
  const current = view();
  assert.ok(buttonByLabel(current, '更新到 v26.10.12'));
  assert.match(text(current), /当前运行版本：\|v26\.10\.11/);
  assert.match(text(current), /npm 最新版本：\|v26\.10\.12/);
  assert.equal(pinnedOf(current), undefined);
  for (const [manager, hint] of [
    [{ phase: 'blocked', local: true }, /从本地目录安装/],
    [{ phase: 'blocked', managed: true }, /由 DSH 统一管理/],
    [{ phase: 'blocked' }, /不支持更新此安装/],
    [{ phase: 'ready' }, /暂未提供可更新的兼容正式版/],
    [{ phase: 'ready', candidate: '26.10.11', installedVersion: '26.10.11' }, /暂未提供可更新的兼容正式版/],
  ]) {
    const tree = view({ manager });
    assert.equal(hasUpdateButton(tree), false);
    assert.match(text(tree), hint);
    assert.equal(pinnedOf(tree), undefined, '官方已给出结论时不建议绕过它的更新资格');
  }
  const failed = view({ manager: { phase: 'error', reason: 'offline' } });
  assert.match(text(failed), /官方插件管理器检查失败：offline/);
  assert.equal(pinnedOf(failed).props.open, false);
});

test('插件更新 UI：已是最新时不显示"为什么不能一键更新"的说明', () => {
  const { module, t } = boot();
  const view = (overrides) => render(module.renderCard(updateModel(overrides), actions, t));
  for (const overrides of [
    { manager: { phase: 'unsupported' } },
    { manager: { phase: 'blocked', local: true } },
    { manager: { phase: 'blocked', managed: true } },
    { manager: { phase: 'blocked' } },
    { manager: { phase: 'ready' } },
  ]) {
    const unavailable = (tree) => collect(tree, (node) => node.props.key === 'unavailable');
    assert.equal(unavailable(view(overrides)).length, 1);
    const latest = view({ ...overrides, version: UP_TO_DATE });
    assert.equal(unavailable(latest).length, 0);
    assert.equal(pinnedOf(latest), undefined);
    assert.match(text(latest), /已是最新/);
  }
});

test('插件更新 UI：官方更新显示宿主阶段、重启提示与恢复失败；不给强制更新和重启按钮', () => {
  const { module, t } = boot();
  const view = (overrides) => render(module.renderCard(updateModel(overrides), actions, t));
  const running = view({ busy: true, operation: { state: 'running', step: 'restoring' } });
  assert.match(text(running), /正在恢复旧版本/);
  assert.equal(buttonByLabel(running, '检查更新').props.disabled, true);
  const done = view({ operation: { state: 'succeeded', installedVersion: '26.10.12', outcome: { restartRequired: true } } });
  assert.match(text(done), /等待重启/);
  assert.match(text(done), /重启 DSH 后生效/);
  assert.equal(hasUpdateButton(done), false);
  const rolledBack = view({ operation: { state: 'rolled-back', installedVersion: '26.10.11', failure: { message: 'install error' }, outcome: {} } });
  assert.match(text(rolledBack), /更新失败：install error 更新已回滚，插件保持在 v26\.10\.11。/);
  const failed = view({ operation: { state: 'failed', failure: { message: 'install error' }, restoreFailure: 'offline', unknown: true } });
  assert.match(text(failed), /恢复旧版本失败：offline/);
  assert.match(text(failed), /未能确认更新结果/);
  for (const tree of [running, done, rolledBack, failed]) {
    assert.equal(buttonByLabel(tree, '立即重启 DSH'), undefined);
    assert.equal(buttonByLabel(tree, '强制更新'), undefined);
  }
});

test('官方更新 UI：npm latest 滞后不隐藏官方新版本；两处卡片共享更新器', () => {
  const { module, t, cards } = boot();
  assert.equal(cards[0].spec.inject().api.updater, cards[1].spec.inject().api.updater);
  const tree = render(module.renderCard(updateModel({ version: {
    phase: 'ready', currentVersion: '26.10.11', latestVersion: '26.10.11', updateAvailable: false,
  } }), actions, t));
  assert.match(text(tree), /有新版本/);
  assert.ok(buttonByLabel(tree, '更新到 v26.10.12'));
});

test('插件更新 UI：已是最新 / 检查失败', () => {
  const { module, t } = boot();
  const latest = render(module.renderCard(updateModel({ version: UP_TO_DATE, manager: { phase: 'ready', installedVersion: '26.10.12' } }), actions, t));
  assert.match(text(latest), /已是最新/);
  assert.equal(hasUpdateButton(latest), false);

  const failed = render(module.renderCard(updateModel({ version: { phase: 'error', currentVersion: '26.10.11', reason: '连不上注册表' } }), actions, t));
  assert.match(text(failed), /检查更新失败：连不上注册表/);
  assert.match(text(failed), /当前运行版本：\|v26\.10\.11/);
  assert.equal(buttonByLabel(failed, '检查更新').props.disabled, false);
});

test('插件更新 UI：缺少官方更新接口时提示升级 DSH，并提供指定版本安装指引', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(updateModel({ manager: { phase: 'unsupported' } }), actions, t));
  assert.equal(hasUpdateButton(tree), false);
  assert.match(text(tree), /缺少官方插件更新接口。请升级 DSH/);
  assert.equal(pinnedOf(tree).props.open, true);
});

test('指定版本安装：版本规格校验与卡片复制动作，剪贴板失败时保留手动复制', async () => {
  const { module } = boot();
  assert.equal(module.pinnedInstallSpec('v26.10.17'), PACKAGE_NAME + '@26.10.17');
  assert.equal(module.pinnedInstallSpec('27.1.1-rc.1+build.2'), `${PACKAGE_NAME}@27.1.1-rc.1+build.2`);
  for (const value of [undefined, 'latest', '^26.10.17', '26.10.17.1', 'https://example.com/pkg.tgz', '26.10.17 --force']) assert.equal(module.pinnedInstallSpec(value), undefined);
  for (const clipboard of [{ writeText: async value => { assert.equal(value, PACKAGE_NAME + '@26.10.12'); } }, undefined]) {
    const update = updateModel({ manager: { phase: 'unsupported' } }).update;
    // 卡片自身有 12 个 useState（含 web/api/selection 三份设置快照），之后是 useUpdater 的快照与提示
    const states = new Array(12);
    states.push(update, undefined);
    let index = 0;
    const react = { ...React, useState: initial => {
      const slot = index++;
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial;
      return [states[slot], value => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }];
    } };
    const { cards } = boot({ react, clipboard });
    const view = () => { index = 0; return render(cards[0].component(cards[0].spec.inject())); };
    await buttonByLabel(view(), '复制包名和版本').props.onClick();
    assert.match(text(view()), clipboard ? /已复制/ : /手动复制/);
  }
});

const tabs = (tree) => collect(tree, (node) => node.props?.role === 'tab');
const panels = (tree) => collect(tree, (node) => node.props?.role === 'tabpanel');
const chips = (tree) => collect(tree, (node) => node.props?.className === 'dsm-tv-chip');
const chipOf = (tree, label) => chips(tree).find((node) => collectText(node).join('').includes(label));
const tabMark = (tree, label) => {
  const target = tabs(tree).find((node) => collectText(node).join('') === label);
  return collect(target, (node) => node.props?.className === 'dsm-tv-mark')[0]?.props['data-tone'];
};

test('页签：四个面板都渲染、只显示当前页；未知页签退回 API Key', () => {
  const { module, t } = boot();
  const tree = (tab) => render(module.renderCard({ ...updateModel(), tab }, { selectTab: noop }, t));
  assert.deepEqual(tabs(tree('keys')).map((node) => collectText(node).join('')), ['API Key', '网页搜索', '搜索接口', '插件']);
  assert.deepEqual(panels(tree('server')).map((node) => [node.props.id, node.props.hidden]), [
    ['dsm-tv-panel-keys', true],
    ['dsm-tv-panel-web', true],
    ['dsm-tv-panel-server', false],
    ['dsm-tv-panel-plugin', true],
  ]);
  assert.equal(panels(tree('nowhere'))[0].props.hidden, false);
  assert.equal(tabs(tree('web'))[1].props['aria-selected'], true);
});

test('页签归属：插件页放更新与清除，API Key 页放申请链接', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(updateModel(), { selectTab: noop }, t));
  const panel = (id) => text(panels(tree).find((node) => node.props.id === `dsm-tv-panel-${id}`));
  assert.match(panel('keys'), /app\.tavily\.com/);
  assert.match(panel('web'), /网页搜索接入/);
  assert.match(panel('server'), /测试搜索/);
  assert.match(panel('plugin'), /插件更新/);
  assert.match(panel('plugin'), /清除插件数据/);
});

test('头部状态：汇总 key、接入、接口与版本，点击跳到对应页签', () => {
  const { module, t } = boot();
  const selected = [];
  const tree = render(module.renderCard(updateModel(), { selectTab: (id) => selected.push(id) }, t));
  assert.equal(chipOf(tree, 'API Key').props['data-tone'], 'ok');
  assert.match(text(chipOf(tree, 'API Key')), /1 个/);
  assert.match(text(chipOf(tree, '网页搜索')), /已接入/);
  assert.match(text(chipOf(tree, '搜索接口')), /运行中/);
  assert.match(text(chipOf(tree, 'v26.10.11')), /有新版本/);
  for (const node of chips(tree)) node.props.onClick();
  assert.deepEqual(selected, ['keys', 'web', 'server', 'plugin']);
});

test('页签提醒：只标需要处理的状态，刚更新成功后不再提醒', () => {
  const { module, t } = boot();
  const healthy = readyModel({ update: { ...updateModel().update, version: { phase: 'ready', currentVersion: '26.10.12', latestVersion: '26.10.12', updateAvailable: false } } });
  let tree = render(module.renderCard(healthy, { selectTab: noop }, t));
  assert.deepEqual(['API Key', '网页搜索', '搜索接口', '插件'].map((label) => tabMark(tree, label)), [undefined, undefined, undefined, undefined]);

  tree = render(module.renderCard(updateModel(), { selectTab: noop }, t));
  assert.equal(tabMark(tree, '插件'), 'accent');

  const updated = updateModel();
  updated.update = { ...updated.update, operation: { state: 'succeeded', installedVersion: '26.10.12' } };
  tree = render(module.renderCard(updated, { selectTab: noop }, t));
  assert.equal(tabMark(tree, '插件'), undefined);
  assert.doesNotMatch(text(chipOf(tree, 'v26.10.11')), /有新版本/);

  const broken = readyModel({
    keys: { phase: 'ready', slots: slots([]) },
    web: { ...WIRED_WEB, baseURL: '' },
    status: { ...readyModel().status, server: { state: 'conflict', reason: '' } },
  });
  tree = render(module.renderCard(broken, { selectTab: noop }, t));
  assert.equal(tabMark(tree, 'API Key'), 'warn');
  assert.equal(tabMark(tree, '网页搜索'), 'warn');
  assert.equal(tabMark(tree, '搜索接口'), 'error');
  assert.equal(chipOf(tree, '搜索接口').props['data-tone'], 'error');
});

test('接入状态：头部与区块徽标说法一致，表单未就绪时头部不下结论', () => {
  const { module, t } = boot();
  const badgeText = (tree) => collectText(collect(panels(tree).find((node) => node.props.id === 'dsm-tv-panel-web'), (node) => /dsm-tv-badge/.test(node.props?.className ?? ''))).join('');
  for (const [web, expected] of [[WIRED_WEB, '已接入'], [{ ...WIRED_WEB, baseURL: '' }, '未接入'], [{ ...WIRED_WEB, apiKeyEnv: 'DEEPSEEK_API_KEY' }, '待修复']]) {
    const tree = render(module.renderCard(readyModel({ web }), { selectTab: noop }, t));
    assert.equal(badgeText(tree), expected);
    assert.match(text(chipOf(tree, '网页搜索')), new RegExp(expected));
  }
  const loading = render(module.renderCard(readyModel({ web: { phase: 'loading' } }), { selectTab: noop }, t));
  assert.equal(chipOf(loading, '网页搜索'), undefined);
});

test('主按钮用宿主主按钮令牌，文字不用与底色同值的 brand-primary-invert', () => {
  assert.match(SOURCE, /\.dsm-tv-btn-primary\{[^}]*color:var\(--dsw-alias-label-primary-foreground/);
  assert.doesNotMatch(SOURCE, /color:var\(--dsw-alias-brand-primary-invert/);
});

/** 「清除插件数据」区块（没有时返回 undefined）。 */
function purgeSectionOf(tree) {
  return collect(tree, (node) => node.props?.className === 'dsm-tv-section').find((node) =>
    collectText(node).includes('清除插件数据'),
  );
}

test('清除插件数据：有可删的 key 或接口正指向本插件时显示危险色按钮；都没有时整块不出现', () => {
  const { module, t } = boot();
  const calls = [];
  const spy = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });
  const tree = render(module.renderCard(readyModel(), spy, t));
  const section = purgeSectionOf(tree);
  assert.ok(section, '已配 key 且已接入时应显示');
  const purge = buttonByLabel(section, '清除插件数据');
  assert.match(purge.props.className, /dsm-tv-btn-danger/);
  assert.match(collectText(section).join('|'), /卸载前可在这里删除/);
  purge.props.onClick();
  assert.deepEqual(calls, [['askPurge']]);

  // 没有 key、网页搜索也没指向本插件：没东西可清。
  const nothing = render(
    module.renderCard(
      readyModel({ keys: { phase: 'ready', slots: slots([]) }, web: { phase: 'ready', baseURL: '', overridden: false, writable: true } }),
      actions,
      t,
    ),
  );
  assert.equal(purgeSectionOf(nothing), undefined);

  // 只有接口指向本插件（没 key）也要显示：卸载后网页搜索会连不上。
  const webOnly = render(module.renderCard(readyModel({ keys: { phase: 'ready', slots: slots([]) } }), actions, t));
  assert.ok(purgeSectionOf(webOnly));
});

test('清除插件数据二次确认：列出要删的 key 数与接口恢复，确认时带上目标', () => {
  const { module, t } = boot();
  const calls = [];
  const spy = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });
  const model = readyModel({
    keys: { phase: 'ready', slots: slots(['aaaa', { writable: false, source: 'env' }, 'cccc']) },
    confirmPurge: true,
  });
  const section = purgeSectionOf(render(module.renderCard(model, spy, t)));
  const text = collectText(section).join('|');
  assert.match(text, /清除插件数据？/);
  assert.match(text, /删除 2 个 Tavily API Key/, '只读来源的 key 不算在内');
  assert.match(text, /撤销本插件的网页搜索接入/);
  buttonByLabel(section, '确认清除').props.onClick();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'purge');
  const targets = calls[0][1];
  assert.deepEqual(targets.refs, ['TAVILY_API_KEY', 'TAVILY_API_KEY_3']);
  assert.equal(targets.readOnly, 1);
  assert.deepEqual(targets.owned.messages, { fields: LEGACY_FIELDS, web: true, webKeyRef: true });
  assert.deepEqual(targets.owned.api, { fields: LEGACY_FIELDS, web: false, webKeyRef: false });
});

test('purgePluginData：逐个删 key、单个失败不打断，接口指向本插件时恢复默认', async () => {
  const { module } = boot();
  const unset = [];
  const webCalls = [];
  const api = {
    unsetKey: async (ref) => {
      unset.push(ref);
      return ref === 'TAVILY_API_KEY_2' ? { ok: false, error: { message: 'locked' } } : { ok: true, value: true };
    },
    webForm: { unset: async (key) => (webCalls.push(key), true) },
  };
  const ownedOf = (messages, searchApi = { web: false, webKeyRef: false }, extra = {}) => ({
    messages,
    api: searchApi,
    any: messages.web || messages.webKeyRef || searchApi.web || searchApi.webKeyRef,
    deletePlaceholder: messages.webKeyRef || searchApi.webKeyRef,
    restoreFetch: false,
    ...extra,
  });
  const result = await module.purgePluginData({
    api,
    targets: {
      refs: ['TAVILY_API_KEY', 'TAVILY_API_KEY_2', 'TAVILY_API_KEY_3'],
      readOnly: 0,
      owned: ownedOf({ web: true, webKeyRef: false }),
      selection: MESSAGES_SELECTION,
    },
  });
  assert.deepEqual(unset, ['TAVILY_API_KEY', 'TAVILY_API_KEY_2', 'TAVILY_API_KEY_3'], '一个失败后仍继续删后面的');
  assert.deepEqual(result.removed, ['TAVILY_API_KEY', 'TAVILY_API_KEY_3']);
  assert.deepEqual(result.failed, [{ ref: 'TAVILY_API_KEY_2', reason: 'locked' }]);
  assert.equal(result.restored, true);
  assert.deepEqual(webCalls, ['baseURL']);

  // 接口没指向本插件：不碰网页搜索设置。
  webCalls.length = 0;
  const keysOnly = await module.purgePluginData({
    api,
    targets: { refs: [], readOnly: 0, owned: ownedOf({ web: false, webKeyRef: false }), selection: MESSAGES_SELECTION },
  });
  assert.equal(keysOnly.restored, false);
  assert.deepEqual(webCalls, []);

  // 凭据引用也是本插件写的：一并恢复，并删掉占位凭据。
  unset.length = 0;
  const both = await module.purgePluginData({
    api,
    targets: { refs: [], readOnly: 0, owned: ownedOf({ web: true, webKeyRef: true }), selection: MESSAGES_SELECTION },
  });
  assert.equal(both.restored, true);
  assert.deepEqual(webCalls, ['baseURL', 'apiKeyEnv']);
  assert.deepEqual(unset, [SHIM_REF]);
});

test('清除插件数据：清完后仍显示结果提示（引导去卸载），不再给按钮', () => {
  const { module, t } = boot();
  const nothingLeft = { keys: { phase: 'ready', slots: slots([]) }, web: { phase: 'ready', baseURL: '', overridden: false, writable: true } };
  const ok = render(module.renderCard(readyModel({ ...nothingLeft, purgeNotice: { kind: 'ok', text: '已删除 1 个 API Key。 现在可以去「插件」页卸载本插件。' } }), actions, t));
  const section = purgeSectionOf(ok);
  assert.ok(section, '清完之后仍要显示结果');
  assert.equal(buttonByLabel(section, '清除插件数据'), undefined, '没东西可清时不再给按钮');
  assert.match(collectText(section).join('|'), /去「插件」页卸载/);
});

// ---- DSH 0.2.1-rc.2：网页搜索页的提供方选择（`web` 命名空间）——新版 Search API / Messages 两套接入 ----

test('selectionModel：没下发 / 加载中 / 就绪，空串当没配', () => {
  const { module } = boot();
  assert.deepEqual(module.selectionModel(undefined), { phase: 'loading' });
  assert.deepEqual(module.selectionModel({ status: 'unavailable' }), { phase: 'unavailable' });
  assert.deepEqual(
    module.selectionModel({
      status: 'ready',
      value: { searchProvider: 'deepseek-search-api', fetchProvider: '' },
      base: SELECTION_BASE,
      user: { searchProvider: 'deepseek-search-api' },
      writable: false,
    }),
    { phase: 'ready', searchProvider: 'deepseek-search-api', fetchProvider: undefined, base: SELECTION_BASE, writable: false },
  );
});

test('webMode：按 searchProvider 区分新版 / 旧版 / 被别的插件占用', () => {
  const { module } = boot();
  assert.equal(module.webMode(undefined), 'messages');
  assert.equal(module.webMode({ phase: 'loading' }), 'messages');
  assert.equal(module.webMode(MESSAGES_SELECTION), 'messages');
  assert.equal(module.webMode({ ...MESSAGES_SELECTION, searchProvider: undefined }), 'messages');
  assert.equal(module.webMode(API_SELECTION), 'api');
  assert.equal(module.webMode({ ...API_SELECTION, searchProvider: 'brave' }), 'other');
});

test('新版开关打开且已接入：显示"已接入"与"恢复默认"，不提示绕过', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(readyModel({ api: WIRED_API, selection: API_WIRED_SELECTION }), actions, t));
  const text = collectText(tree).join('|');
  assert.match(text, /新版 Web 搜索 API/);
  assert.match(text, /已接入/);
  assert.doesNotMatch(text, /已被占用/);
  assert.ok(buttonByLabel(tree, '恢复默认'));
  assert.equal(buttonByLabel(tree, '接入网页搜索'), undefined);
  assert.match(text, /Search API 基础地址：\|http:\/\/127\.0\.0\.1:8787\/v1\/tools/);
});

test('新版开关打开但还没接入：给"接入网页搜索"，说明会改 Search API 基础地址并保留本地 HTTP 抓取', () => {
  const { module, t } = boot();
  const model = readyModel({ api: { phase: 'ready', baseURL: '', overridden: false, writable: true }, selection: API_SELECTION });
  const tree = render(module.renderCard(model, actions, t));
  const text = collectText(tree).join('|');
  assert.match(text, /未接入/);
  assert.ok(buttonByLabel(tree, '接入网页搜索'));
  assert.match(text, /Search API 基础地址改为 http:\/\/127\.0\.0\.1:8787\/v1\/tools/);
  assert.match(text, /网页抓取保持本地 HTTP 抓取/);
});

test('新版开关打开、抓取提供方还是 deepseek-fetch-api：标"待修复"并说明抓取会被转给本插件', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(readyModel({ api: WIRED_API, selection: API_SELECTION }), actions, t));
  const text = collectText(tree).join('|');
  assert.match(text, /待修复/);
  assert.match(text, /抓取请求会被送到本插件/);
  assert.ok(buttonByLabel(tree, '修复接入'));
});

test('新版接入只改了基础地址、仍读 DEEPSEEK_API_KEY / 占位凭据为空：标"待修复"', () => {
  const { module, t } = boot();
  const legacy = render(
    module.renderCard(
      readyModel({
        api: { ...WIRED_API, apiKeyEnv: 'DEEPSEEK_API_KEY', keyRefOverridden: false, keyConfigured: false },
        selection: API_WIRED_SELECTION,
      }),
      actions,
      t,
    ),
  );
  assert.match(collectText(legacy).join('|'), /仍读凭据 DEEPSEEK_API_KEY/);
  const empty = render(
    module.renderCard(readyModel({ api: { ...WIRED_API, keyConfigured: false }, selection: API_WIRED_SELECTION }), actions, t),
  );
  assert.match(collectText(empty).join('|'), /占位凭据 DSH_TAVILY_SEARCH_PLACEHOLDER 是空的/);
});

test('新版搜索插件未加载：提示无法接入新版 API', () => {
  const { module, t } = boot();
  const tree = render(module.renderCard(readyModel({ api: { phase: 'unavailable' }, selection: API_SELECTION }), actions, t));
  assert.match(collectText(tree).join('|'), /新版搜索插件（web-deepseek-api）当前未加载/);
});

test('搜索提供方是别的插件：标"已被占用"，点名提供方并给接入按钮', () => {
  const { module, t } = boot();
  const calls = [];
  const spy = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });
  const selection = { ...API_SELECTION, searchProvider: 'brave', fetchProvider: 'http' };
  const tree = render(module.renderCard(readyModel({ selection }), spy, t));
  const text = collectText(tree).join('|');
  assert.match(text, /已被占用/);
  assert.match(text, /搜索提供方被设为 brave/);
  buttonByLabel(tree, '接入网页搜索').props.onClick();
  assert.deepEqual(calls, [['wire']]);
});

test('旧版 DSH（没有 web 命名空间）/ 选择仍在加载 / 选的就是 Messages：照旧显示"已接入"', () => {
  const { module, t } = boot();
  for (const selection of [
    undefined,
    { phase: 'unavailable' },
    { phase: 'loading' },
    MESSAGES_SELECTION,
    // 没配提供方时交给宿主自动挑，无从判断，不误报
    { ...MESSAGES_SELECTION, searchProvider: undefined },
  ]) {
    const text = collectText(render(module.renderCard(readyModel({ selection }), actions, t))).join('|');
    assert.match(text, /已接入/, JSON.stringify(selection));
    assert.doesNotMatch(text, /已被占用/);
    assert.match(text, /Messages 搜索（旧版）/);
  }
});

test('提供方选择只读：被别的插件占用时接入按钮禁用并提示只读', () => {
  const { module, t } = boot();
  const selection = { ...API_SELECTION, searchProvider: 'brave', fetchProvider: 'http', writable: false };
  const tree = render(module.renderCard(readyModel({ selection }), actions, t));
  assert.equal(buttonByLabel(tree, '接入网页搜索').props.disabled, true);
  assert.match(collectText(tree).join('|'), /设置为只读/);
});

test('卡片组件从 web 命名空间读选择：新版开关打开时渲染 Search API 一侧，rc.1 没有该命名空间时按 Messages 渲染', () => {
  const webSnapshot = {
    status: 'ready',
    value: { baseURL: ENDPOINT, apiKeyEnv: SHIM_REF },
    user: { baseURL: ENDPOINT, apiKeyEnv: SHIM_REF },
    writable: true,
  };
  const apiSnapshot = {
    status: 'ready',
    value: { baseURL: API_ENDPOINT, apiKeyEnv: SHIM_REF },
    user: { baseURL: API_ENDPOINT, apiKeyEnv: SHIM_REF },
    writable: true,
  };
  const selectionSnapshot = {
    status: 'ready',
    value: { searchProvider: 'deepseek-search-api', fetchProvider: 'http' },
    base: SELECTION_BASE,
    user: { searchProvider: 'deepseek-search-api' },
    writable: true,
  };
  const textOf = ({ cards }) => collectText(render(cards[0].component({ ...cards[0].spec.inject(), view: 'page' }))).join('|');
  const apiText = textOf(boot({ webSnapshot, apiSnapshot, selectionSnapshot }));
  assert.match(apiText, /新版 Web 搜索 API/);
  assert.match(apiText, /Search API 基础地址：\|http:\/\/127\.0\.0\.1:8787\/v1\/tools/);
  const legacy = textOf(boot({ webSnapshot }));
  assert.match(legacy, /Messages 搜索（旧版）/);
  assert.match(legacy, /网页搜索接入\|已接入/);
});

test('原生 Tavily 接入和恢复默认只修改搜索提供方', async () => {
  const { module, t } = boot();
  const calls = [];
  const api = { selectionForm: { mutate: async (ops) => (calls.push(ops), true) } };
  const selection = { ...API_SELECTION, fetchProvider: 'deepseek-fetch-api' };
  assert.equal(await module.wireWebSearch(api, { mode: 'native', selection }), true);
  const current = { ...selection, searchProvider: 'dsh-tavily-search' };
  const model = readyModel({
    status: { ...readyModel().status, nativeProvider: 'dsh-tavily-search', server: { state: 'conflict' } },
    selection: current,
  });
  const targets = module.purgeTargets(model, 'http://127.0.0.1:8787/v1', 'http://127.0.0.1:8787/v1/tools');
  assert.equal(targets.owned.restoreNative, true);
  assert.equal(targets.owned.restoreFetch, false);
  assert.equal(await module.restoreWebSearch(api, { restoreNative: true }, current), true);
  assert.deepEqual(calls, [
    [{ op: 'set', path: ['searchProvider'], value: 'dsh-tavily-search' }],
    [{ op: 'unset', path: ['searchProvider'] }],
  ]);
  const tree = render(module.renderCard(model, {}, t));
  assert.match(collectText(tree).join('|'), /已接入.*恢复默认/);
  assert.doesNotMatch(collectText(tree).join('|'), /端口被占用/);
});

test('selectionWireOps：新版要求 searchProvider=deepseek-search-api 并把抓取从 deepseek-fetch-api 改回本地 HTTP；旧版改回 Messages', () => {
  const { module } = boot();
  const wire = module.selectionWireOps;
  assert.deepEqual(wire({ selection: API_SELECTION, mode: 'api' }), [{ op: 'unset', path: ['fetchProvider'] }]);
  assert.deepEqual(wire({ selection: { ...API_SELECTION, searchProvider: 'brave' }, mode: 'api' }), [
    { op: 'set', path: ['searchProvider'], value: 'deepseek-search-api' },
    { op: 'unset', path: ['fetchProvider'] },
  ]);
  assert.deepEqual(wire({ selection: { ...API_SELECTION, fetchProvider: 'my-fetch' }, mode: 'api' }), [], '抓取不是开关配对写入的不碰');
  assert.deepEqual(wire({ selection: { ...API_SELECTION, base: {} }, mode: 'api' }), [
    { op: 'set', path: ['fetchProvider'], value: 'http' },
  ]);
  assert.deepEqual(wire({ selection: API_SELECTION, mode: 'messages' }), [
    { op: 'unset', path: ['searchProvider'] },
    { op: 'unset', path: ['fetchProvider'] },
  ]);
  assert.deepEqual(wire({ selection: { ...API_SELECTION, searchProvider: 'brave', fetchProvider: 'my-fetch' }, mode: 'messages' }), [
    { op: 'unset', path: ['searchProvider'] },
  ]);
  assert.deepEqual(wire({ selection: MESSAGES_SELECTION, mode: 'messages' }), []);
  assert.deepEqual(wire({ selection: { phase: 'unavailable' }, mode: 'api' }), []);
});

test('清除插件数据（新版接入）：撤销 Search API 覆盖，并把抓取提供方改回 deepseek-fetch-api', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    unsetKey: async (ref) => (calls.push(['unsetKey', ref]), { ok: true }),
    webForm: { mutate: async (ops) => (calls.push(['web-search-deepseek', ops]), true) },
    apiForm: { mutate: async (ops) => (calls.push(['web-deepseek-api', ops]), true) },
    selectionForm: { mutate: async (ops) => (calls.push(['web', ops]), true) },
  };
  const model = readyModel({
    keys: { phase: 'ready', slots: slots([]) },
    web: { phase: 'ready', baseURL: '', overridden: false, writable: true },
    api: WIRED_API,
    selection: API_WIRED_SELECTION,
  });
  const targets = module.purgeTargets(model, ENDPOINT, API_ENDPOINT);
  assert.equal(targets.refs.length, 0);
  assert.deepEqual(targets.owned.api, { fields: LEGACY_FIELDS, web: true, webKeyRef: true });
  assert.equal(targets.owned.restoreFetch, true);
  const result = await module.purgePluginData({ api, targets });
  assert.equal(result.restored, true);
  assert.deepEqual(calls, [
    ['web-deepseek-api', [{ op: 'unset', path: ['baseURL'] }, { op: 'unset', path: ['apiKeyEnv'] }]],
    ['web', [{ op: 'set', path: ['fetchProvider'], value: 'deepseek-fetch-api' }]],
    ['unsetKey', SHIM_REF],
  ]);
});

test('清除插件数据（DSH 0.3.0）：撤销 search* 覆盖', async () => {
  const { module } = boot();
  const calls = [];
  const api = {
    unsetKey: async (ref) => (calls.push(['unsetKey', ref]), { ok: true }),
    apiForm: { mutate: async (ops) => (calls.push(['web-deepseek-api', ops]), true) },
  };
  const model = readyModel({
    keys: { phase: 'ready', slots: slots([]) },
    web: { phase: 'ready', baseURL: '', overridden: false, writable: true },
    api: WIRED_API_03,
    selection: API_WIRED_SELECTION,
  });
  const targets = module.purgeTargets(model, ENDPOINT, API_ENDPOINT);
  assert.deepEqual(targets.owned.api, { fields: SEARCH_API_FIELDS, web: true, webKeyRef: true });
  const result = await module.purgePluginData({ api, targets });
  assert.equal(result.restored, true);
  assert.deepEqual(calls, [
    ['web-deepseek-api', [{ op: 'unset', path: ['searchBaseURL'] }, { op: 'unset', path: ['searchApiKeyEnv'] }]],
    ['unsetKey', SHIM_REF],
  ]);
});

test('恢复默认不碰提供方选择：本插件没有把标题以外的选择改掉时，不写 `web`', async () => {
  const { module } = boot();
  const selectionCalls = [];
  const selectionForm = new Proxy({}, { get: (_target, name) => (...args) => selectionCalls.push([name, ...args]) });
  const api = {
    unsetKey: async () => ({ ok: true }),
    webForm: { mutate: async () => true },
    selectionForm,
  };
  const owned = {
    messages: { web: true, webKeyRef: true },
    api: { web: false, webKeyRef: false },
    any: true,
    deletePlaceholder: true,
    restoreFetch: false,
  };
  await module.restoreWebSearch(api, owned, MESSAGES_SELECTION);
  await module.purgePluginData({ api, targets: { refs: ['TAVILY_API_KEY'], readOnly: 0, owned, selection: MESSAGES_SELECTION } });
  assert.deepEqual(selectionCalls, []);
});

test('详情页把面板提到 README 上方，规则只作用于本插件', () => {
  assert.ok(SOURCE.includes('[data-plugin-detail="@zhiqiangme/dsh-tavily-search"] section[data-plugin-config]{order:-1}'));
});

test('详情页首次挂载面板时回到顶部，同页重新挂载不打断滚动', () => {
  const { module, t } = boot();
  const attach = module.renderCard(readyModel(), actions, t).props.ref;
  const scroller = { scrollTop: 900, parentElement: null };
  const page = { parentElement: scroller };
  const card = { closest: (selector) => (selector === '[data-plugin-config]' ? page : null) };
  attach(card);
  assert.equal(scroller.scrollTop, 0);
  scroller.scrollTop = 300;
  attach(card);
  assert.equal(scroller.scrollTop, 300, '同一页内重新挂载不动滚动位置');
  attach(null);
  attach({ closest: () => null });
  assert.equal(scroller.scrollTop, 300, '卸载和配置页以外的挂载都不动滚动位置');
});

test('官方更新：宿主拒绝卸载运行中的本插件时说明原因、补回启用状态，并展开指定版本重装', async () => {
  const refusal = { from: '26.10.11', to: '26.10.12', step: 'remove', result: { application: 'failed', error: { code: 'bundle-in-use' } } };
  const variants = [['applied', undefined], ['failed', 'lock-timeout'], ['missing', 'setBundleEnabled unavailable'], ['enabled', undefined]];
  for (const [variant, expected] of variants) {
    const reselected = [];
    const h = updaterHarness({ manager: {
      listBundles: async () => ({ ok: true, value: [{ name: PACKAGE_NAME, version: '26.10.11', source: PACKAGE_NAME + '@26.10.11', availability: 'profile', updatable: true, enabled: variant === 'enabled' }] }),
      listVersions: async () => ({ ok: true, value: { status: 'listed', installed: '26.10.11', registry: 'https://registry.example/', versions: [{ version: '26.10.12', bundle: true, prerelease: false, tags: ['latest'] }] } }),
      updateBundle: async () => ({ ok: true, value: refusal }),
      ...(variant === 'missing' ? {} : {
        setBundleEnabled: async (...args) => {
          reselected.push(args);
          return { ok: true, value: variant === 'failed' ? { application: 'failed', error: { code: 'lock-timeout' } } : { application: 'applied' } };
        },
      }),
    } });
    await h.updater.check();
    await h.updater.startUpdate();
    const { operation } = h.updater.getSnapshot();
    assert.equal(operation.inUse, true, variant);
    assert.equal(operation.reselectFailure, expected, variant);
    assert.deepEqual(reselected, ['applied', 'failed'].includes(variant) ? [[PACKAGE_NAME, true]] : [], variant);
  }
});

test('插件更新 UI：卸载被拒时说明原因与补回失败，并展开先关闭组件的重装步骤', () => {
  const { module, t } = boot();
  const operation = { state: 'failed', inUse: true, failure: { message: 'bundle-in-use' } };
  const view = (overrides) => render(module.renderCard(updateModel(overrides), actions, t));
  const refused = view({ operation });
  assert.match(text(refused), /bundle-in-use/);
  assert.doesNotMatch(text(refused), /自动补回失败/);
  assert.equal(pinnedOf(refused).props.open, true);
  assert.match(collectText(pinnedOf(refused)).join(' '), /先关闭「Tavily 联网搜索」组件/);
  const lost = view({ operation: { ...operation, reselectFailure: 'lock-timeout' } });
  assert.match(text(lost), /自动补回失败：lock-timeout/);
});

test('API Key 额度展示：加载中、剩余额度与进度条、低额度预警、按量付费、单 Key 限额与刷新按钮', () => {
  const { module, t } = boot();
  const calls = [];
  const spy = new Proxy({}, { get: (_target, name) => (...args) => calls.push([name, ...args]) });

  const loading = render(
    module.renderCard(readyModel({ usage: { phase: 'loading', byRef: {} } }), spy, t),
  );
  assert.match(text(loading), /正在查询额度/);
  assert.equal(buttonByLabel(loading, '查询中…').props.disabled, true);

  const normal = render(
    module.renderCard(
      readyModel({
        usage: {
          phase: 'ready',
          byRef: {
            TAVILY_API_KEY: {
              ref: 'TAVILY_API_KEY',
              ok: true,
              remaining: 880,
              limit: 1000,
              usage: 120,
              exhausted: false,
              paygoActive: false,
              key: { usage: 120, limit: 500, remaining: 380 },
              account: { plan: 'Researcher', planUsage: 120, planLimit: 1000, planRemaining: 880, paygoUsage: 0, paygoLimit: null },
            },
          },
        },
      }),
      spy,
      t,
    ),
  );
  const normalText = text(normal);
  assert.match(normalText, /剩余 880/);
  assert.match(normalText, /Researcher · 套餐 120 \/ 1,000 · Key 上限 120 \/ 500/);
  assert.match(normalText, /额度缓存 10 分钟/);
  const fill = collect(normal, (node) => node.props?.className === 'dsm-tv-meter-fill')[0];
  assert.equal(fill.props['data-tone'], 'ok');
  assert.equal(fill.props.style.width, '88%');
  buttonByLabel(normal, '刷新额度').props.onClick();
  assert.deepEqual(calls, [['refreshUsage']]);

  // 剩余 <= 10% 标 warn
  const low = render(
    module.renderCard(
      readyModel({
        usage: {
          phase: 'ready',
          byRef: {
            TAVILY_API_KEY: {
              ref: 'TAVILY_API_KEY',
              ok: true,
              remaining: 80,
              limit: 1000,
              usage: 920,
              exhausted: false,
              paygoActive: false,
              key: { usage: 920, limit: null },
              account: { plan: 'Researcher', planUsage: 920, planLimit: 1000, paygoUsage: 0, paygoLimit: null },
            },
          },
        },
      }),
      actions,
      t,
    ),
  );
  assert.equal(collect(low, (node) => node.props?.className === 'dsm-tv-meter-fill')[0].props['data-tone'], 'warn');

  // 按量付费中
  const paygo = render(
    module.renderCard(
      readyModel({
        usage: {
          phase: 'ready',
          byRef: {
            TAVILY_API_KEY: {
              ref: 'TAVILY_API_KEY',
              ok: true,
              remaining: 0,
              limit: 4000,
              usage: 4000,
              exhausted: false,
              paygoActive: true,
              key: { usage: 4025, limit: null },
              account: { plan: 'Project', planUsage: 4000, planLimit: 4000, paygoUsage: 25, paygoLimit: 100 },
            },
          },
        },
      }),
      actions,
      t,
    ),
  );
  assert.match(text(paygo), /按量付费中/);
  assert.match(text(paygo), /按量 25 \/ 100/);
  assert.equal(collect(paygo, (node) => node.props?.className === 'dsm-tv-meter').length, 0);
});

test('API Key 额度异常与头部提醒：错误分类展示，仅全部不可用时升级提醒', () => {
  const { module, t } = boot();
  const mixed = render(
    module.renderCard(
      readyModel({
        keys: { phase: 'ready', slots: slots(['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee']) },
        usage: {
          phase: 'ready',
          byRef: {
            TAVILY_API_KEY: { ref: 'TAVILY_API_KEY', ok: true, remaining: 500, limit: 1000, usage: 500, exhausted: false, paygoActive: false, account: { plan: 'Researcher', planUsage: 500, planLimit: 1000 } },
            TAVILY_API_KEY_2: { ref: 'TAVILY_API_KEY_2', ok: false, code: 'invalid_key', reason: 'HTTP 401' },
            TAVILY_API_KEY_3: { ref: 'TAVILY_API_KEY_3', ok: false, code: 'forbidden', reason: 'HTTP 403' },
            TAVILY_API_KEY_4: { ref: 'TAVILY_API_KEY_4', ok: false, code: 'rate_limited', retryAfterSec: 45, reason: 'HTTP 429' },
            TAVILY_API_KEY_5: { ref: 'TAVILY_API_KEY_5', ok: false, code: 'unsupported', reason: 'HTTP 404' },
          },
        },
      }),
      actions,
      t,
    ),
  );
  const mixedText = text(mixed);
  assert.match(mixedText, /API Key 无效（HTTP 401）/);
  assert.match(mixedText, /API Key 已被禁用（HTTP 403）/);
  assert.match(mixedText, /约 45 秒后再试/);
  assert.match(mixedText, /当前端点不支持查询额度/);
  assert.match(mixedText, /同一 Tavily 账号下的多个 key 共享套餐额度/);
  assert.equal(chipOf(mixed, 'API Key').props['data-tone'], 'ok', '仍有可用 key 时不升级提醒');
  assert.equal(tabMark(mixed, 'API Key'), undefined);

  const allExhausted = render(
    module.renderCard(
      readyModel({
        usage: {
          phase: 'ready',
          byRef: {
            TAVILY_API_KEY: { ref: 'TAVILY_API_KEY', ok: true, remaining: 0, limit: 1000, usage: 1000, exhausted: true, paygoActive: false, account: { plan: 'Researcher', planUsage: 1000, planLimit: 1000 } },
          },
        },
      }),
      actions,
      t,
    ),
  );
  assert.match(text(allExhausted), /额度已用尽/);
  assert.equal(chipOf(allExhausted, 'API Key').props['data-tone'], 'warn');
  assert.equal(tabMark(allExhausted, 'API Key'), 'warn');

  const allInvalid = render(
    module.renderCard(
      readyModel({
        usage: {
          phase: 'ready',
          byRef: { TAVILY_API_KEY: { ref: 'TAVILY_API_KEY', ok: false, code: 'invalid_key', reason: 'HTTP 401' } },
        },
      }),
      actions,
      t,
    ),
  );
  assert.equal(chipOf(allInvalid, 'API Key').props['data-tone'], 'error');
  assert.equal(tabMark(allInvalid, 'API Key'), 'error');

  const routeError = render(
    module.renderCard(readyModel({ usage: { phase: 'error', byRef: {}, reason: 'HTTP 500' } }), actions, t),
  );
  assert.match(text(routeError), /查询额度失败：HTTP 500/);
});

test('打开卡片自动查额度：有 key 时走缓存自动请求 /usage，点刷新带 ?force=1，无 key 不请求', async () => {
  async function mountWithKeys(keySlots) {
    const requests = [];
    const fetcher = async (path) => {
      requests.push(path);
      if (path === '/plugins/dsh-tavily-search/status') {
        return { ok: true, status: 200, json: async () => ({ ok: true, endpoint: ENDPOINT, apiEndpoint: API_ENDPOINT, server: { state: 'listening', reason: '' } }) };
      }
      if (path === '/plugins/dsh-tavily-search/keys') {
        return { ok: true, status: 200, json: async () => ({ ok: true, keys: keySlots }) };
      }
      if (path.startsWith('/plugins/dsh-tavily-search/usage')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            checkedAt: '2026-12-09T00:00:00.000Z',
            keys: [
              {
                ref: 'TAVILY_API_KEY',
                tail: 'abcd',
                ok: true,
                remaining: path.includes('force=1') ? 875 : 880,
                limit: 1000,
                usage: path.includes('force=1') ? 125 : 120,
                exhausted: false,
                paygoActive: false,
                key: { usage: 120, limit: null },
                account: { plan: 'Researcher', planUsage: 120, planLimit: 1000, paygoUsage: 0, paygoLimit: null },
              },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, currentVersion: '26.12.7', latestVersion: '26.12.7', updateAvailable: false }) };
    };

    const states = [];
    const callbacks = [];
    const effects = [];
    let stateIdx = 0;
    let cbIdx = 0;
    let effectIdx = 0;
    const pendingEffects = [];
    const depsChanged = (prevDeps, nextDeps) =>
      !prevDeps || !nextDeps || prevDeps.length !== nextDeps.length || nextDeps.some((d, i) => !Object.is(d, prevDeps[i]));
    const react = {
      ...React,
      useState: (initial) => {
        const idx = stateIdx++;
        if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial;
        return [states[idx], (value) => { states[idx] = typeof value === 'function' ? value(states[idx]) : value; }];
      },
      useCallback: (fn, deps) => {
        const idx = cbIdx++;
        const prev = callbacks[idx];
        if (!prev || depsChanged(prev.deps, deps)) callbacks[idx] = { fn, deps };
        return callbacks[idx].fn;
      },
      useEffect: (fn, deps) => {
        const idx = effectIdx++;
        const prev = effects[idx];
        if (!prev || depsChanged(prev.deps, deps)) {
          effects[idx] = { deps, cleanup: prev?.cleanup };
          pendingEffects.push({ idx, fn });
        }
      },
    };

    const { cards } = boot({ react, fetchImpl: fetcher });
    const props = { ...cards[0].spec.inject(), view: 'page' };
    const step = async () => {
      stateIdx = 0;
      cbIdx = 0;
      effectIdx = 0;
      const tree = render(cards[0].component(props));
      for (const item of pendingEffects.splice(0)) {
        effects[item.idx].cleanup?.();
        effects[item.idx].cleanup = item.fn();
      }
      await flush();
      return tree;
    };

    // 第 1 轮触发 loadKeys；第 2 轮 keys 就绪后自动触发 loadUsage(false)；第 3 轮渲染拿到额度后的视图
    await step();
    await step();
    const tree = await step();
    return { requests, tree, step };
  }

  const withKey = await mountWithKeys(slots(['abcd']));
  assert.deepEqual(
    withKey.requests.filter((path) => path.includes('/usage')),
    ['/plugins/dsh-tavily-search/usage'],
  );
  assert.match(text(withKey.tree), /剩余 880/);

  await buttonByLabel(withKey.tree, '刷新额度').props.onClick();
  await flush();
  const refreshed = await withKey.step();
  assert.deepEqual(
    withKey.requests.filter((path) => path.includes('/usage')),
    ['/plugins/dsh-tavily-search/usage', '/plugins/dsh-tavily-search/usage?force=1'],
  );
  assert.match(text(refreshed), /剩余 875/);

  const withoutKey = await mountWithKeys(slots([]));
  assert.deepEqual(
    withoutKey.requests.filter((path) => path.includes('/usage')),
    [],
    '没有配置任何 key 时不请求 /usage',
  );
});
