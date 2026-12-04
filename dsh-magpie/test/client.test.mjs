import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveConfig } from '../lib/config.js';
import { planAutoRoute } from '../lib/auto-route.js';
import { PROVIDER_NAMES, normalizeDisplayName, sortModelIndexes as serverSort, withoutFreeLabel } from '../lib/names.js';
import { ModelManager } from '../lib/runtime.js';
import { clientHarness, button, choose, control, field, nodes } from '../fixtures/client.mjs';
import { fakeHost } from '../fixtures/host.mjs';

const view = (config = {}) => ({ ok: true, config: resolveConfig(config), revision: 'revision-one', providerNames: PROVIDER_NAMES, nativeProviders: ['magpie'], editable: true, keyConfigured: false, keyWritable: true });
const response = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const handles = (tree) => nodes(tree, (n) => n.props.className === 'model-drag');
const modelRows = (tree) => nodes(tree, (n) => n.props.className?.split(' ').includes('model'));
// 拖放事件替身：count 行、每行高 38、行距 2，指针落在第 slot 个空隙（0 为第一行之前，count 为最后一行之后）。
function dragEvent(slot = 0, count = 0) {
  const children = Array.from({ length: count }, (_v, i) => ({ offsetTop: i * 40, offsetHeight: 38 }));
  return {
    clientY: slot * 40 + 5, prevented: false,
    preventDefault() { this.prevented = true; },
    dataTransfer: { setData() {}, setDragImage() {} },
    currentTarget: { getBoundingClientRect: () => ({ top: 0 }), children, contains: () => false, closest: (selector) => selector === '.model-list' ? { children } : null },
  };
}
const list = (tree) => nodes(tree, (n) => n.props.className?.split(' ').includes('model-list'))[0];

test('联网搜索页切换原生提供方，测试关键词走已保存的网关，保留模型草稿', async () => {
  const webSearch = { available: true, editable: true, provider: 'dsh-tavily-search', id: 'dsh-magpie-search' };
  const calls = [];
  const client = clientHarness({ ...view(), webSearch }, async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    if (body.action === 'search-test') return response({ ok: true, result: { sources: [
      { url: 'https://example.test/one', title: '第一条', snippet: '第一段\n第二段' },
      { url: 'https://example.test/two', title: '第二条', snippet: '摘要二' },
    ], truncated: false } });
    return response({ ok: true, webSearch: { ...webSearch, provider: body.enabled ? webSearch.id : 'deepseek-search-api' } });
  });
  button(client.render(), '手动添加模型').props.onClick();
  client.tab('联网搜索');
  assert.equal(button(client.render(), '测试搜索').props.disabled, true);
  field(client.render(), '测试关键词').props.onChange({ target: { value: '  Magpie test  ' } });
  await button(client.render(), '测试搜索').props.onClick();
  const tree = client.render();
  assert.deepEqual(nodes(tree, (node) => node.type === 'a').map((node) => [node.props.href, node.children[0]]),
    [['https://example.test/one', '第一条'], ['https://example.test/two', '第二条']]);
  assert.ok(nodes(tree, (node) => node.children.includes('第一段\n第二段')).length);
  assert.ok(nodes(tree, (node) => node.children.includes('摘要二')).length);
  await button(client.render(), '使用 Magpie 搜索').props.onClick();
  await button(client.render(), '恢复默认搜索').props.onClick();
  assert.deepEqual(calls, [
    { action: 'search-test', query: 'Magpie test' },
    { action: 'search-select', enabled: true, previous: 'dsh-tavily-search' },
    { action: 'search-select', enabled: false, previous: 'dsh-magpie-search' },
  ]);
  assert.equal(client.states[1], true);
  assert.equal(client.states[0].config.models.length, 1);
});

test('联网搜索页展示原始文本答案及空结果，查询失败时清除上一条结果', async () => {
  let reply = response({ ok: true, result: { content: '代搜回答\n来源：https://example.test', sources: [] } });
  const client = clientHarness({ ...view() }, async () => reply);
  client.tab('联网搜索');
  field(client.render(), '测试关键词').props.onChange({ target: { value: 'test' } });
  const run = () => button(client.render(), '测试搜索').props.onClick();
  const texts = () => nodes(client.render(), (node) => node.props.className === 'search-result-text').flatMap((node) => node.children);
  await run();
  assert.deepEqual(texts(), ['代搜回答\n来源：https://example.test']);
  reply = response({ ok: true, result: { sources: [] } });
  await run();
  assert.ok(nodes(client.render(), (node) => node.children.includes('未找到结果。')).length);
  reply = response({ ok: false, reason: 'Magpie 离线' }, 400);
  await run();
  assert.equal(nodes(client.render(), (node) => node.props.className === 'search-results').length, 0);
});

test('联网搜索页显示密钥、数量和额度，可添加密钥并逐个确认移除', async () => {
  const calls = [];
  const ref = '0000000000000001';
  let keys = [{ ref, masked: 'tvly-…abcd', quota: { remaining: 904, limit: 1000, shared: true } }];
  const client = clientHarness({ ...view(), webSearch: { localKeyEntry: true } }, async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    if (body.action === 'search-key-list') return response({ ok: true, keys });
    if (body.action === 'search-key-add') {
      keys = [...keys, { ref: '0000000000000002', masked: 'tvly-…wxyz', quota: null }];
      return response({ ok: true, added: true });
    }
    keys = keys.filter((key) => key.ref !== body.ref);
    return response({ ok: true });
  });
  client.tab('联网搜索');
  await button(client.render(), '刷新密钥和额度').props.onClick();
  const matching = (text) => nodes(client.render(), (node) => node.children.includes(text));
  assert.ok(matching('已添加 1 个').length);
  assert.ok(matching('tvly-…abcd').length);
  assert.ok(matching(`剩余额度 904 / ${(1000).toLocaleString()}`).length);
  const input = field(client.render(), 'Tavily API Key');
  assert.equal(input.props.type, 'password');
  input.props.onChange({ target: { value: 'tvly-fixture' } });
  await button(client.render(), '添加 Tavily Key').props.onClick();
  assert.equal(field(client.render(), 'Tavily API Key').props.value, '');
  assert.ok(matching('已添加 2 个').length);
  assert.ok(matching('额度未知').length);
  const askRemove = () => control(client.render(), '移除密钥 tvly-…abcd？').props.onClick();
  askRemove();
  button(client.render(), '取消').props.onClick();
  assert.equal(button(client.render(), '确认移除'), undefined);
  askRemove();
  await button(client.render(), '确认移除').props.onClick();
  assert.equal(matching('tvly-…abcd').length, 0);
  assert.ok(matching('tvly-…wxyz').length);
  assert.ok(matching('已添加 1 个').length);
  assert.deepEqual(calls, [
    { action: 'search-key-list', fresh: true },
    { action: 'search-key-add', key: 'tvly-fixture' },
    { action: 'search-key-list', fresh: false },
    { action: 'search-key-remove', ref },
    { action: 'search-key-list', fresh: false },
  ]);
  assert.equal(client.states[1], false);
});

test('启动方式即时保存且保留模型草稿，打开按钮按已保存方式请求网页或窗口', async () => {
  const host = fakeHost({ models: [{ id: 'original-model' }] });
  const opened = [], installs = [];
  const backend = {
    describe: async () => ({ supported: true, installed: true, version: '0.1.4304' }),
    open: async (_path, options) => { opened.push(options.startMode); },
    install: (_path, options) => { installs.push(options.startMode); },
  };
  const manager = new ModelManager(host.ctx, host.own.options.config, { backend });
  const calls = [];
  const client = clientHarness({ ...await manager.describe(), editable: true }, async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    return response(await manager.handle(body));
  });
  assert.ok(button(client.render(), '打开 Magpie 页面'));
  await button(client.render(), '手动添加模型').props.onClick();
  client.tab('偏好');
  assert.equal(choose(client.render(), 'Magpie 启动方式', '网页').props['aria-checked'], true);
  await choose(client.render(), 'Magpie 启动方式', '托盘').props.onClick();
  assert.deepEqual(calls[0].patch, { startMode: 'tray' });
  assert.equal(host.own.options.config.startMode, 'tray');
  assert.equal(host.own.options.config.models.length, 1, '未保存的模型草稿不能被即时设置带入');
  assert.equal(client.states[0].config.models.length, 2);
  assert.equal(client.states[1], true);
  assert.deepEqual(opened, [], '切换设置不重启现有实例');
  await button(client.render(), '打开 Magpie 窗口').props.onClick();
  assert.deepEqual(opened, ['tray']);
  assert.equal(client.states[3].text, '已打开 Magpie 窗口。');
  await choose(client.render(), 'Magpie 启动方式', '网页').props.onClick();
  await button(client.render(), '打开 Magpie 页面').props.onClick();
  assert.deepEqual(opened, ['tray', 'web']);
  assert.equal(client.states[3].text, '已在默认浏览器打开 Magpie 网页。');
  await manager.handle({ action: 'backend-install' });
  assert.deepEqual(installs, ['web']);
});

function dragModel(client, from, to, after = false) {
  const count = modelRows(client.render()).length;
  handles(client.render())[from].props.onDragStart(dragEvent(0, count));
  list(client.render()).props.onDragOver(dragEvent(to + Number(after), count));
  list(client.render()).props.onDrop(dragEvent(to + Number(after), count));
}

test('客户端模块、两个卡片入口和中英字典符合宿主契约', () => {
  const client = clientHarness(view());
  assert.equal(client.registration.id, '@zhiqiangme/dsh-magpie');
  assert.deepEqual(client.cards.map((x) => [x.meta.name, x.meta.key]), [['plugins.bundle.config', '@zhiqiangme/dsh-magpie'], ['plugins.row.config', '@zhiqiangme/dsh-magpie#dsh-magpie']]);
  assert.deepEqual(Object.keys(client.module.zh), Object.keys(client.module.en));
  assert.ok(Object.values(client.module.zh).every((value) => typeof value === 'string'));
  assert.equal(client.styles.length, 1);
  // 贴底的保存栏保留底部圆角，圆角外侧用页面底色的外阴影盖住下面延续的卡片。
  assert.match(client.styles[0], /\.foot\[data-docked\]\{(?![^}]*border-radius)[^}]*border:1px solid[^}]*box-shadow:0 6px 0 6px var\(--dsw-alias-bg-base/);
  assert.ok(button(client.render(), '手动添加模型'));
  assert.ok(button(client.render(), '从 Magpie 同步'));
  assert.ok(button(client.render(), '按模型排序'));
  assert.ok(button(client.render(), '按供应商排序'));
  assert.equal(control(client.render(), '按模型分类').type, 'select');
  assert.equal(control(client.render(), '按供应商分类').type, 'select');
});

test('渠道页显示余额不足渠道，刷新与手动恢复即时生效且不覆盖模型草稿和版本号', async () => {
  const calls = [];
  const blocked = { id: 'qoder-cn', at: Date.parse('2026-11-16T12:00:00+08:00'), token: 'blocked-one' };
  const client = clientHarness({ ...view({ models: [{ id: 'qoder-cn/qmodel_latest', name: 'Qwen4-Max' }] }),
    channelStatus: { day: '2026-11-16', blocked: [blocked] } }, async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    return response({ ok: true, channelStatus: { day: '2026-11-16', blocked: body.action === 'channel-recover' ? [] : [blocked] },
      config: resolveConfig({ models: [] }), revision: 'do-not-adopt' });
  });
  field(client.render(), '显示名称').props.onChange({ target: { value: '尚未保存的模型名称' } });
  client.tab('渠道');
  let raw = JSON.stringify(client.render());
  assert.match(raw, /余额不足/); assert.match(raw, /北京时间每日 04:00/); assert.match(raw, /Qoder/);
  await control(client.render(), '恢复选择 Qoder').props.onClick();
  assert.deepEqual(calls[0], { action: 'channel-recover', provider: 'qoder-cn', token: 'blocked-one' });
  assert.match(JSON.stringify(client.render()), /当前没有因余额不足停用的渠道/);
  assert.equal(client.states[0].config.models[0].name, '尚未保存的模型名称');
  assert.equal(client.states[0].revision, 'revision-one');
  assert.equal(client.states[1], true);
  await button(client.render(), '刷新状态').props.onClick();
  assert.deepEqual(calls[1], { action: 'channel-status' });
  assert.ok(control(client.render(), '恢复选择 Qoder'));
  assert.equal(client.states[0].config.models.length, 1);
});

test('总开关与屏蔽选项集中在开关页，自动路由独立成页且默认不路由，模型页只留清单与筛选', () => {
  const client = clientHarness(view({ models: [{ id: 'a/one' }] }));
  for (const label of ['同步到 DSH', '自动路由模式', '模型上下文上限', '屏蔽小上下文模型', '屏蔽不支持图片的模型']) {
    assert.equal(control(client.render(), label), undefined, `${label} 不在模型页`);
  }
  client.tab('开关');
  assert.equal(control(client.render(), '同步到 DSH').props.checked, true, '同步到 DSH 默认开启');
  assert.equal(control(client.render(), '自动路由模式'), undefined, '自动路由已单拎成页，不再留在开关页');
  assert.equal(choose(client.render(), '模型上下文上限', '500K').props['aria-checked'], true);
  assert.equal(choose(client.render(), '屏蔽小上下文模型', '低于 500K').props['aria-checked'], true);
  assert.equal(control(client.render(), '屏蔽不支持图片的模型').props.checked, false, '新增图片屏蔽默认关闭');
  assert.equal(button(client.render(), '从 Magpie 同步'), undefined, '同步目录按钮仍留在模型页');
  client.tab('自动路由');
  assert.equal(choose(client.render(), '自动路由模式', '不路由').props['aria-checked'], true, '自动路由默认选择不路由');
  for (const option of ['不路由', '按渠道路由', '按模型路由', '全部路由']) {
    assert.ok(choose(client.render(), '自动路由模式', option), `自动路由页包含「${option}」选项`);
  }
});

test('每日重新获取模型开关位于偏好，改完立即保存并保留未保存草稿，显示后台完成状态', async () => {
  const calls = [];
  const client = clientHarness({ ...view({ models: [{ id: 'a/one' }] }), modelRefresh: { phase: 'completed' } }, async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    return response({ ...view({ dailyModels: false, models: [{ id: 'a/one' }] }), revision: 'next' });
  });
  field(client.render(), '显示名称').props.onChange({ target: { value: '未保存名称' } });
  client.tab('偏好');
  assert.match(JSON.stringify(client.render()), /今日已刷新并同步/);
  const toggle = control(client.render(), '每日重新获取模型并同步');
  assert.equal(toggle.props.checked, true);
  await toggle.props.onChange({ target: { checked: false } });
  assert.deepEqual(calls[0], { action: 'patch', patch: { dailyModels: false }, revision: 'revision-one' });
  assert.equal(client.states[0].config.models[0].name, '未保存名称');
  assert.equal(client.states[1], true);
});

test('开关和选项改完立即保存，只提交该项；未保存的连接设置与模型草稿保留，后续保存使用新版本号', async () => {
  const calls = [];
  let saved = resolveConfig({ models: [{ id: 'a/one' }] });
  const client = clientHarness(view(saved), async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    saved = resolveConfig(body.action === 'patch' ? { ...saved, ...body.patch } : body.config);
    return response({ ...view(saved), revision: `revision-${calls.length + 1}`, ...(body.patch?.syncEnabled !== undefined || body.action === 'save' ? { sync: { ok: true, count: 1 } } : {}) });
  });
  const toggle = (label) => control(client.render(), label);
  // 先在连接页留一份未保存的草稿。
  client.tab('连接');
  field(client.render(), 'Magpie 网关地址').props.onChange({ target: { value: 'http://127.0.0.1:4000' } });
  assert.equal(client.states[1], true);
  client.tab('偏好');
  assert.equal(toggle('退出 DSH 时关闭 Magpie').props.checked, false);
  assert.equal(toggle('退出 DSH 时关闭 Magpie').props.role, 'switch');
  await toggle('退出 DSH 时关闭 Magpie').props.onChange({ target: { checked: true } });
  assert.deepEqual(calls[0], { action: 'patch', patch: { closeOnExit: true }, revision: 'revision-one' });
  assert.equal(toggle('退出 DSH 时关闭 Magpie').props.checked, true);
  assert.equal(client.states[1], true, '草稿仍待保存');
  assert.equal(client.states[0].revision, 'revision-2');
  // 开机启动、自动轻量模式默认开启，关闭即保存。
  assert.equal(toggle('启动 DSH 时打开 Magpie').props.checked, true);
  await toggle('启动 DSH 时打开 Magpie').props.onChange({ target: { checked: false } });
  assert.deepEqual(calls[1].patch, { autoStart: false });
  assert.equal(toggle('自动开启轻量模式').props.checked, true);
  await toggle('自动开启轻量模式').props.onChange({ target: { checked: false } });
  assert.deepEqual(calls[2].patch, { autoLightweight: false });
  assert.equal(choose(client.render(), '侧边栏入口', '自动').props['aria-checked'], true);
  // 点当前选项不发请求。
  assert.equal(choose(client.render(), '侧边栏入口', '自动').props.onClick(), undefined);
  await choose(client.render(), '侧边栏入口', '显示').props.onClick();
  assert.deepEqual(calls[3].patch, { sidebarEntry: 'always' });
  assert.equal(choose(client.render(), '侧边栏入口', '显示').props['aria-checked'], true);
  client.tab('开关');
  await toggle('同步到 DSH').props.onChange({ target: { checked: true } });
  assert.deepEqual(calls[4].patch, { syncEnabled: true });
  // 保存并同步带上最新版本号和全部即时项，连接草稿一起提交。
  client.tab('连接');
  assert.equal(field(client.render(), 'Magpie 网关地址').props.value, 'http://127.0.0.1:4000', '草稿保留');
  await button(client.render(), '保存并同步').props.onClick();
  assert.equal(calls[5].action, 'save');
  assert.equal(calls[5].revision, 'revision-6');
  assert.equal(calls[5].config.baseURL, 'http://127.0.0.1:4000');
  assert.deepEqual([calls[5].config.closeOnExit, calls[5].config.autoStart, calls[5].config.autoLightweight, calls[5].config.sidebarEntry, calls[5].config.syncEnabled], [true, false, false, 'always', true]);
});

test('自动路由页支持不路由、按渠道路由、按模型路由与全部路由，即时保存并保留未保存草稿', async () => {
  const calls = [];
  let saved = resolveConfig({ syncEnabled: true, models: [
    { id: 'workbuddy/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'qoder-cn/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'trae-cn/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'workbuddy/deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    { id: 'qoder-cn/deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    { id: 'workbuddy/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    { id: 'qoder-cn/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    { id: 'zcode/disabled-model', name: 'Disabled', enabled: false },
  ] });
  const client = clientHarness(view(saved), async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    saved = resolveConfig({ ...saved, ...body.patch });
    return response({ ...view(saved), revision: `revision-${calls.length + 1}`, sync: { ok: true, count: 5 } });
  });
  // 先在模型页留下未保存草稿，验证自动路由页的即时保存不覆盖模型草稿。
  field(client.render(), '显示名称').props.onChange({ target: { value: '未保存草稿' } });
  const previewNames = () => nodes(client.render(), (n) => n.props.className === 'route-preview-name').map((n) => n.children[0]);
  const previewBadges = () => nodes(client.render(), (n) => n.props.className === 'route-preview-item')
    .map((item) => [nodes(item, (n) => n.props.className === 'route-preview-name')[0].children[0], nodes(item, (n) => n.props.className?.includes('badge'))[0].children[0]]);

  client.tab('自动路由');
  assert.equal(choose(client.render(), '自动路由模式', '不路由').props['aria-checked'], true);
  assert.equal(nodes(client.render(), (n) => n.props.className === 'route-preview')[0].props.open, true, 'DSH 模型分组预览默认展开');
  assert.equal(previewNames().length, 7, '不路由时 7 个已勾选模型全部单独使用');

  // 1) 按渠道路由：默认「排除渠道」；勾选 Trae 后 AB 自动路由、Trae 单独使用；未勾选模型的 ZCode 不出现在列表。
  await choose(client.render(), '自动路由模式', '按渠道路由').props.onClick();
  assert.deepEqual(calls[0], { action: 'patch', patch: { autoRouteMode: 'channel' }, revision: 'revision-one' });
  assert.equal(choose(client.render(), '渠道筛选方式', '排除渠道').props['aria-checked'], true, '按渠道路由默认排除');
  assert.equal(control(client.render(), 'ZCode'), undefined, '没有已勾选模型的渠道不干扰列表');
  await control(client.render(), 'Trae').props.onChange({ target: { checked: true } });
  assert.deepEqual(calls[1].patch, { autoRouteChannels: ['trae-cn'] });
  assert.deepEqual(previewBadges(), [
    ['DeepSeek V4.1 Flash', '自动路由'],
    ['DeepSeek-V4.1-Flash Trae', '单独使用'],
    ['DeepSeek-V4-Flash', '自动路由'],
    ['DeepSeek-V4-Pro', '自动路由'],
  ]);
  // 切换为选择渠道并勾选 WorkBuddy 和 Qoder，效果等价。
  await choose(client.render(), '渠道筛选方式', '选择渠道').props.onClick();
  await button(client.render(), '取消全选').props.onClick();
  await control(client.render(), 'WorkBuddy').props.onChange({ target: { checked: true } });
  await control(client.render(), 'Qoder').props.onChange({ target: { checked: true } });
  assert.deepEqual(calls.at(-1).patch, { autoRouteChannels: ['workbuddy', 'qoder-cn'] });
  assert.deepEqual(previewBadges(), [
    ['DeepSeek V4.1 Flash', '自动路由'],
    ['DeepSeek-V4.1-Flash Trae', '单独使用'],
    ['DeepSeek-V4-Flash', '自动路由'],
    ['DeepSeek-V4-Pro', '自动路由'],
  ]);

  // 2) 按模型路由：默认「排除模型」；直接勾选 DeepSeek V4.1 Flash 将其排除。
  // 还原第一个模型的草稿名称以便与示例一致。
  client.states[0].config.models[0].name = 'DeepSeek V4.1 Flash';
  await choose(client.render(), '自动路由模式', '按模型路由').props.onClick();
  assert.equal(choose(client.render(), '模型筛选方式', '排除模型').props['aria-checked'], true, '按模型路由默认排除');
  await control(client.render(), 'DeepSeek V4.1 Flash').props.onChange({ target: { checked: true } });
  assert.deepEqual(calls.at(-1).patch, { autoRouteModels: ['auto:deepseek-v4.1-flash'] });
  assert.deepEqual(previewBadges(), [
    ['DeepSeek-V4.1-Flash WorkBuddy', '单独使用'],
    ['DeepSeek-V4.1-Flash Qoder', '单独使用'],
    ['DeepSeek-V4.1-Flash Trae', '单独使用'],
    ['DeepSeek-V4-Flash', '自动路由'],
    ['DeepSeek-V4-Pro', '自动路由'],
  ]);
  // 搜索筛选模型列表并全选仅作用于可见模型。
  control(client.render(), '搜索已勾选模型或渠道').props.onChange({ target: { value: 'Pro' } });
  await button(client.render(), '全选').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteModels: ['auto:deepseek-v4.1-flash', 'auto:deepseek-v4-pro'] });

  // 3) 全部路由与草稿保留。
  client.states[0].config.models[0].name = '未保存草稿';
  await choose(client.render(), '自动路由模式', '全部路由').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteMode: 'all' });
  assert.equal(client.states[0].config.models[0].name, '未保存草稿', '自动路由即时保存不覆盖模型草稿');
  assert.equal(client.states[1], true);
});

test('自定义路由同时展示已勾选厂商与模型，每行默认路由且冲突时以不路由优先', async () => {
  const calls = [];
  // 分组 A（WorkBuddy）仅勾选一个 DeepSeek 模型；Qoder 与 Trae 勾选 DeepSeek 和 GLM。
  let saved = resolveConfig({ syncEnabled: true, models: [
    { id: 'workbuddy/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'qoder-cn/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'qoder-cn/glm-5.3', name: 'GLM-5.3' },
    { id: 'trae-cn/glm-5.3', name: 'GLM-5.3' },
    { id: 'zcode/disabled-model', name: 'Disabled', enabled: false },
  ] });
  const client = clientHarness(view(saved), async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    saved = resolveConfig({ ...saved, ...body.patch });
    return response({ ...view(saved), revision: `revision-${calls.length + 1}`, sync: { ok: true, count: 3 } });
  });
  field(client.render(), '显示名称').props.onChange({ target: { value: 'DeepSeek V4.1 Flash' } });
  const previewBadges = () => nodes(client.render(), (n) => n.props.className === 'route-preview-item')
    .map((item) => [nodes(item, (n) => n.props.className === 'route-preview-name')[0].children[0], nodes(item, (n) => n.props.className?.includes('badge'))[0].children[0]]);
  const conflictTexts = () => nodes(client.render(), (n) => n.props.className?.includes('route-conflict')).map((n) => n.children[0]);

  client.tab('自动路由');
  await choose(client.render(), '自动路由模式', '自定义路由').props.onClick();
  assert.deepEqual(calls[0], { action: 'patch', patch: { autoRouteMode: 'custom' }, revision: 'revision-one' });
  assert.equal(control(client.render(), '厂商 ZCode'), undefined, '未勾选模型的厂商不出现');

  // 默认全部选择「路由」
  for (const aria of ['厂商 WorkBuddy', '厂商 Qoder', '厂商 Trae', '模型 DeepSeek V4.1 Flash', '模型 GLM-5.3']) {
    assert.equal(choose(client.render(), aria, '路由').props['aria-checked'], true, `${aria} 默认选择路由`);
  }
  assert.deepEqual(previewBadges(), [
    ['DeepSeek V4.1 Flash', '自动路由'],
    ['GLM-5.3', '自动路由'],
  ]);
  // 重复点击当前已选项不触发冗余请求
  const beforeNoop = calls.length;
  await choose(client.render(), '厂商 WorkBuddy', '路由').props.onClick();
  assert.equal(calls.length, beforeNoop);

  // 规则冲突：WorkBuddy 保持「路由」，下方将 DeepSeek 设为「不路由」→ WorkBuddy 实际不路由并显示提示
  await choose(client.render(), '模型 DeepSeek V4.1 Flash', '不路由').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteCustomModels: ['auto:deepseek-v4.1-flash'] });
  assert.equal(choose(client.render(), '厂商 WorkBuddy', '路由').props['aria-checked'], true, '厂商自身规则保持路由');
  assert.equal(choose(client.render(), '模型 DeepSeek V4.1 Flash', '不路由').props['aria-checked'], true);
  assert.deepEqual(conflictTexts(), [
    '1 / 2 个模型实际路由（其余受模型规则不路由）',
    '所含模型均设为不路由，实际不路由',
  ]);
  assert.deepEqual(previewBadges(), [
    ['DeepSeek-V4.1-Flash WorkBuddy', '单独使用'],
    ['DeepSeek-V4.1-Flash Qoder', '单独使用'],
    ['GLM-5.3', '自动路由'],
  ]);

  // 再将 Trae 设为「不路由」→ GLM-5.3 仅剩 Qoder 路由，Trae 的 GLM-5.3 单独使用
  await choose(client.render(), '厂商 Trae', '不路由').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteCustomChannels: ['trae-cn'] });
  assert.ok(conflictTexts().includes('1 / 2 个出口实际路由'));
  assert.deepEqual(previewBadges(), [
    ['DeepSeek-V4.1-Flash WorkBuddy', '单独使用'],
    ['DeepSeek-V4.1-Flash Qoder', '单独使用'],
    ['GLM-5.3', '自动路由'],
    ['GLM-5.3 Trae', '单独使用'],
  ]);

  // 前端 planAutoRoutePreview 与服务端 planAutoRoute 在自定义模式下结果一致
  const serverPlan = planAutoRoute(saved);
  const preview = client.module.planAutoRoutePreview(saved, PROVIDER_NAMES);
  assert.deepEqual(preview.entries.map((e) => e.id), serverPlan.entries.map((e) => e.id));
  assert.equal(preview.routedCount, serverPlan.routes.size);
  assert.equal(preview.directCount, serverPlan.direct.size);

  // 未知新渠道与 MiniMax Code 不进自动路由时，前端预览同样在末尾标记供应商，与服务端一致。
  const customPreview = client.module.planAutoRoutePreview(resolveConfig({
    syncEnabled: true, autoRouteMode: 'custom',
    autoRouteCustomChannels: ['minimax-code', 'new-relay'],
    models: [
      { id: 'workbuddy/minimax-m4', name: 'MiniMax-M4' },
      { id: 'minimax-code/m4', name: 'M4' },
      { id: 'new-relay/glm-5.3', name: 'GLM-5.3' },
      { id: 'workbuddy/glm-5.3', name: 'GLM-5.3' },
    ],
  }), PROVIDER_NAMES);
  assert.deepEqual(customPreview.entries.map(({ id, name, routed }) => [id, name, routed]), [
    ['auto:minimax-m4', 'MiniMax-M4', true],
    ['minimax-code/m4', 'MiniMax-M4 MiniMax Code', false],
    ['new-relay/glm-5.3', 'GLM-5.3 New-Relay', false],
    ['auto:glm-5.3', 'GLM-5.3', true],
  ]);

  const dialog = () => nodes(client.render(), (n) => n.props.role === 'alertdialog')[0];
  const dialogTitle = () => nodes(dialog(), (n) => n.type === 'h4')[0]?.children[0];

  // 厂商全部不路由：先弹出二次确认，点取消不提交，点确认才提交并同步
  const callsBeforeChannelsDirect = calls.length;
  control(client.render(), '厂商全部不路由').props.onClick();
  assert.equal(calls.length, callsBeforeChannelsDirect, '点击全部不路由未确认前不立即提交');
  assert.equal(dialogTitle(), '确认将所有厂商设为不路由？');
  button(dialog(), '取消').props.onClick();
  assert.equal(dialog(), undefined, '取消后关闭弹窗');
  assert.equal(calls.length, callsBeforeChannelsDirect);

  control(client.render(), '厂商全部不路由').props.onClick();
  await button(dialog(), '确认全部不路由').props.onClick();
  assert.equal(dialog(), undefined);
  assert.deepEqual(calls.at(-1).patch, { autoRouteCustomChannels: ['trae-cn', 'qoder-cn', 'workbuddy'] });
  assert.ok(conflictTexts().includes('所属厂商均设为不路由，实际不路由'));
  assert.equal(previewBadges().every(([, badge]) => badge === '单独使用'), true);

  // 恢复厂商全部路由与模型全部路由（搜索筛选时仅作用于可见模型），均需弹窗二次确认
  control(client.render(), '厂商全部路由').props.onClick();
  assert.equal(dialogTitle(), '确认将所有厂商设为路由？');
  await button(dialog(), '确认全部路由').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteCustomChannels: [] });

  control(client.render(), '搜索已勾选模型或渠道').props.onChange({ target: { value: 'GLM' } });
  control(client.render(), '模型全部不路由').props.onClick();
  assert.equal(dialogTitle(), '确认将筛选出的 1 个模型设为不路由？');
  await button(dialog(), '确认全部不路由').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteCustomModels: ['auto:deepseek-v4.1-flash', 'auto:glm-5.3'] });

  control(client.render(), '模型全部路由').props.onClick();
  assert.equal(dialogTitle(), '确认将筛选出的 1 个模型设为路由？');
  await button(dialog(), '确认全部路由').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteCustomModels: ['auto:deepseek-v4.1-flash'] }, '带搜索条件时仅恢复匹配模型');

  control(client.render(), '搜索已勾选模型或渠道').props.onChange({ target: { value: '' } });
  control(client.render(), '模型全部路由').props.onClick();
  assert.equal(dialogTitle(), '确认将所有模型设为路由？');
  await button(dialog(), '确认全部路由').props.onClick();
  assert.deepEqual(calls.at(-1).patch, { autoRouteCustomModels: [] });
  assert.equal(client.states[1], true, '自定义路由即时保存不丢失模型页未保存状态');
});

test('前端同款模型分组与服务端 planAutoRoute 保持一致', () => {
  const client = clientHarness(view());
  const rows = [
    { id: 'qoder-cn/dfmodel', name: 'DeepSeek-Flash', enabled: true },
    { id: 'trae-cn/deepseek-v4.1-flash-max', name: 'DeepSeek-V4.1-Flash (Max)', enabled: true },
    { id: 'qwenwork/frontier-1', name: 'Qwen4-Max 预览版', enabled: true },
    { id: 'qoder-cn/qmodel_latest', name: 'Qwen4-Max-Preview', enabled: true },
    { id: 'qoder-cn/qmodel_stable', name: 'Qwen4-Max', enabled: true },
    { id: 'trae-cn/Doubao-Seed-Evolving-auto-max', name: 'Seed-Evolving (Max)', enabled: true },
    { id: 'trae-cn/Doubao-Seed-Evolving', name: 'Seed-Evolving', enabled: true },
    { id: 'doubao-work/doubao-2.1-pro', name: '豆包 2.1 Pro', enabled: true },
    { id: 'trae-cn/Doubao-Seed-2.1-Pro', name: 'Seed-2.1-Pro-0915', enabled: true },
    { id: 'opencode-zen-free/longcat-2.5-free', name: 'LongCat 2.5 Free', enabled: true },
    { id: 'minimax-code/m4', name: 'M4', enabled: true },
    { id: 'minimax-code/m3.1-flash', name: 'M3.1-Flash', enabled: true },
    { id: 'opencode-zen-free/minimax-m3.1-flash-free', name: 'MiniMax M3.1 Flash Free', enabled: true },
    { id: 'workbuddy/xiaomi-mimo-v2.6-pro', name: 'Xiaomi MiMo-V2.6-Pro', enabled: true },
    { id: 'mimo-app/mimo-v2.6-pro', name: 'MiMo-V2.6-Pro', enabled: true },
    { id: 'workbuddy/hy4-flash-free', name: 'Hy4-Flash (Free)', enabled: true },
    { id: 'trae-cn/hy4-flash-max', name: 'Hy4-Flash (Max)', enabled: true },
    { id: 'workbuddy/disabled', name: 'Disabled', enabled: false },
  ];
  const server = planAutoRoute(resolveConfig({ autoRouteMode: 'all', models: rows }));
  const expected = server.entries.map((entry) => ({
    id: entry.id,
    name: withoutFreeLabel(normalizeDisplayName(entry.name)),
    members: server.routes.get(entry.id).map((m) => m.id),
  }));
  const actual = client.module.groupAutoRouteModels(rows).map((group) => ({
    id: group.id,
    name: group.name,
    members: group.members.map((m) => m.id),
  }));
  assert.deepEqual(actual, expected);
});

test('小上下文屏蔽支持不屏蔽、200K、400K 和 500K，边界与未知保留，切换即时保存且保留草稿', async () => {
  const calls = [];
  let saved = resolveConfig({ models: [
    { id: 'a/big', name: 'Big', contextWindow: 1000000 },
    { id: 'a/small', name: 'Small', contextWindow: 199999, enabled: false },
    { id: 'a/medium', name: 'Medium', contextWindow: 200000, enabled: false },
    { id: 'a/under400', name: 'Under400', contextWindow: 399999, enabled: false },
    { id: 'a/edge400', name: 'Edge400', contextWindow: 400000, enabled: false },
    { id: 'a/under500', name: 'Under500', contextWindow: 499999, enabled: false },
    { id: 'a/unknown', name: 'Unknown' },
    { id: 'a/edge', name: 'Edge', contextWindow: 500000 },
  ] });
  const client = clientHarness(view(saved), async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    saved = resolveConfig({ ...saved, ...body.patch });
    return response({ ...view(saved), revision: 'revision-two' });
  });
  const ids = () => nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title);
  assert.deepEqual(ids(), ['a/big', 'a/unknown', 'a/edge'], '低于 500K 隐藏，等于 500K 与未知保留');
  field(client.render(), '显示名称').props.onChange({ target: { value: '未保存名称' } });
  const pick = (label) => choose(client.render(), '屏蔽小上下文模型', label);
  client.tab('开关');
  assert.equal(pick('低于 500K').props['aria-checked'], true);
  await pick('低于 400K').props.onClick();
  assert.deepEqual(calls[0], { action: 'patch', patch: { hideSmallContext: true, smallContextLimit: 400000 }, revision: 'revision-one' });
  assert.equal(pick('低于 400K').props['aria-checked'], true);
  client.tab('模型');
  assert.deepEqual(ids(), ['a/big', 'a/unknown', 'a/edge', 'a/edge400', 'a/under500'], '400K 边界保留，399999 隐藏');
  client.tab('开关');
  await pick('低于 200K').props.onClick();
  assert.deepEqual(calls[1], { action: 'patch', patch: { hideSmallContext: true, smallContextLimit: 200000 }, revision: 'revision-two' });
  assert.equal(pick('低于 200K').props['aria-checked'], true);
  assert.equal(client.states[0].config.models[0].name, '未保存名称');
  assert.equal(saved.models[0].name, 'Big', '切换不保存模型草稿');
  assert.equal(client.states[1], true);
  client.tab('模型');
  assert.deepEqual(ids(), ['a/big', 'a/unknown', 'a/edge', 'a/medium', 'a/under400', 'a/edge400', 'a/under500'], '200K 边界保留，199999 隐藏');
  button(client.render(), '全选').props.onClick();
  assert.deepEqual(client.states[0].config.models.map((m) => m.enabled), [true, false, true, true, true, true, true, true], '批量勾选只影响可见模型');
  client.tab('开关');
  await pick('不屏蔽').props.onClick();
  assert.deepEqual(calls[2], { action: 'patch', patch: { hideSmallContext: false }, revision: 'revision-two' });
  client.tab('模型');
  assert.deepEqual(ids(), ['a/big', 'a/medium', 'a/under400', 'a/edge400', 'a/under500', 'a/unknown', 'a/edge', 'a/small'], '关闭后显示全部，未勾选的仍按置顶规则排后');
  client.tab('开关');
  await pick('低于 500K').props.onClick();
  assert.deepEqual(calls[3].patch, { hideSmallContext: true, smallContextLimit: 500000 });
  client.tab('模型');
  assert.deepEqual(ids(), ['a/big', 'a/unknown', 'a/edge']);
  const disabled = clientHarness(view({ hideSmallContext: false }));
  disabled.tab('开关');
  assert.equal(choose(disabled.render(), '屏蔽小上下文模型', '不屏蔽').props['aria-checked'], true, '旧配置关闭时显示不屏蔽');
});

test('图片屏蔽即时保存并保留草稿，可叠加上下文、搜索及供应商筛选，批量勾选只影响可见模型', async () => {
  const calls = [];
  let saved = resolveConfig({ hideSmallContext: false, models: [
    { id: 'codearts/text', name: 'Qwen4 Text', contextWindow: 1000000 },
    { id: 'codearts/large', name: 'Qwen4 Large', contextWindow: 1000000, input: ['text', 'image'], enabled: false },
    { id: 'codearts/small', name: 'Qwen4 Small', contextWindow: 128000, input: ['text', 'image'], enabled: false },
    { id: 'qwenwork/edge', name: 'Qwen4 Edge', contextWindow: 200000, input: ['text', 'image'], enabled: false },
    { id: 'codearts/unknown', name: 'Qwen4 Unknown', enabled: false },
  ] });
  const client = clientHarness(view(saved), async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    saved = resolveConfig({ ...saved, ...body.patch });
    return response({ ...view(saved), revision: `revision-${calls.length + 1}` });
  });
  const ids = () => nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title);
  const original = structuredClone(saved.models);
  assert.equal(ids().length, 5);
  field(client.render(), '显示名称').props.onChange({ target: { value: 'Qwen4 未保存草稿' } });
  client.tab('开关');
  await control(client.render(), '屏蔽不支持图片的模型').props.onChange({ target: { checked: true } });
  assert.deepEqual(calls[0], { action: 'patch', patch: { hideNonVision: true }, revision: 'revision-one' });
  assert.equal(control(client.render(), '屏蔽不支持图片的模型').props.checked, true);
  assert.deepEqual(saved.models, original, '即时开关不保存模型草稿或改变勾选');
  assert.equal(client.states[0].config.models[0].name, 'Qwen4 未保存草稿');
  assert.equal(client.states[1], true);
  client.tab('模型');
  assert.deepEqual(ids(), ['codearts/large', 'codearts/small', 'qwenwork/edge']);
  client.tab('开关');
  await choose(client.render(), '屏蔽小上下文模型', '低于 200K').props.onClick();
  client.tab('模型');
  assert.deepEqual(ids(), ['codearts/large', 'qwenwork/edge'], '图片与上下文屏蔽取交集');
  control(client.render(), '按供应商分类').props.onChange({ target: { value: 'codearts' } });
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'Large' } });
  assert.deepEqual(ids(), ['codearts/large']);
  button(client.render(), '全选').props.onClick();
  assert.deepEqual(client.states[0].config.models.map((m) => m.enabled), [true, true, false, false, false], '隐藏模型的勾选不变');
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: '' } });
  control(client.render(), '按供应商分类').props.onChange({ target: { value: '' } });
  client.tab('开关');
  await control(client.render(), '屏蔽不支持图片的模型').props.onChange({ target: { checked: false } });
  assert.deepEqual(calls[2].patch, { hideNonVision: false });
  client.tab('模型');
  assert.deepEqual(ids(), ['codearts/text', 'codearts/large', 'qwenwork/edge', 'codearts/unknown'], '关闭图片屏蔽后仍保留上下文屏蔽');
});

test('上下文徽标只显示取整档位，实际上下文值不变', () => {
  const cases = [
    [981504, '1M'], [983040, '1M'], [960000, '1M'], [900000, '1M'], [999999, '1M'],
    [100000, '100K'], [128000, '100K'], [131072, '100K'], [199999, '100K'],
    [200000, '200K'], [202752, '200K'], [256000, '200K'], [262144, '200K'], [299999, '200K'],
    [300000, '300K'], [327680, '300K'], [399999, '300K'],
    [524288, '500K'], [524300, '500K'], [899999, '800K'],
    [1000000, '1M'], [1048576, '1M'], [2000000, '2M'],
    [32768, '32K'], [65536, '64K'], [12345, '12K'],
  ];
  const client = clientHarness(view({ hideSmallContext: false, contextWindowLimit: 0, models: cases.map(([contextWindow], index) => ({
    id: `a/context-${index}`, name: 'Context', contextWindow,
  })) }));
  const badges = nodes(client.render(), (n) => n.props.className === 'badge' && /^[\d.]+[KM]$/.test(n.children[0]));
  assert.deepEqual(badges.map((n) => [Number(n.props.title), n.children[0]]), cases, '徽标按指定档位显示，悬停仍显示原始精确值');
  assert.deepEqual(client.states[0].config.models.map((m) => m.contextWindow), cases.map(([value]) => value), '只改展示，不改保存的上下文');
});

test('模型上下文上限支持预设档位与自定义输入，即时保存同步并保留草稿，模型徽标显示生效上限', async () => {
  const calls = [];
  let saved = resolveConfig({ hideSmallContext: false, models: [
    { id: 'codearts/big', name: 'Big', contextWindow: 1000000, input: ['text', 'image'] },
    { id: 'codearts/small', name: 'Small', contextWindow: 200000, input: ['text', 'image'] },
    { id: 'codearts/unknown', name: 'Unknown', input: ['text', 'image'] },
  ] });
  const client = clientHarness(view(saved), async (_url, options) => {
    const body = JSON.parse(options.body); calls.push(body);
    saved = resolveConfig({ ...saved, ...body.patch });
    return response({ ...view(saved), revision: `revision-${calls.length + 1}`, sync: { ok: true, count: 3 } });
  });
  const contextBadges = () => modelRows(client.render()).map((row) => {
    const badge = nodes(row, (n) => n.props.className === 'badge' && n.props.title)[0];
    return badge ? [badge.children[0], badge.props.title] : null;
  });
  // 默认 500K：1M 封顶为 500K 并悬停提示原始值，200K 与未知不变，详情保留原始值。
  assert.deepEqual(contextBadges(), [
    ['500K', '生效上限 500000（原始 1000000）'],
    ['200K', '200000'],
    null,
  ]);
  assert.equal(field(client.render(), '上下文窗口').props.value, 1000000);
  field(client.render(), '显示名称').props.onChange({ target: { value: '未保存草稿' } });

  client.tab('开关');
  const pick = (label) => choose(client.render(), '模型上下文上限', label);
  const customInput = () => control(client.render(), '自定义上下文上限');
  assert.equal(pick('500K').props['aria-checked'], true);
  assert.equal(customInput(), undefined);

  // 点击自定义直接在分段框内输入（单位 K），不再渲染下方独立输入行与应用按钮；点回当前 500K 取消不发请求。
  pick('自定义').props.onClick();
  assert.equal(pick('自定义'), undefined, '自定义按钮原地切换为输入框');
  assert.equal(button(client.render(), '应用'), undefined, '不再渲染下方应用按钮');
  assert.equal(nodes(client.render(), (n) => n.props.className === 'context-limit-custom').length, 0);
  const customBox = nodes(control(client.render(), '模型上下文上限'), (n) => n.props.className?.includes('seg-custom'))[0];
  assert.ok(customBox, '自定义输入框位于分段控件内');
  assert.equal(nodes(customBox, (n) => n.props.className === 'seg-unit')[0].children[0], 'K');
  assert.equal(customInput().props.value, '');
  assert.equal(customInput().props.placeholder, '500');
  assert.equal(customInput().props.autoFocus, true);
  pick('500K').props.onClick();
  assert.equal(calls.length, 0);
  assert.equal(customInput(), undefined);

  // 输入非法值标记无效且按回车不提交，失焦自动恢复原预设；输入 350（单位 K）按回车即时保存并同步。
  pick('自定义').props.onClick();
  customInput().props.onChange({ target: { value: '0' } });
  assert.equal(customInput().props['aria-invalid'], true);
  await customInput().props.onKeyDown({ key: 'Enter', preventDefault() {} });
  assert.equal(calls.length, 0);
  await customInput().props.onBlur({});
  assert.equal(calls.length, 0);
  assert.equal(customInput(), undefined, '失焦时非法输入恢复到已保存预设');

  pick('自定义').props.onClick();
  customInput().props.onChange({ target: { value: '350' } });
  await customInput().props.onKeyDown({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(calls[0], { action: 'patch', patch: { contextWindowLimit: 350000 }, revision: 'revision-one' });
  assert.equal(customInput().props.value, '350');
  assert.equal(customInput().props.autoFocus, false);
  assert.equal(client.states[0].config.models[0].name, '未保存草稿', '即时修改上下文上限保留模型草稿');
  assert.equal(client.states[1], true);

  // 修改为 400 后失焦同样即时保存；按 Escape 取消编辑恢复已保存值。
  customInput().props.onChange({ target: { value: '400' } });
  await customInput().props.onBlur({});
  assert.deepEqual(calls[1], { action: 'patch', patch: { contextWindowLimit: 400000 }, revision: 'revision-2' });
  assert.equal(customInput().props.value, '400');

  customInput().props.onChange({ target: { value: '300' } });
  let blurred = false;
  customInput().props.onKeyDown({ key: 'Escape', preventDefault() {}, currentTarget: { blur() { blurred = true; } } });
  assert.equal(blurred, true);
  assert.equal(customInput().props.value, '400');
  assert.equal(calls.length, 2);

  // 焦点直接切到同一分段控件的预设按钮时，blur 不先提交草稿。
  customInput().props.onChange({ target: { value: '320' } });
  const fakeButton = {};
  await customInput().props.onBlur({ relatedTarget: fakeButton, currentTarget: { closest: () => ({ contains: (target) => target === fakeButton }) } });
  assert.equal(calls.length, 2);

  client.tab('模型');
  assert.deepEqual(contextBadges(), [
    ['400K', '生效上限 400000（原始 1000000）'],
    ['200K', '200000'],
    null,
  ]);

  // 切到不限制后自动恢复原始 1M 徽标与自定义按钮。
  client.tab('开关');
  await pick('不限制').props.onClick();
  assert.deepEqual(calls[2], { action: 'patch', patch: { contextWindowLimit: 0 }, revision: 'revision-3' });
  assert.equal(pick('不限制').props['aria-checked'], true);
  assert.equal(customInput(), undefined);
  assert.ok(pick('自定义'));
  client.tab('模型');
  assert.deepEqual(contextBadges(), [
    ['1M', '1000000'],
    ['200K', '200000'],
    null,
  ]);
  assert.equal(client.states[0].config.models[0].contextWindow, 1000000);
});

test('自动更新开关在更新页即时保存，等待期间也能关闭，保留未保存草稿', async () => {
  const host = fakeHost({ models: [{ id: 'saved-model' }] });
  const operation = { id: 'auto', phase: 'checking', running: true, received: 0, total: 0 };
  const backend = { describe: async () => ({ supported: true, installed: true, version: '0.1.1', operation }), settings: () => ({ available: false }) };
  const manager = new ModelManager(host.ctx, {}, { env: {}, backend });
  const client = clientHarness(await manager.describe(), async (_url, options) => response(await manager.handle(JSON.parse(options.body))));
  assert.equal(button(client.render(), '打开 Magpie 页面').props.disabled, false);
  for (const phase of ['downloading', 'verifying', 'waiting-idle', 'waiting-status']) {
    Object.assign(operation, { phase, upgrading: true });
    assert.equal(button(client.render(), '打开 Magpie 页面').props.disabled, false);
  }
  operation.phase = 'installing';
  assert.equal(button(client.render(), 'Magpie正在升级').props.disabled, true);
  Object.assign(operation, { phase: 'waiting-idle', received: 12, total: 12 });
  client.tab('连接');
  field(client.render(), 'Magpie 网关地址').props.onChange({ target: { value: 'http://127.0.0.1:4000' } });
  client.tab('更新');
  const toggle = () => control(client.render(), '自动更新 Magpie 程序');
  assert.equal(toggle().props.checked, true);
  assert.equal(toggle().props.disabled, false);
  assert.match(JSON.stringify(client.render()), /等待所有对话空闲后升级/);
  assert.equal(button(client.render(), '检查更新').props.disabled, true);
  await toggle().props.onChange({ target: { checked: false } });
  assert.equal(host.own.options.config.autoUpdate, false);
  assert.equal(client.states[0].config.baseURL, 'http://127.0.0.1:4000');
  assert.equal(client.states[1], true);
  assert.deepEqual(host.own.options.config.models.map((m) => m.id), ['saved-model']);
  assert.equal(toggle().props.checked, false);
  for (const [phase, message] of [['waiting-status', '无法确认对话状态'], ['cooling-down', '发布未满 1 小时'], ['invalid-release-date', '无法确认版本发布时间'], ['cancelled', '自动升级已取消']]) {
    Object.assign(operation, { phase, running: phase === 'waiting-status', eligibleAt: Date.parse('2026-10-25T01:00:00Z') });
    assert.ok(JSON.stringify(client.render()).includes(message));
  }
  Object.assign(operation, { phase: 'updated', running: false, version: '0.1.2' });
  assert.equal(button(client.render(), '打开 Magpie 页面').props.disabled, false);
});

test('旧页面切换即时开关后仍拒绝保存，保留草稿和其它页面的新清单', async (t) => {
  for (const dirty of [false, true]) await t.test(dirty ? '有未保存草稿' : '未编辑旧清单', async () => {
    const host = fakeHost({ syncEnabled: false, autoRoute: false, models: [{ id: 'old-model' }] });
    const backend = { describe: async () => ({}), settings: () => ({ available: false }) };
    const manager = new ModelManager(host.ctx, host.own.options.config, { env: {}, backend });
    const initial = await manager.describe();
    const client = clientHarness(initial, async (_url, options) => {
      try { return response(await manager.handle(JSON.parse(options.body))); }
      catch (error) { return response({ ok: false, reason: error.message }, error.status ?? 400); }
    });
    if (dirty) {
      client.tab('连接');
      field(client.render(), 'Magpie 网关地址').props.onChange({ target: { value: 'http://127.0.0.1:4000' } });
      field(client.render(), '网关 Key').props.onChange({ target: { value: 'draft-key' } });
    }
    const draft = structuredClone(client.states[0].config);
    await manager.handle({ action: 'save', revision: initial.revision, config: { ...initial.config, models: [{ id: 'other-page-model' }] } });
    const latest = structuredClone(host.own.options.config);
    client.tab('偏好');
    await control(client.render(), '退出 DSH 时关闭 Magpie').props.onChange({ target: { checked: true } });
    assert.match(client.states[3]?.text ?? '', /其它页面/);
    assert.equal(client.states[0].revision, initial.revision, '不能把最新版本号套到旧草稿上');
    assert.deepEqual(client.states[0].config, draft);
    assert.equal(client.states[1], dirty);
    assert.equal(client.states[4], dirty ? 'draft-key' : '');
    assert.deepEqual(host.own.options.config, latest, '冲突时开关也不写入');
    await button(client.render(), '保存并同步').props.onClick();
    assert.match(client.states[3]?.text ?? '', /其它页面/);
    assert.deepEqual(client.states[0].config, draft);
    assert.deepEqual(host.own.options.config, latest);
    assert.equal(host.keys.size, 0);
  });
});

test('防止休眠直接写入 Magpie 设置；没有设置文件时禁用；打开 Magpie 界面按当前程序路径请求', async () => {
  const calls = [];
  const client = clientHarness({ ...view(), magpieSettings: { available: false }, backend: { supported: true, installed: true, version: '0.1.2' } }, async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    if (body.action === 'magpie-settings') return response({ ok: true, magpieSettings: { available: true, lightweight: true, keepAwake: body.keepAwake } });
    return response({ ok: true, backend: { supported: true, installed: true, version: '0.1.2' }, magpieSettings: { available: true, lightweight: true, keepAwake: 'off' } });
  });
  client.tab('偏好');
  assert.equal(choose(client.render(), '防止休眠', '开启').props.disabled, true);
  await button(client.render(), '打开 Magpie 页面').props.onClick();
  assert.deepEqual(calls[0], { action: 'backend-open', magpiePath: '' });
  assert.equal(client.states[3].text, '已在默认浏览器打开 Magpie 网页。');
  assert.equal(choose(client.render(), '防止休眠', '关闭').props['aria-checked'], true);
  await choose(client.render(), '防止休眠', '屏幕也常亮').props.onClick();
  assert.deepEqual(calls[1], { action: 'magpie-settings', keepAwake: 'display' });
  assert.equal(choose(client.render(), '防止休眠', '屏幕也常亮').props['aria-checked'], true);
  assert.equal(client.states[1], false, '不产生待保存改动');
});
test('添加、编辑、调整顺序、取消勾选、删除通过卡片实际事件更新待保存清单', () => {
  const client = clientHarness(view({ models: [{ id: 'first' }] }));
  button(client.render(), '手动添加模型').props.onClick();
  let tree = client.render();
  const ids = nodes(tree, (node) => node.type === 'input' && node.props.placeholder === 'provider/model-id');
  ids[1].props.onChange({ target: { value: 'manual/second' } });
  tree = client.render();
  dragModel(client, 1, 0);
  assert.equal(client.states[0].config.models[0].id, 'manual/second');
  button(client.render(), '取消全选').props.onClick();
  assert.ok(client.states[0].config.models.every((m) => m.enabled === false));
  // first 是已保存勾选，取消全选后仍在置顶区；第一个删除按钮属于 first。
  button(client.render(), '删除').props.onClick();
  assert.equal(client.states[0].config.models.length, 1);
  assert.equal(client.states[0].config.models[0].id, 'manual/second');
});

test('从 Magpie 同步立即提交并用已保存的全量结果替换草稿，重置筛选和展开', async () => {
  let posted;
  const client = clientHarness(view({ models: [{ id: 'workbuddy/old', name: '旧模型' }, { id: 'manual/a' }] }), async (_url, options) => {
    posted = JSON.parse(options.body);
    return response({ ...view({ syncEnabled: true, models: [{ id: 'new/b', name: '新增', enabled: false }, { id: 'manual/a', name: '上游新名称', enabled: true }] }), saved: true, sync: { ok: true, count: 1 } });
  });
  field(client.render(), '显示名称').props.onChange({ target: { value: '未保存名称' } });
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: '未保存名称' } });
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[0].props.onClick();
  control(client.render(), '按供应商分类').props.onChange({ target: { value: 'workbuddy' } });
  await button(client.render(), '从 Magpie 同步').props.onClick();
  assert.equal(posted.action, 'sync-catalog');
  assert.equal(posted.revision, 'revision-one');
  assert.equal(posted.config.models[0].name, '未保存名称');
  const list = client.states[0].config.models;
  assert.deepEqual(list.map((m) => m.id), ['new/b', 'manual/a']);
  assert.equal(list[1].name, '上游新名称');
  assert.equal(list[0].enabled, false, '同步新出现的模型不默认勾选');
  assert.equal(list[1].enabled, true, '已有模型保留勾选');
  assert.equal(client.states[1], false);
  assert.equal(client.states[5], '');
  assert.equal(control(client.render(), '按供应商分类').props.value, '', '全量同步后恢复全部供应商');
  assert.deepEqual([...client.states[6]], []);
  assert.match(client.states[3].text, /覆盖保存.*1/);
  assert.match(client.states[3].text, /本次导入新增 1 个模型/, '旧后端未返回统计时也能按完整清单判断，筛选和名称草稿不影响数量');
});

for (const scenario of [{ added: 0, ok: true }, { added: 2, ok: true }, { added: 1, ok: false }]) test(`同步提示本次${scenario.added ? `新增 ${scenario.added} 个模型` : '没有新模型'}，DSH ${scenario.ok ? '成功数量仍显示' : '失败仍显示错误原因'}`, async () => {
  const models = [{ id: 'p/a' }, { id: 'p/b' }];
  const client = clientHarness(view({ hideNonVision: true, models }), async () => response({
    ...view({ hideNonVision: true, models }), saved: true, catalogChanges: { added: scenario.added },
    sync: { ok: scenario.ok, count: 7, reason: 'DSH 暂时不可写' },
  }));
  assert.equal(modelRows(client.render()).length, 0, '所有模型被图片筛选隐藏');
  await button(client.render(), '从 Magpie 同步').props.onClick();
  const notice = client.states[3];
  assert.equal(notice.error, !scenario.ok);
  assert.ok(notice.text.includes(scenario.added ? `本次导入新增 ${scenario.added} 个模型` : '本次导入没有新模型'));
  assert.match(notice.text, scenario.ok ? /DSH 分组现有 7 个模型/ : /DSH 暂时不可写/);
});

test('已勾选模型稳定置顶，取消已保存项后保存才下移，新勾选撤销后回到原分组', async () => {
  let posted;
  const initial = view({ models: [{ id: 'a', enabled: false }, { id: 'b' }, { id: 'c' }, { id: 'd', enabled: false }] });
  const client = clientHarness(initial, async (_url, options) => {
    posted = JSON.parse(options.body);
    return response({ ...initial, config: resolveConfig(posted.config), revision: 'revision-two', sync: { ok: true, count: 1 } });
  });
  const labels = () => nodes(client.render(), (n) => n.props.className === 'model-select');
  const order = () => labels().map((n) => n.props.title).join('');
  const toggle = (id, checked) => labels().find((n) => n.props.title === id).children[0].props.onChange({ target: { checked } });

  assert.equal(order(), 'bcad', '已保存勾选在首次渲染时置顶');
  toggle('b', false);
  assert.equal(order(), 'bcad', '取消已保存项后、保存前不移动');
  toggle('d', true);
  assert.equal(order(), 'bcda', '新勾选立即置顶');
  toggle('d', false);
  assert.equal(order(), 'bcad', '未保存的新勾选撤销后回到未置顶区');
  await button(client.render(), '保存并同步').props.onClick();
  assert.deepEqual(posted.config.models.map((m) => [m.id, m.enabled]), [['a', false], ['b', false], ['c', true], ['d', false]]);
  assert.equal(order(), 'cabd', '保存后才取消 b 的置顶');
});

test('即时设置返回新快照后，待保存取消项仍保持置顶', async () => {
  let saved = resolveConfig({ models: [{ id: 'a', enabled: false }, { id: 'b' }, { id: 'c' }, { id: 'd', enabled: false }] });
  const client = clientHarness(view(saved), async (_url, options) => {
    const body = JSON.parse(options.body);
    saved = resolveConfig({ ...saved, ...body.patch });
    return response({ ...view(saved), revision: 'revision-two', sync: { ok: true, count: 2 } });
  });
  const labels = () => nodes(client.render(), (n) => n.props.className === 'model-select');
  const order = () => labels().map((n) => n.props.title).join('');
  labels().find((n) => n.props.title === 'b').children[0].props.onChange({ target: { checked: false } });
  assert.equal(order(), 'bcad');
  client.tab('开关');
  await control(client.render(), '同步到 DSH').props.onChange({ target: { checked: true } });
  client.tab('模型');
  assert.equal(order(), 'bcad', '已保存行对象重建也不能让取消项提前下移');
  assert.equal(labels().find((n) => n.props.title === 'b').children[0].props.checked, false);
  assert.equal(client.states[1], true, '模型勾选草稿仍未保存');
});

test('全量同步读取失败时保留未保存草稿、筛选和展开，DSH 更新失败明确显示', async () => {
  const client = clientHarness(view({ models: [{ id: 'draft' }] }), async () => response({ ok: false, reason: 'Magpie 返回 HTTP 503' }, 500));
  field(client.render(), '显示名称').props.onChange({ target: { value: '未保存' } });
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: '未保存' } });
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[0].props.onClick();
  await button(client.render(), '从 Magpie 同步').props.onClick();
  assert.equal(client.states[0].config.models[0].name, '未保存');
  assert.equal(client.states[1], true);
  assert.equal(client.states[5], '未保存');
  assert.deepEqual([...client.states[6]], [0]);
  assert.match(client.states[3].text, /503/);
  const failedSync = clientHarness(view(), async () => response({ ...view({ models: [{ id: 'fresh' }] }), saved: true, sync: { ok: false, reason: '服务未就绪' } }));
  await button(failedSync.render(), '从 Magpie 同步').props.onClick();
  assert.equal(failedSync.states[1], false);
  assert.equal(failedSync.states[0].config.models[0].id, 'fresh');
  assert.match(failedSync.states[3].text, /清单已保存.*服务未就绪/);
  assert.equal(failedSync.states[3].error, true);
});

test('思考档位输入保留未完成的逗号，保存包含所选模型与原始 ID', async () => {
  let posted;
  const initial = view({ syncEnabled: true, models: [{ id: 'group/preserve' }] });
  const client = clientHarness(initial, async (_url, options) => { posted = JSON.parse(options.body); return response({ ...initial, config: resolveConfig(posted.config), saved: true, sync: { ok: true, count: 1 } }); });
  field(client.render(), '思考档位（逗号分隔）').props.onChange({ target: { value: 'low,' } });
  assert.equal(field(client.render(), '思考档位（逗号分隔）').props.value, 'low,');
  field(client.render(), '思考档位（逗号分隔）').props.onChange({ target: { value: 'low, high' } });
  await button(client.render(), '保存并同步').props.onClick();
  assert.equal(posted.config.models[0].id, 'group/preserve');
  assert.deepEqual(posted.config.models[0].reasoningEfforts, ['low', 'high']);
  assert.equal(posted.revision, 'revision-one');
  assert.equal(client.states[1], false);
  assert.equal('effortText' in client.states[0].config.models[0], false, '临时输入不存入配置');
});

test('保存冲突保留草稿，显示错误，不静默重新载入覆盖', async () => {
  const client = clientHarness(view({ models: [{ id: 'draft' }] }), async () => response({ ok: false, reason: '配置已改变' }, 409));
  field(client.render(), '显示名称').props.onChange({ target: { value: '尚未保存' } });
  await button(client.render(), '保存并同步').props.onClick();
  assert.equal(client.states[0].config.models[0].name, '尚未保存');
  assert.equal(client.states[1], true);
  assert.equal(client.states[3].text, '配置已改变');
  assert.ok(button(client.render(), '放弃更改并重新载入'));
});

test('provider 同步失败与清单保存成功分别显示，凭据输入不回显', async () => {
  const initial = view({ models: [{ id: 'saved' }] });
  const client = clientHarness(initial, async () => response({ ...initial, saved: true, sync: { ok: false, reason: '服务未就绪' } }));
  client.tab('连接');
  field(client.render(), '网关 Key').props.onChange({ target: { value: 'sensitive' } });
  await button(client.render(), '保存并同步').props.onClick();
  assert.equal(client.states[1], false);
  assert.equal(client.states[4], '');
  assert.match(client.states[3].text, /清单已保存.*服务未就绪/);
  assert.equal(client.states[3].error, true);
});

test('Key 为只读或配置服务未就绪时相应控件禁用', () => {
  const client = clientHarness({ ...view(), keyWritable: false, editable: false });
  client.tab('连接');
  assert.equal(field(client.render(), '网关 Key').props.disabled, true);
  assert.equal(button(client.render(), '保存并同步').props.disabled, true);
  client.tab('模型');
  assert.equal(button(client.render(), '从 Magpie 同步').props.disabled, true);
});

test('紧凑行的勾选框位于显示名称左侧，下拉按钮控制原位详情，开关不改变模型选择', () => {
  const client = clientHarness(view({ models: [{ id: 'a', name: 'Step-5-Preview' }, { id: 'b', name: 'Next' }] }));
  const row = nodes(client.render(), (n) => n.props.className === 'model-header')[0];
  assert.equal(row.children[0].props.className, 'model-drag');
  assert.equal(row.children[0].props.draggable, true);
  assert.match(row.children[0].props['aria-label'], /拖动.*Step-5-Preview/);
  assert.equal(row.children[1].type, 'label');
  assert.equal(row.children[1].children[0].props.type, 'checkbox');
  assert.equal(row.children[1].children[1].children[0], 'Step-5-Preview');
  assert.equal(row.children[2].props.className, 'model-toggle');
  assert.equal(row.children[2].props['aria-expanded'], false);
  assert.equal(nodes(client.render(), (n) => n.type === 'button' && (n.children.includes('↑') || n.children.includes('↓'))).length, 0);
  row.children[2].props.onClick();
  let bodies = nodes(client.render(), (n) => n.props.className === 'model-details');
  assert.equal(bodies[0].props.hidden, false);
  assert.equal(bodies[1].props.hidden, true);
  assert.equal(client.states[1], false, '展开不产生未保存改动');
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[0].props.onClick();
  bodies = nodes(client.render(), (n) => n.props.className === 'model-details');
  assert.equal(bodies[0].props.hidden, true);
  assert.equal(client.states[0].config.models[0].enabled, true);
});

test('新增模型直接展开，移动或删除后展开状态跟随同一个模型', () => {
  const client = clientHarness(view({ models: [{ id: 'a' }] }));
  button(client.render(), '手动添加模型').props.onClick();
  assert.deepEqual([...client.states[6]], [1]);
  dragModel(client, 1, 0);
  assert.deepEqual([...client.states[6]], [0]);
  button(client.render(), '删除').props.onClick();
  assert.deepEqual([...client.states[6]], []);
});

test('筛选后的批量勾选只影响可见模型', () => {
  const client = clientHarness(view({ models: [{ id: 'visible/a' }, { id: 'other/b' }] }));
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'visible' } });
  button(client.render(), '取消全选').props.onClick();
  assert.equal(client.states[0].config.models[0].enabled, false);
  assert.equal(client.states[0].config.models[1].enabled, true);
});

test('跨多行向下或向上插入，模型编辑、勾选及各自展开状态一起移动，保存提交新顺序', async () => {
  let posted;
  const initial = view({ models: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] });
  const client = clientHarness(initial, async (_url, options) => {
    posted = JSON.parse(options.body);
    return response({ ...initial, config: resolveConfig(posted.config), sync: { ok: true, count: 3 } });
  });
  // 已保存项取消后仍留在原位置，便于继续拖动；保存时才按新的勾选状态重排。
  nodes(client.render(), (n) => n.props.className === 'model-select')[0].children[0].props.onChange({ target: { checked: false } });
  field(client.render(), '显示名称').props.onChange({ target: { value: '未保存名称' } });
  field(client.render(), '思考档位（逗号分隔）').props.onChange({ target: { value: 'low,' } });
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[0].props.onClick();
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[2].props.onClick();
  const draft = [...client.states[0].config.models];
  dragModel(client, 0, 3, true);
  assert.deepEqual(client.states[0].config.models, [draft[1], draft[2], draft[3], draft[0]]);
  assert.deepEqual([...client.states[6]], [3, 1]);
  assert.equal(client.states[0].config.models[3].enabled, false);
  assert.equal(client.states[0].config.models[3].effortText, 'low,');
  dragModel(client, 3, 1);
  assert.deepEqual(client.states[0].config.models, [draft[1], draft[0], draft[2], draft[3]]);
  assert.deepEqual([...client.states[6]], [1, 2]);
  await button(client.render(), '保存并同步').props.onClick();
  assert.deepEqual(posted.config.models.map((m) => m.id), ['b', 'a', 'c', 'd']);
  assert.equal(posted.config.models[1].name, '未保存名称');
  assert.equal(client.states[1], false);
});

test('置顶改变可见顺序后，拖放仍按落点调整同一置顶区内的顺序', () => {
  const client = clientHarness(view({ models: [{ id: 'a', enabled: false }, { id: 'b' }, { id: 'c', enabled: false }, { id: 'd' }] }));
  const order = () => nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title).join('');
  assert.equal(order(), 'bdac');
  dragModel(client, 0, 1, true);
  assert.equal(order(), 'dbac', 'b 拖到同为已勾选的 d 后面');
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['a', 'c', 'd', 'b']);
  dragModel(client, 2, 3, true);
  assert.equal(order(), 'dbca', '未置顶区也按可见落点移动');
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['c', 'a', 'd', 'b']);
});

test('搜索时拖动使用完整清单的位置，隐藏条目保持相对顺序且不会丢失', () => {
  const client = clientHarness(view({ models: ['visible/a', 'hidden/b', 'visible/c', 'hidden/d', 'visible/e'].map((id) => ({ id })) }));
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'visible' } });
  dragModel(client, 2, 0);
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['visible/e', 'visible/a', 'hidden/b', 'visible/c', 'hidden/d']);
});

test('外部拖放、取消拖动及原位放下均不改变顺序或产生未保存改动', () => {
  const client = clientHarness(view({ models: [{ id: 'a' }, { id: 'b' }] }));
  const original = client.states[0].config.models;
  const foreign = dragEvent(1, 2);
  list(client.render()).props.onDragOver(foreign);
  list(client.render()).props.onDrop(foreign);
  assert.equal(foreign.prevented, false);
  handles(client.render())[0].props.onDragStart(dragEvent(0, 2));
  list(client.render()).props.onDragOver(dragEvent(2, 2));
  // 拖到末尾：被拖的行下移到落点（越过下一行 38），下一行上移让出被拖行连同行距的 40。
  assert.match(modelRows(client.render())[0].props.className, /dragging/);
  assert.match(list(client.render()).props.className, /sorting/);
  assert.deepEqual(modelRows(client.render()).map((n) => n.props.style?.transform), ['translateY(38px)', 'translateY(-40px)']);
  handles(client.render())[0].props.onDragEnd();
  // 取消后先滑回原位，再清除拖动状态。
  assert.deepEqual(modelRows(client.render()).map((n) => n.props.style), [undefined, undefined]);
  list(client.render()).props.onDrop(dragEvent(1, 2));
  dragModel(client, 0, 0, true);
  assert.equal(client.states[0].config.models, original);
  assert.equal(client.states[1], false);
  assert.equal(client.states[7], null);
});

test('处理期间或仅一个模型时禁用手柄，草稿变化后拒绝过期拖动', () => {
  const single = clientHarness(view({ models: [{ id: 'a' }] }));
  assert.equal(handles(single.render())[0].props.disabled, true);
  assert.equal(handles(single.render())[0].props.draggable, false);
  const client = clientHarness(view({ models: [{ id: 'a' }, { id: 'b' }] }));
  client.states[2] = true;
  assert.equal(handles(client.render())[0].props.disabled, true);
  const blocked = dragEvent();
  handles(client.render())[0].props.onDragStart(blocked);
  assert.equal(blocked.prevented, true);
  assert.equal(client.states[1], false);
  client.states[2] = false;
  handles(client.render())[0].props.onDragStart(dragEvent());
  button(client.render(), '手动添加模型').props.onClick();
  const stale = dragEvent(1, 3);
  list(client.render()).props.onDrop(stale);
  assert.equal(stale.prevented, false);
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['a', 'b', '']);
});

test('管理行预览供应商简称，可按简称搜索；修改名称或 ID 即时更新后缀但不改写手工名称', () => {
  const client = clientHarness(view({ models: [
    { id: 'workbuddy/flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'workbuddy-ai/flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'opencode-zen-free/flash', name: 'DeepSeek V4.1 Flash Free' },
  ] }));
  const labels = () => nodes(client.render(), (n) => n.props.className === 'model-name').map((n) => n.children[0]);
  assert.deepEqual(labels(), ['DeepSeek V4.1 Flash WorkBuddy', 'DeepSeek V4.1 Flash WorkBuddy GL', 'DeepSeek V4.1 Flash Free OpenCode']);
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'WorkBuddy GL' } });
  assert.deepEqual(labels(), ['DeepSeek V4.1 Flash WorkBuddy GL']);
  assert.equal(field(client.render(), '显示名称').props.value, 'DeepSeek V4.1 Flash');
  field(client.render(), '显示名称').props.onChange({ target: { value: '我的模型' } });
  assert.deepEqual(labels(), ['我的模型 WorkBuddy GL']);
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: '' } });
  // 改名为非系列名后归入“其他”沉底，详情输入框按原 ID 定位而不是显示下标。
  nodes(client.render(), (n) => n.props.placeholder === 'provider/model-id').find((n) => n.props.value === 'workbuddy-ai/flash').props.onChange({ target: { value: 'opencode-zen-free/new-model' } });
  assert.equal(labels().at(-1), '我的模型 OpenCode');
  assert.equal(client.states[0].config.models[1].name, '我的模型');
});

test('模型行只标注不支持图片，渠道位于图片提示与上下文之间，编辑后即时更新', () => {
  const initial = view({ models: [
    { id: 'codearts/flash', name: 'DeepSeek V4.1 Flash', contextWindow: 1000000, input: ['text', 'image'] },
    { id: 'doubao-work/seed', name: 'Seed-2.0', contextWindow: 1000000 },
    { id: 'qwenwork/qwen', name: 'Qwen4-Max', contextWindow: 1000000 },
    { id: 'custom/flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'route-group', name: 'DeepSeek V4.1 Flash' },
  ] });
  const client = clientHarness(initial);
  const badgeTexts = () => modelRows(client.render()).map((row) => nodes(row, (n) => n.props.className === 'model-badges')[0].children.filter(Boolean).map((n) => n.children[0]));
  assert.deepEqual(badgeTexts(), [
    ['CodeArts', '500K'], ['不支持图片', 'DoubaoWork', '500K'], ['不支持图片', 'QwenWork', '500K'], ['不支持图片', 'custom'], ['不支持图片', '未指定供应商'],
  ]);
  const options = control(client.render(), '按供应商分类').children.flat().map((n) => n.children[0]);
  for (const name of ['CodeArts', 'DoubaoWork', 'QwenWork']) assert.ok(options.includes(name));
  const filter = () => control(client.render(), '按供应商分类');
  for (const [key, id] of [['codearts', 'codearts/flash'], ['doubaowork', 'doubao-work/seed'], ['qwenwork', 'qwenwork/qwen']]) {
    filter().props.onChange({ target: { value: key } });
    assert.deepEqual(nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title), [id]);
  }
  filter().props.onChange({ target: { value: '' } });
  assert.deepEqual(client.states[0].config.models, initial.config.models, '展示和筛选不改模型名称、ID 或勾选');
  field(client.render(), '完整模型 ID').props.onChange({ target: { value: 'qwenwork/flash' } });
  assert.deepEqual(badgeTexts()[0], ['QwenWork', '500K']);
  assert.equal(client.states[0].config.models[0].name, 'DeepSeek V4.1 Flash');
  const vision = () => nodes(client.render(), (n) => n.type === 'label' && n.children.includes('支持图片输入'))[0].children[0];
  vision().props.onChange({ target: { checked: false } });
  assert.deepEqual(badgeTexts()[0], ['不支持图片', 'QwenWork', '500K']);
  vision().props.onChange({ target: { checked: true } });
  assert.deepEqual(badgeTexts()[0], ['QwenWork', '500K']);
});

test('Flash 别名统一展示、搜索和排序，保存仍使用原始名称及路由 ID', async () => {
  let posted;
  const initial = view({ models: [
    { id: 'workbuddy-ai/deepseek-v4.1-flash', name: 'Deepseek-V4.1-Flash' },
    { id: 'qoder-cn/dfmodel', name: 'DeepSeek-Flash' },
    { id: 'opencode-zen-free/deepseek-v4.1-flash-free', name: 'DeepSeek V4.1 Flash Free' },
  ] });
  const original = structuredClone(initial.config.models);
  const client = clientHarness(initial, async (_url, options) => {
    posted = JSON.parse(options.body);
    return response({ ...initial, config: resolveConfig(posted.config), sync: { ok: true, count: 3 } });
  });
  const labels = () => nodes(client.render(), (n) => n.props.className === 'model-name').map((n) => n.children[0]);
  assert.deepEqual(labels(), ['DeepSeek V4.1 Flash WorkBuddy GL', 'DeepSeek V4.1 Flash Qoder', 'DeepSeek V4.1 Flash Free OpenCode']);
  assert.equal(field(client.render(), '显示名称').props.value, 'Deepseek-V4.1-Flash');
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'DeepSeek V4.1 Flash' } });
  assert.equal(labels().length, 3);
  button(client.render(), '按模型排序').props.onClick();
  assert.deepEqual(labels(), ['DeepSeek V4.1 Flash Qoder', 'DeepSeek V4.1 Flash WorkBuddy GL', 'DeepSeek V4.1 Flash Free OpenCode']);
  await button(client.render(), '保存并同步').props.onClick();
  assert.deepEqual(posted.config.models, [original[1], original[0], original[2]]);
});

test('按模型或供应商排序保留草稿、勾选和展开，点击保存后提交新顺序', async () => {
  let posted;
  const initial = view({ models: [
    { id: 'zcode/ten', name: 'Model 10', input: ['text', 'image'], contextWindow: 1000000 },
    { id: 'workbuddy-ai/two', name: 'Model 2 WorkBuddy GL' },
    { id: 'opencode-zen-free/two', name: 'Model 2' },
    { id: 'workbuddy/one', name: 'Model 1' },
    { id: 'qoder-cn/ten', name: 'Model 10' },
  ] });
  const client = clientHarness(initial, async (_url, options) => {
    posted = JSON.parse(options.body);
    return response({ ...initial, config: resolveConfig(posted.config), sync: { ok: true, count: 4 } });
  });
  // 取消的是已保存勾选，保存前仍保持原位置，不影响这组排序与展开状态断言。
  nodes(client.render(), (n) => n.props.className === 'model-select')[0].children[0].props.onChange({ target: { checked: false } });
  field(client.render(), '思考档位（逗号分隔）').props.onChange({ target: { value: 'low,' } });
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[0].props.onClick();
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[3].props.onClick();
  const draft = [...client.states[0].config.models];
  button(client.render(), '按模型排序').props.onClick();
  assert.deepEqual(client.states[0].config.models, [draft[3], draft[2], draft[1], draft[4], draft[0]]);
  assert.deepEqual([...client.states[6]], [4, 0]);
  assert.equal(client.states[1], true);
  assert.equal(client.states[0].config.models[4].enabled, false);
  assert.equal(client.states[0].config.models[4].effortText, 'low,');
  button(client.render(), '按供应商排序').props.onClick();
  assert.deepEqual(client.states[0].config.models, [draft[2], draft[4], draft[3], draft[1], draft[0]]);
  assert.deepEqual([...client.states[6]], [4, 2]);
  assert.equal(client.states[0].config.models[3].name, 'Model 2 WorkBuddy GL');
  assert.equal(posted, undefined, '排序只调整草稿，不自动写入 DSH');
  await button(client.render(), '保存并同步').props.onClick();
  assert.deepEqual(posted.config.models.map((m) => m.id), ['opencode-zen-free/two', 'qoder-cn/ten', 'workbuddy/one', 'workbuddy-ai/two', 'zcode/ten']);
  assert.equal(client.states[1], false);
});

test('按模型系列或供应商下拉筛选，只显示当前类别，可组合、清除并继续排序', () => {
  const client = clientHarness(view({ models: [
    { id: 'workbuddy/deepseek-pro', name: 'DeepSeek-V4-Pro', enabled: false },
    { id: 'qoder-cn/deepseek-flash', name: 'DeepSeek-Flash', enabled: false },
    { id: 'workbuddy/glm', name: 'GLM-5.3', enabled: false },
    { id: 'opencode-zen-free/glm-flash', name: 'GLM-5.3-Flash', enabled: false },
    { id: 'opencode-zen-free/deepseek-free', name: 'DeepSeek V4.1 Flash Free', enabled: false },
    { id: 'local-model', name: 'Local', enabled: false },
  ] }));
  const original = client.states[0].config.models;
  const ids = () => nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title);
  const options = (label) => nodes(control(client.render(), label), (n) => n.type === 'option').map((n) => n.children[0]);
  const chooseCategory = (label, value) => control(client.render(), label).props.onChange({ target: { value } });

  assert.deepEqual(options('按模型分类'), ['全部模型', 'DeepSeek', 'GLM', '其他']);
  assert.deepEqual(options('按供应商分类'), ['全部供应商', 'OpenCode', 'Qoder', 'WorkBuddy', '未指定供应商']);
  chooseCategory('按模型分类', '__other__');
  assert.deepEqual(ids(), ['local-model'], '非通用系列归入其他');
  chooseCategory('按模型分类', '');
  chooseCategory('按模型分类', 'deepseek');
  assert.deepEqual(ids(), ['workbuddy/deepseek-pro', 'qoder-cn/deepseek-flash', 'opencode-zen-free/deepseek-free'], 'DeepSeek 跨供应商归为同一系列');
  assert.equal(client.states[0].config.models, original, '筛选不重写配置数组');
  assert.equal(client.states[1], false, '筛选不是待保存修改');
  assert.ok(handles(client.render()).every((n) => !n.props.disabled), '筛选后仍可拖动当前可见模型');

  chooseCategory('按供应商分类', 'qoder');
  assert.deepEqual(ids(), ['qoder-cn/deepseek-flash'], '模型系列与供应商筛选取交集');
  chooseCategory('按模型分类', '');
  assert.deepEqual(ids(), ['qoder-cn/deepseek-flash']);
  chooseCategory('按供应商分类', '');
  assert.equal(ids().length, 6, '恢复全部供应商');

  chooseCategory('按模型分类', 'glm');
  assert.deepEqual(ids(), ['workbuddy/glm', 'opencode-zen-free/glm-flash'], 'GLM 不同版本归为同一系列');
  chooseCategory('按供应商分类', 'opencode');
  assert.deepEqual(ids(), ['opencode-zen-free/glm-flash']);
  chooseCategory('按模型分类', '');
  assert.deepEqual(ids(), ['opencode-zen-free/glm-flash', 'opencode-zen-free/deepseek-free']);
  chooseCategory('按供应商分类', '');

  chooseCategory('按模型分类', 'deepseek');
  button(client.render(), '按模型排序').props.onClick();
  assert.equal(control(client.render(), '按模型分类').props.value, 'deepseek', '排序不会退出分类筛选');
  assert.deepEqual(ids(), ['qoder-cn/deepseek-flash', 'opencode-zen-free/deepseek-free', 'workbuddy/deepseek-pro']);
  assert.equal(nodes(client.render(), (n) => n.props.className === 'model-group').length, 0, '不再渲染分组标题');
  assert.equal(client.states[1], true, '只有真正的排序才产生待保存修改');
});

test('Seed、中文豆包与 doubao-* 归入同一 Doubao 分类，保留名称及勾选', () => {
  const client = clientHarness(view({ models: [
    { id: 'trae-cn/seed-2.0-code', name: 'Seed-2.0-Code', enabled: false },
    { id: 'trae-cn/seed-evolving', name: 'Seed-Evolving', enabled: false },
    { id: 'trae-cn/doubao-for-auto', name: 'doubao-for-auto', enabled: false },
    { id: 'doubao-work/lite', name: '豆包 2.1 Lite', enabled: false },
    { id: 'doubao-work/pro', name: '豆包 2.1 Pro', enabled: false },
    { id: 'workbuddy/glm', name: 'GLM-5.3', enabled: false },
  ] }));
  const original = structuredClone(client.states[0].config.models);
  const options = nodes(control(client.render(), '按模型分类'), (n) => n.type === 'option').map((n) => n.children[0]);
  assert.deepEqual(options, ['全部模型', 'Doubao', 'GLM'], 'Seed 不再单独成项或落入其他');
  control(client.render(), '按模型分类').props.onChange({ target: { value: 'doubao' } });
  assert.deepEqual(nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title),
    ['trae-cn/seed-2.0-code', 'trae-cn/seed-evolving', 'trae-cn/doubao-for-auto', 'doubao-work/lite', 'doubao-work/pro']);
  assert.deepEqual(client.states[0].config.models, original, '分类不改写名称、ID 或勾选');
});

test('MiniMax Code 的 M3/M4/M3.1 归入 MiniMax 并规范命名，Xiaomi MiMo-V2.6-Pro 归入 MiMo', () => {
  const client = clientHarness(view({ hideSmallContext: false, models: [
    { id: 'minimax-code/m4', name: 'M4', contextWindow: 400000, enabled: false },
    { id: 'minimax-code/m3', name: 'M3', contextWindow: 500000, enabled: false },
    { id: 'minimax-code/m3.1-flash', name: 'M3.1-Flash', contextWindow: 500000, enabled: false },
    { id: 'workbuddy/xiaomi-mimo-v2.6-pro', name: 'Xiaomi MiMo-V2.6-Pro', contextWindow: 500000, enabled: false },
    { id: 'mimo-app/mimo-v2.6-pro', name: 'MiMo-V2.6-Pro', contextWindow: 500000, enabled: false },
    { id: 'workbuddy/auto', name: 'Auto', contextWindow: 200000, enabled: false },
  ] }));
  const original = structuredClone(client.states[0].config.models);
  const options = nodes(control(client.render(), '按模型分类'), (n) => n.type === 'option').map((n) => n.children[0]);
  assert.deepEqual(options, ['全部模型', 'MiMo', 'MiniMax', '其他'], 'MiniMax 与 Xiaomi MiMo 不再落入其他');

  const selectCategory = (value) => control(client.render(), '按模型分类').props.onChange({ target: { value } });
  const visibleLabels = () => nodes(client.render(), (n) => n.props.className === 'model-name').map((n) => n.children[0]);
  const visibleIds = () => nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title);

  selectCategory('minimax');
  assert.deepEqual(visibleIds(), ['minimax-code/m4', 'minimax-code/m3', 'minimax-code/m3.1-flash']);
  assert.deepEqual(visibleLabels(), ['MiniMax M4 MiniMax Code', 'MiniMax M3 MiniMax Code', 'MiniMax M3.1-Flash MiniMax Code']);

  selectCategory('mimo');
  assert.deepEqual(visibleIds(), ['workbuddy/xiaomi-mimo-v2.6-pro', 'mimo-app/mimo-v2.6-pro']);
  assert.deepEqual(visibleLabels(), ['Xiaomi MiMo-V2.6-Pro WorkBuddy', 'MiMo-V2.6-Pro MiMo']);

  selectCategory('__other__');
  assert.deepEqual(visibleIds(), ['workbuddy/auto'], '其他分类中不再包含 MiniMax 与 Xiaomi MiMo');
  assert.deepEqual(client.states[0].config.models, original, '分类与展示命名不改写保存的模型配置');
});

test('未填写的空白草稿行归入其他，下拉不再单独出现新模型分类', () => {
  const client = clientHarness(view({ models: [{ id: 'workbuddy/glm', name: 'GLM-5.3', enabled: false }] }));
  // 空白行只存在于未保存草稿（手动添加后未填写），保存校验会拒绝空 ID。
  client.states[0] = { ...client.states[0], config: { ...client.states[0].config, models: [...client.states[0].config.models, { id: '', name: '', enabled: true, input: ['text'], reasoningEfforts: [] }] } };
  const options = nodes(control(client.render(), '按模型分类'), (n) => n.type === 'option').map((n) => n.children[0]);
  assert.deepEqual(options, ['全部模型', 'GLM', '其他']);
  control(client.render(), '按模型分类').props.onChange({ target: { value: '__other__' } });
  assert.deepEqual(nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title), [''], '空白行在其他分类中可见');
});

test('其他类模型默认沉到列表底部，已勾选的仍按置顶规则优先', () => {
  const client = clientHarness(view({ models: [
    { id: 'trae-cn/unknown-a', name: '-', enabled: false },
    { id: 'workbuddy/glm', name: 'GLM-5.3', enabled: false },
    { id: 'trae-cn/seed-x', name: 'Seed-X', enabled: false },
    { id: 'workbuddy/deepseek', name: 'DeepSeek-V4-Pro', enabled: false },
  ] }));
  const ids = () => nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title);
  assert.deepEqual(ids(), ['workbuddy/glm', 'trae-cn/seed-x', 'workbuddy/deepseek', 'trae-cn/unknown-a'], '其他沉底，其余保持配置顺序');
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['trae-cn/unknown-a', 'workbuddy/glm', 'trae-cn/seed-x', 'workbuddy/deepseek'], '展示沉底不重写配置');
  nodes(client.render(), (n) => n.props.className === 'model-select').find((n) => n.props.title === 'trae-cn/unknown-a').children[0].props.onChange({ target: { checked: true } });
  assert.deepEqual(ids(), ['trae-cn/unknown-a', 'workbuddy/glm', 'trae-cn/seed-x', 'workbuddy/deepseek'], '勾选后的其他模型仍置顶');
});

test('快速排序只重排搜索结果所在位置，隐藏条目、筛选及展开状态保留', () => {
  const client = clientHarness(view({ models: [
    { id: 'hidden/one' }, { id: 'visible/z', name: 'Zebra' }, { id: 'hidden/two' },
    { id: 'visible/a', name: 'Alpha' }, { id: 'hidden/three' }, { id: 'visible/b', name: 'Beta' },
  ] }));
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'visible' } });
  nodes(client.render(), (n) => n.props.className === 'model-toggle')[0].props.onClick();
  const before = [...client.states[0].config.models];
  button(client.render(), '按模型排序').props.onClick();
  assert.deepEqual(client.states[0].config.models, [before[0], before[3], before[2], before[5], before[4], before[1]]);
  assert.equal(client.states[5], 'visible');
  assert.deepEqual([...client.states[6]], [5]);
  assert.match(button(client.render(), '按模型排序').props.title, /当前搜索或分类结果/);
});

test('类别消失后真正清除筛选，同名类别再次出现也不会恢复旧筛选', () => {
  const client = clientHarness(view({ models: [
    { id: 'workbuddy/deepseek', name: 'DeepSeek-V4-Pro', enabled: false },
    { id: 'workbuddy/glm', name: 'GLM-5.3', enabled: false },
    { id: 'qoder-cn/kimi', name: 'Kimi-K3.1-Pro', enabled: false },
  ] }));
  const ids = () => nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title);
  control(client.render(), '按模型分类').props.onChange({ target: { value: 'deepseek' } });
  assert.deepEqual(ids(), ['workbuddy/deepseek']);
  button(client.render(), '删除').props.onClick();
  assert.equal(control(client.render(), '按模型分类').props.value, '');
  assert.deepEqual(ids(), ['workbuddy/glm', 'qoder-cn/kimi']);
  field(client.render(), '显示名称').props.onChange({ target: { value: 'DeepSeek-V4-Pro' } });
  field(client.render(), '完整模型 ID').props.onChange({ target: { value: 'workbuddy/deepseek-new' } });
  assert.equal(control(client.render(), '按模型分类').props.value, '', 'DeepSeek 再次出现时仍保持全部模型');
  assert.deepEqual(ids(), ['workbuddy/deepseek-new', 'qoder-cn/kimi']);
});

test('分类筛选后的全选、取消全选和拖放只影响可见模型', () => {
  const client = clientHarness(view({ models: [
    { id: 'workbuddy/deepseek-a', name: 'DeepSeek-V4-A', enabled: false },
    { id: 'qoder-cn/glm', name: 'GLM-5.3', enabled: false },
    { id: 'opencode-zen-free/deepseek-b', name: 'DeepSeek-V4-B', enabled: false },
    { id: 'workbuddy/other', name: 'Other', enabled: false },
  ] }));
  control(client.render(), '按模型分类').props.onChange({ target: { value: 'deepseek' } });
  button(client.render(), '全选').props.onClick();
  assert.deepEqual(client.states[0].config.models.map((m) => m.enabled), [true, false, true, false]);
  button(client.render(), '取消全选').props.onClick();
  assert.ok(client.states[0].config.models.every((m) => !m.enabled));
  dragModel(client, 1, 0);
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['opencode-zen-free/deepseek-b', 'workbuddy/deepseek-a', 'qoder-cn/glm', 'workbuddy/other'], '隐藏项随源项让位且不丢失、相对顺序不变');
  assert.equal(control(client.render(), '按模型分类').props.value, 'deepseek');
  assert.deepEqual(nodes(client.render(), (n) => n.props.className === 'model-select').map((n) => n.props.title), ['opencode-zen-free/deepseek-b', 'workbuddy/deepseek-a']);
});

test('模型系列按版本号前的品牌识别，非通用代号统一归入其他', () => {
  const { modelFamilyName, categoryOptions } = clientHarness().module;
  for (const [name, family] of [
    ['DeepSeek V4.1 Flash', 'DeepSeek'], ['DeepSeek-V4-Pro', 'DeepSeek'],
    ['GLM-5.3', 'GLM'], ['GLM-5v-Turbo', 'GLM'], ['Hy4 CN', 'Hy'],
    ['Kimi-K3.1-Pro', 'Kimi'], ['Step-5-Preview', 'Step'], ['Claude-Sonnet-4.5', 'Claude'],
    ['Xiaomi MiMo-V2.6-Pro', 'MiMo'], ['MiniMax M3.1-Flash', 'MiniMax'], ['', ''],
  ]) assert.equal(modelFamilyName(name), family, name || '空白模型');
  const uncommon = ['标准', '高级', '智速模式', 'Beam', 'Big', 'browser', 'computer', 'explore', 'Fast', 'Flint', 'Iceman', 'Inkling'];
  const options = categoryOptions([...uncommon, 'DeepSeek-V4-Pro', 'GLM-5.3'].map((name, index) => ({ id: `p/${index}`, name })), 'model', {}, { model: '新模型', provider: '未指定供应商', other: '其他' });
  assert.deepEqual(options.map((option) => option.label), ['DeepSeek', 'GLM', '其他'], '所有非通用代号只占一个其他分类');
});

test('模型和供应商下拉项自动大写分隔后的字母，保留筛选值及已有品牌拼写', () => {
  const client = clientHarness(view({ models: [
    { id: 'minimax-code/hy', name: 'hy4-flash' },
    { id: 'new_channel(beta)-relay/llama', name: 'llama_4' },
    { id: 'codearts/glm', name: 'GLM-5.3' },
  ] }));
  const options = (label) => nodes(control(client.render(), label), (node) => node.type === 'option')
    .map((node) => [node.props.value, node.children[0]]);
  assert.deepEqual(options('按供应商分类'), [
    ['', '全部供应商'], ['codearts', 'CodeArts'], ['minimax code', 'MiniMax Code'], ['new_channel(beta)-relay', 'New_Channel(Beta)-Relay'],
  ]);
  assert.deepEqual(options('按模型分类'), [['', '全部模型'], ['glm', 'GLM'], ['hy', 'Hy'], ['llama', 'Llama']]);
  control(client.render(), '按供应商分类').props.onChange({ target: { value: 'new_channel(beta)-relay' } });
  assert.deepEqual(nodes(client.render(), (node) => node.props.className === 'model-select').map((node) => node.props.title), ['new_channel(beta)-relay/llama']);
});

test('排序识别 ID 后的模型名，忽略大小写，自然数字顺序，同键稳定且空条目在后', () => {
  const client = clientHarness();
  const rows = [
    { id: 'workbuddy/model10', name: 'workbuddy/model10' },
    { id: 'opencode-zen-free/model2', name: 'model2 OpenCode' },
    { id: 'qoder-cn/b', name: 'MODEL2' }, { id: 'qoder-cn/c', name: 'model2' },
    { id: '', name: '' }, { id: 'custom-routing-group', name: 'Group' },
    { id: 'constructor/x', name: 'Model1' },
  ];
  assert.deepEqual(client.module.sortModelIndexes(rows, 'model', PROVIDER_NAMES), [5, 6, 1, 2, 3, 0, 4]);
  assert.deepEqual(client.module.sortModelIndexes(rows, 'provider', PROVIDER_NAMES), [6, 1, 2, 3, 0, 5, 4]);
  // 服务端同步后的排序必须与卡片按钮一致。
  for (const mode of ['model', 'provider']) assert.deepEqual(serverSort(rows, mode), client.module.sortModelIndexes(rows, mode, PROVIDER_NAMES));
});

test('已排好时不产生未保存状态，处理期间或不足两个匹配模型时禁用快速排序', () => {
  const empty = clientHarness(view());
  assert.equal(button(empty.render(), '按模型排序').props.disabled, true);
  const client = clientHarness(view({ models: [{ id: 'opencode-zen-free/a', name: 'Alpha' }, { id: 'workbuddy/b', name: 'Beta' }] }));
  const original = client.states[0].config.models;
  button(client.render(), '按模型排序').props.onClick();
  button(client.render(), '按供应商排序').props.onClick();
  assert.equal(client.states[0].config.models, original);
  assert.equal(client.states[1], false);
  client.states[2] = true;
  assert.equal(button(client.render(), '按供应商排序').props.disabled, true);
  button(client.render(), '按模型排序').props.onClick();
  assert.equal(client.states[1], false);
  client.states[2] = false;
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'Alpha' } });
  assert.equal(button(client.render(), '按模型排序').props.disabled, true);
  assert.equal(button(client.render(), '按供应商排序').props.disabled, true);
});

test('程序更新请求仅携带目标路径，保留模型草稿、勾选和版本，路径由普通保存持久化', async () => {
  const requests = [];
  const customPath = resolve('portable', 'Magpie.exe');
  const backend = { supported: true, installed: false, version: null, path: resolve('magpie.exe'), defaultPath: resolve('magpie.exe') };
  const client = clientHarness({ ...view({ models: [{ id: 'draft', enabled: false }] }), backend }, async (_url, options) => {
    const body = JSON.parse(options.body); requests.push(body);
    if (body.action === 'save') return response({ ...view(body.config), backend, sync: { ok: true, count: 0 } });
    return response({ ok: true, backend: { ...backend, latest: { version: '0.1.2' }, operation: body.action === 'backend-install' ? { id: 'job', phase: 'downloading', path: backend.path, running: true, received: 5, total: 10 } : null } });
  });
  field(client.render(), '显示名称').props.onChange({ target: { value: '尚未保存' } });
  client.tab('更新');
  field(client.render(), 'Magpie 程序路径').props.onChange({ target: { value: customPath } });
  await button(client.render(), '检查更新').props.onClick();
  assert.deepEqual(requests[0], { action: 'backend-check', magpiePath: customPath });
  assert.equal(client.states[0].config.models[0].name, '尚未保存');
  assert.equal(client.states[0].config.models[0].enabled, false);
  assert.equal(client.states[1], true);
  await button(client.render(), '保存并同步').props.onClick();
  assert.equal(requests[1].config.magpiePath, customPath);
  assert.equal(client.states[1], false);
  await button(client.render(), '下载 Magpie').props.onClick();
  assert.equal(requests[2].action, 'backend-install');
  assert.equal(field(client.render(), 'Magpie 程序路径').props.disabled, true);
  assert.equal(button(client.render(), '检查更新').props.disabled, true);
  assert.equal(nodes(client.render(), (n) => n.type === 'progress')[0].props.value, 5);
});

test('已安装程序显示升级，最新版本和不支持的平台禁用入口，失败原因可见', () => {
  const client = clientHarness({ ...view(), backend: { supported: true, installed: true, version: '0.1.1', latest: { version: '0.1.2' }, updateAvailable: true } });
  client.tab('更新');
  assert.equal(button(client.render(), '升级 Magpie').props.disabled, false);
  client.states[0].backend.updateAvailable = false;
  assert.equal(button(client.render(), '升级 Magpie').props.disabled, true);
  client.states[0].backend.supported = false;
  assert.equal(button(client.render(), '检查更新').props.disabled, true);
  client.states[0].backend.operation = { phase: 'failed', running: false, reason: '请先退出 Magpie' };
  assert.ok(nodes(client.render(), (n) => n.props.role === 'alert').some((n) => n.children.some((text) => typeof text === 'string' && text.includes('请先退出'))));
});

test('拖动或按供应商排序标记为手动顺序并提示；不搜索时按模型排序恢复自动排序', () => {
  // 名称顺序 Alpha/Beta/Gamma 与供应商顺序 Qoder/Trae/WorkBuddy 不同，两种排序都会真正改变顺序。
  const models = [{ id: 'workbuddy/x', name: 'Alpha' }, { id: 'qoder-cn/y', name: 'Beta' }, { id: 'trae-cn/z', name: 'Gamma' }];
  const client = clientHarness(view({ models }));
  const hint = () => nodes(client.render(), (n) => n.type === 'p' && n.children.includes(client.module.zh.manualOrder)).length;
  assert.equal(hint(), 0);
  dragModel(client, 0, 2, true);
  assert.equal(client.states[0].config.manualOrder, true);
  assert.equal(hint(), 1);
  button(client.render(), '按模型排序').props.onClick();
  assert.equal(client.states[0].config.manualOrder, false);
  assert.deepEqual(client.states[0].config.models.map((m) => m.name), ['Alpha', 'Beta', 'Gamma']);
  assert.equal(hint(), 0);
  button(client.render(), '按供应商排序').props.onClick();
  assert.deepEqual(client.states[0].config.models.map((m) => m.name), ['Beta', 'Gamma', 'Alpha']);
  assert.equal(client.states[0].config.manualOrder, true);
  // 只排部分搜索结果仍是手动顺序：搜索 e 只命中 Beta、Gamma。
  const partial = clientHarness(view({ models: [models[0], models[2], models[1]] }));
  nodes(partial.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'e' } });
  button(partial.render(), '按模型排序').props.onClick();
  assert.deepEqual(partial.states[0].config.models.map((m) => m.name), ['Alpha', 'Beta', 'Gamma']);
  assert.equal(partial.states[0].config.manualOrder, true);
});

test('已是模型顺序但标记为手动时，按模型排序只清除标记并进入待保存', () => {
  const client = clientHarness(view({ manualOrder: true, models: [{ id: 'qoder-cn/a', name: 'Alpha' }, { id: 'trae-cn/b', name: 'Beta' }] }));
  const original = client.states[0].config.models;
  button(client.render(), '按模型排序').props.onClick();
  assert.equal(client.states[0].config.models, original);
  assert.equal(client.states[0].config.manualOrder, false);
  assert.equal(client.states[1], true);
});

test('侧栏入口显示规则：自动模式仅在没有模型时显示，固定模式不看清单，正在查看时保留，配置未知不显示', () => {
  const { sidebarVisible } = clientHarness(view()).module;
  const model = { id: 'openai/gpt-5', name: 'GPT-5' };
  assert.equal(sidebarVisible(undefined, false), false);
  assert.equal(sidebarVisible(undefined, true), true);
  assert.equal(sidebarVisible(resolveConfig({}), false), true);
  assert.equal(sidebarVisible(resolveConfig({ models: [model] }), false), false);
  assert.equal(sidebarVisible(resolveConfig({ models: [model] }), true), true);
  assert.equal(sidebarVisible(resolveConfig({ sidebarEntry: 'always', models: [model] }), false), true);
  assert.equal(sidebarVisible(resolveConfig({ sidebarEntry: 'never' }), false), false);
  assert.equal(resolveConfig({}).sidebarEntry, 'auto');
  assert.throws(() => resolveConfig({ sidebarEntry: 'hidden' }), /侧边栏入口/);
});

test('宿主声明侧栏槽位时注册整页和入口行；保存模型后自动隐藏，改为始终显示或隐藏立即生效', async () => {
  const model = { id: 'openai/gpt-5', name: 'GPT-5' };
  const posts = [];
  let saved = resolveConfig();
  const client = clientHarness(view(), async (_url, options) => {
    if (options?.method !== 'POST') return response(view());
    const body = JSON.parse(options.body);
    posts.push(body);
    saved = resolveConfig(body.action === 'patch' ? { ...saved, ...body.patch } : body.config);
    return response({ ...view(saved), sync: { ok: true, count: saved.models.length } });
  }, { sidebar: true });
  const page = client.cards.find((x) => x.meta.name === 'main');
  assert.equal(page.meta.key, 'dsh-magpie');
  assert.equal(page.component, client.module.MagpiePage);
  // 读到已保存配置前不显示入口。
  assert.equal(client.cards.some((x) => x.meta.name === 'sidebar.panellist'), false);
  await new Promise((done) => setImmediate(done));
  const rows = () => client.cards.filter((x) => x.meta.name === 'sidebar.panellist' && !x.disposed);
  assert.equal(rows().length, 1);
  assert.deepEqual([rows()[0].meta.id, rows()[0].meta.order, rows()[0].meta.label()], ['dsh-magpie', 2, 'Magpie']);
  assert.equal(rows()[0].component, client.module.MagpieGlyph);

  const option = (label) => choose(client.render(), '侧边栏入口', label);
  client.tab('偏好');
  assert.equal(option('自动').props['aria-checked'], true);
  client.tab('模型');
  button(client.render(), '手动添加模型').props.onClick();
  client.states[0] = { ...client.states[0], config: { ...client.states[0].config, models: [{ ...model, enabled: true, input: ['text'], reasoningEfforts: [] }] } };
  // 草稿不影响入口，保存后才按已保存清单隐藏。
  assert.equal(rows().length, 1);
  await button(client.render(), '保存并同步').props.onClick();
  assert.equal(posts[0].config.sidebarEntry, 'auto');
  assert.equal(rows().length, 0);

  client.tab('偏好');
  await option('显示').props.onClick();
  assert.deepEqual(posts[1], { action: 'patch', patch: { sidebarEntry: 'always' }, revision: 'revision-one' });
  assert.equal(rows().length, 1);
  await option('隐藏').props.onClick();
  assert.equal(rows().length, 0);
});

test('正在查看 Magpie 页面时保存模型不收起入口，离开后再隐藏', async () => {
  const listeners = new Set();
  let active = null;
  const layout = { panelInfo: { getSnapshot: () => ({ activePanelId: active }), subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } }, selectPanel: (id) => { active = id; } };
  const model = { id: 'openai/gpt-5', name: 'GPT-5', enabled: true, input: ['text'], reasoningEfforts: [] };
  const client = clientHarness(view(), async (_url, options) => {
    if (options?.method !== 'POST') return response(view());
    const body = JSON.parse(options.body);
    return response({ ...view(body.config), sync: { ok: true, count: 1 } });
  }, { sidebar: true, layout });
  await new Promise((done) => setImmediate(done));
  const rows = () => client.cards.filter((x) => x.meta.name === 'sidebar.panellist' && !x.disposed);
  active = 'dsh-magpie';
  for (const listener of listeners) listener();
  client.states[0] = { ...client.states[0], config: { ...client.states[0].config, models: [model] } };
  client.states[1] = true;
  await button(client.render(), '保存并同步').props.onClick();
  assert.equal(rows().length, 1);
  active = null;
  for (const listener of listeners) listener();
  assert.equal(rows().length, 0);
});

test('标题显示网关与程序状态，程序状态可跳到更新页；标签页切换内容，模型页显示数量', () => {
  const client = clientHarness({ ...view({ models: [{ id: 'a/one' }, { id: 'b/two' }] }), backend: { supported: true, installed: true, version: '0.1.1', latest: { version: '0.1.2' }, updateAvailable: true } });
  const chips = () => nodes(client.render(), (n) => n.props.className?.split(' ').includes('chip'));
  const label = (node) => node.children.flat().map((c) => typeof c === 'string' ? c : c?.children?.join('') ?? '').join('');
  assert.match(label(chips()[0]), /正在检查网关/);
  // 网关状态在更新区块之后的状态位。
  client.states[11] = { online: true, version: '0.1.1' };
  assert.equal(chips()[0].props.className, 'chip ok');
  assert.match(label(chips()[0]), /网关在线 0\.1\.1/);
  client.states[11] = { online: false };
  assert.match(label(chips()[0]), /网关未连接/);
  assert.match(label(chips()[1]), /Magpie 0\.1\.1.*可升级到 0\.1\.2/);
  const tabs = () => nodes(client.render(), (n) => n.props.role === 'tab');
  assert.deepEqual(tabs().filter((n) => n.props['aria-selected']).map((n) => n.children[0]), ['模型']);
  assert.equal(tabs()[0].children[1].children[0], 2);
  assert.equal(nodes(tabs().find((n) => n.children[0] === '更新'), (n) => n.props.className === 'mark').length, 1, '有可升级版本时更新页带标记');
  chips()[1].props.onClick();
  assert.deepEqual(tabs().filter((n) => n.props['aria-selected']).map((n) => n.children[0]), ['更新']);
  assert.ok(button(client.render(), '升级 Magpie'));
  assert.equal(button(client.render(), '从 Magpie 同步'), undefined);
});

test('去掉「默认排序」按钮，排序只保留按模型和按供应商，且不再请求目录顺序', () => {
  const requests = [];
  const client = clientHarness(view({ models: [{ id: 'p/c' }, { id: 'p/a' }, { id: 'p/b' }] }), async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return response({ ok: true });
  });
  assert.equal(button(client.render(), '默认排序'), undefined, '默认排序按钮已移除');
  const hint = () => nodes(client.render(), (n) => n.type === 'p' && n.children.includes(client.module.zh.manualOrder)).length;
  button(client.render(), '按供应商排序').props.onClick();
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['p/a', 'p/b', 'p/c']);
  assert.equal(client.states[0].config.manualOrder, true, '按供应商排序算手动顺序');
  assert.equal(hint(), 1);
  button(client.render(), '按模型排序').props.onClick();
  assert.equal(client.states[0].config.manualOrder, false, '完整清单按模型排序恢复自动排序');
  assert.equal(hint(), 0);
  assert.deepEqual(requests, [], '排序在本地完成，不再读取目录顺序');
});

test('搜索或分类筛选后按模型排序只算手动顺序，不清除自动排序标记之外的东西', () => {
  const client = clientHarness(view({ models: [{ id: 'p/c' }, { id: 'p/a' }, { id: 'local/x' }] }));
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'p/' } });
  button(client.render(), '按模型排序').props.onClick();
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['p/a', 'p/c', 'local/x'], '只重排可见模型');
  assert.equal(client.states[0].config.manualOrder, true, '筛选状态下排序记为手动');
});

test('拖动手柄可用上下方向键移动，搜索时跳过隐藏模型，首尾不再移动', () => {
  const client = clientHarness(view({ models: ['a', 'hidden', 'b', 'c'].map((id) => ({ id })) }));
  const key = (index, value) => { const event = { key: value, prevented: false, preventDefault() { this.prevented = true; } }; handles(client.render())[index].props.onKeyDown(event); return event; };
  assert.equal(key(0, 'ArrowUp').prevented, false);
  assert.equal(key(0, 'ArrowDown').prevented, true);
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['hidden', 'a', 'b', 'c']);
  assert.equal(client.states[0].config.manualOrder, true);
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: 'b' } });
  // 只剩 b 可见：没有相邻的可见模型。
  assert.equal(key(0, 'ArrowUp').prevented, false);
  nodes(client.render(), (n) => n.props.type === 'search')[0].props.onChange({ target: { value: '' } });
  key(3, 'ArrowUp');
  assert.deepEqual(client.states[0].config.models.map((m) => m.id), ['hidden', 'a', 'c', 'b']);
  assert.equal(key(0, 'Enter').prevented, false);
});

test('动效：减少动态效果时全关，滑块要求锚点定位，换页签与计数变化重建节点，只有被点的按钮转圈', async () => {
  let release;
  const client = clientHarness(view({ models: [{ id: 'a/one' }, { id: 'b/two', enabled: false }] }),
    () => new Promise((resolve) => { release = () => resolve(response({ ...view(), sync: { ok: true, count: 1 } })); }));
  const css = client.styles[0];
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{\.dsm-mp,[^}]*\{animation:none!important;transition:none!important\}\}/);
  const anchored = css.slice(css.indexOf('@supports (anchor-name:--a) and (anchor-scope:--a)'));
  assert.match(anchored, /anchor-scope:--dsm-mp-tab/);
  assert.match(anchored, /anchor-scope:--dsm-mp-seg/);
  assert.ok([...css.matchAll(/@keyframes ([\w-]+)/g)].every(([, name]) => name.startsWith('dsm-mp-')));
  const panel = () => nodes(client.render(), (n) => n.props.role === 'tabpanel')[0];
  const listCount = () => nodes(client.render(), (n) => n.props.className === 'count' && n.type === 'span')[1];
  assert.equal(panel().props.key, 'models');
  assert.equal(listCount().props.key, '1/2');
  nodes(client.render(), (n) => n.props.className === 'model-select')[1].children[0].props.onChange({ target: { checked: true } });
  assert.equal(listCount().props.key, '2/2');
  const saving = button(client.render(), '保存并同步').props.onClick();
  assert.equal(button(client.render(), '处理中…').props['aria-busy'], true);
  assert.equal(button(client.render(), '从 Magpie 同步').props['aria-busy'], false);
  assert.equal(button(client.render(), '从 Magpie 同步').props.disabled, true);
  release();
  await saving;
  assert.equal(button(client.render(), '保存并同步').props['aria-busy'], false);
  client.tab('偏好');
  assert.equal(panel().props.key, 'preferences');
});

test('程序路径与输入框或占位符相同时不重复显示，解析出不同路径时才列出', () => {
  const exe = resolve('Magpie.exe');
  const client = clientHarness({ ...view(), backend: { supported: true, installed: true, version: '0.1.1', path: exe, defaultPath: exe } });
  client.tab('更新');
  const pathLine = () => nodes(client.render(), (n) => n.props.className === 'hint backend-path');
  assert.equal(pathLine().length, 0);
  field(client.render(), 'Magpie 程序路径').props.onChange({ target: { value: exe } });
  client.states[0].backend.path = exe;
  assert.equal(pathLine().length, 0);
  client.states[0].config.magpiePath = resolve('portable');
  client.states[0].backend.path = resolve('portable', 'Magpie.exe');
  assert.deepEqual(pathLine()[0].children, [resolve('portable', 'Magpie.exe')]);
});

test('详情页把面板提到 README 上方，规则只作用于本插件', () => {
  assert.ok(clientHarness(view()).styles[0].includes('[data-plugin-detail="@zhiqiangme/dsh-magpie"] section[data-plugin-config]{order:-1}'));
});

test('详情页首次挂载面板时回到顶部，同页重新挂载不打断滚动', () => {
  const attach = clientHarness(view()).render().props.ref;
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

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, map };
}

function pageHarness(fetchImpl, { localStorage = memoryStorage(), sidebar = true, layout } = {}) {
  let registration, index = 0;
  const states = [], effects = [], prevDeps = [];
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: (fallback) => {
      const i = index++;
      if (!(i in states)) states[i] = typeof fallback === 'function' ? fallback() : fallback;
      return [states[i], (value) => { states[i] = typeof value === 'function' ? value(states[i]) : value; }];
    },
    useRef: (fallback) => { const i = index++; if (!(i in states)) states[i] = { current: fallback }; return states[i]; },
    useEffect: (fn, deps) => { const i = index++; effects.push({ i, fn, deps }); },
    useLayoutEffect() {},
    useCallback: (fn) => fn,
  };
  const window = { crypto: globalThis.crypto, localStorage, __ModuleLoader__: { load: (v) => { registration = v; } } };
  const document = { querySelector: () => null, createElement: () => ({ dataset: {} }), head: { appendChild() {} } };
  new Function('window', 'document', 'fetch', readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'))(window, document, fetchImpl);
  const module = registration.factory((id) => { if (id === 'react') return React; throw new Error(`Unexpected dependency ${id}`); });
  const t = (key, values) => module.zh[key].replace(/\{(\w+)\}/g, (m, k) => values?.[k] ?? m);
  const cards = [];
  module.apply({
    effect: (run) => run(),
    remote: { $on: () => () => {} },
    locale: { register() {}, bind: () => t },
    slots: { inject: (name, run) => { if (name !== 'sidebar.panellist' || sidebar) run(); }, register: (meta, component) => { cards.push({ meta, component }); } },
    inject: (names, run) => { if (layout && names[0] === 'layout') run({ layout, effect: (run) => run() }); },
  });
  const { pluginUpdater } = cards[0].meta.inject();
  const renderPage = () => {
    index = 0;
    effects.length = 0;
    const tree = module.MagpiePage({ t, pluginUpdater });
    for (const { i, fn, deps } of effects) {
      const prev = prevDeps[i];
      if (!prev || !deps || deps.length !== prev.length || deps.some((d, idx) => d !== prev[idx])) {
        prevDeps[i] = deps;
        fn();
      }
    }
    return tree;
  };
  return { module, cards, localStorage, renderPage };
}

test('侧栏整页默认打开插件设置，点击打开 Magpie 页面切换到内嵌 iframe，带返回按钮并记住上次页面', async () => {
  const storage = memoryStorage();
  const requests = [];
  const p = pageHarness(async (_url, options) => {
    if (options?.method !== 'POST') return response(view());
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.action === 'web-ensure') return response({ ok: true, ready: true, proxyPath: '/plugins/dsh-magpie/ui/' });
    return response({ ok: true, opened: 'web' });
  }, { localStorage: storage });

  let tree = p.renderPage();
  const settingsWrap = () => nodes(tree, (n) => n.props.className === 'dsm-mp-page-settings')[0];
  const webWrap = () => nodes(tree, (n) => n.props.className === 'dsm-mp-web')[0];
  assert.equal(settingsWrap().props.hidden, false, '首次默认打开插件设置');
  assert.equal(webWrap().props.hidden, true);
  assert.equal(nodes(tree, (n) => n.type === 'iframe').length, 0);

  // 点击卡片传入的 onOpenPage 回调（即点击「打开 Magpie 页面」）切到内嵌网页并持久化。
  const cardEl = settingsWrap().children[0];
  assert.equal(cardEl.props.onOpenPage(), true);
  assert.equal(storage.getItem('dsh-magpie:page-view'), 'web');

  tree = p.renderPage();
  assert.equal(settingsWrap().props.hidden, true);
  assert.equal(webWrap().props.hidden, false);
  await new Promise((done) => setImmediate(done));
  tree = p.renderPage();
  assert.deepEqual(requests, [{ action: 'web-ensure' }]);
  const frame = nodes(tree, (n) => n.type === 'iframe')[0];
  assert.ok(frame);
  assert.equal(frame.props.src, '/plugins/dsh-magpie/ui/');

  // 点击顶部返回按钮回到插件设置，记住 settings，且 iframe 隐藏保活。
  button(tree, '返回插件设置').props.onClick();
  assert.equal(storage.getItem('dsh-magpie:page-view'), 'settings');
  tree = p.renderPage();
  assert.equal(settingsWrap().props.hidden, false);
  assert.equal(webWrap().props.hidden, true);
  assert.equal(nodes(tree, (n) => n.type === 'iframe').length, 1, '切回设置后 iframe 保活');

  // 切回网页视图并重新实例化（模拟重启或重进侧栏），自动记住并直接打开内嵌网页。
  cardEl.props.onOpenPage();
  const reopened = pageHarness(async (_url, options) => {
    if (options?.method !== 'POST') return response(view());
    return response({ ok: true, ready: true, proxyPath: '/plugins/dsh-magpie/ui/' });
  }, { localStorage: storage });
  let nextTree = reopened.renderPage();
  assert.equal(nodes(nextTree, (n) => n.props.className === 'dsm-mp-web')[0].props.hidden, false, '记住上次停留在 Magpie 网页');
  await new Promise((done) => setImmediate(done));
  nextTree = reopened.renderPage();
  assert.ok(nodes(nextTree, (n) => n.type === 'iframe')[0]);
  assert.ok(button(nextTree, '返回插件设置'));
});

test('内嵌页面启动失败时展示错误与重试、返回、外开按钮；详情页点击打开 Magpie 页面跳到侧栏内嵌页', async () => {
  const storage = memoryStorage({ 'dsh-magpie:page-view': 'web' });
  const calls = [];
  let failEnsure = true;
  const p = pageHarness(async (_url, options) => {
    if (options?.method !== 'POST') return response(view());
    const body = JSON.parse(options.body);
    calls.push(body);
    if (body.action === 'web-ensure' && failEnsure) return response({ ok: false, reason: '当前为托盘启动方式' }, 400);
    return response({ ok: true, ready: true, proxyPath: '/plugins/dsh-magpie/ui/' });
  }, { localStorage: storage });

  p.renderPage();
  await new Promise((done) => setImmediate(done));
  let tree = p.renderPage();
  assert.match(JSON.stringify(tree), /当前为托盘启动方式/);
  assert.ok(button(tree, '重试'));
  assert.ok(button(tree, '返回插件设置'));
  assert.ok(button(tree, '在浏览器打开'));

  failEnsure = false;
  await button(tree, '重试').props.onClick();
  tree = p.renderPage();
  assert.ok(nodes(tree, (n) => n.type === 'iframe')[0]);

  // 在插件详情页卡片点击「打开 Magpie 页面」：支持侧栏时切到侧栏整页并记为 web；无侧栏时回退外部浏览器。
  let selected = null;
  const storage2 = memoryStorage();
  const layout = { panelInfo: { getSnapshot: () => ({ activePanelId: selected }), subscribe: () => () => {} }, selectPanel: (id) => { selected = id; } };
  const withSidebar = clientHarness({ ...view(), backend: { supported: true, installed: true, version: '0.1.2' } }, async () => response(view()), { sidebar: true, layout, localStorage: storage2 });
  const detailProps = withSidebar.cards.find((c) => c.meta.name === 'plugins.bundle.config').meta.inject();
  assert.equal(detailProps.onOpenPage(), true);
  assert.equal(selected, 'dsh-magpie');
  assert.equal(storage2.getItem('dsh-magpie:page-view'), 'web');
});
