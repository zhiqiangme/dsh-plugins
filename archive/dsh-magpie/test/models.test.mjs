import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gatewayURL, KEY_REF, PROVIDER_ID, resolveConfig } from '../lib/config.js';
import { catalogModels, modelEntries, withProvider, syncModels } from '../lib/models.js';
import { fakeHost } from '../fixtures/host.mjs';
import { planAutoRoute, ROUTER_BASE_PATH } from '../lib/auto-route.js';

const manual = (extra = {}) => resolveConfig({ syncEnabled: true, autoRoute: false, models: [{ id: 'group/custom', name: '手工名称', input: ['text', 'image'], reasoningEfforts: ['low', 'high'] }], ...extra });

test('默认清单为空、同步默认开启且自动路由默认不路由；地址、协议与路由字段严格校验', () => {
  assert.deepEqual(resolveConfig().models, []);
  assert.equal(resolveConfig().syncEnabled, true, '同步默认开启');
  assert.equal(resolveConfig().autoRouteMode, 'off', '自动路由默认不路由');
  assert.equal(resolveConfig().autoRouteChannelFilter, 'exclude', '按渠道路由默认排除');
  assert.deepEqual(resolveConfig().autoRouteChannels, []);
  assert.equal(resolveConfig().autoRouteModelFilter, 'exclude', '按模型路由默认排除');
  assert.deepEqual(resolveConfig().autoRouteModels, []);
  assert.deepEqual(resolveConfig().autoRouteCustomChannels, []);
  assert.deepEqual(resolveConfig().autoRouteCustomModels, []);
  assert.equal(resolveConfig({ autoRouteMode: 'custom' }).autoRouteMode, 'custom');
  assert.equal(resolveConfig({ autoRoute: true }).autoRouteMode, 'all', '兼容旧配置显式保存的 autoRoute: true');
  assert.equal(resolveConfig({ autoRoute: false }).autoRouteMode, 'off');
  assert.throws(() => resolveConfig({ autoRoute: 'yes' }), /自动路由开关/);
  assert.throws(() => resolveConfig({ autoRouteMode: 'invalid' }), /自动路由模式/);
  assert.throws(() => resolveConfig({ autoRouteChannelFilter: 'only' }), /渠道筛选方式/);
  assert.throws(() => resolveConfig({ autoRouteModelFilter: 'only' }), /模型筛选方式/);
  assert.throws(() => resolveConfig({ autoRouteChannels: 'workbuddy' }), /自动路由渠道/);
  assert.throws(() => resolveConfig({ autoRouteChannels: [''] }), /自动路由渠道/);
  assert.throws(() => resolveConfig({ autoRouteModels: [''] }), /自动路由模型/);
  assert.throws(() => resolveConfig({ autoRouteCustomChannels: 'workbuddy' }), /自定义路由排除渠道/);
  assert.throws(() => resolveConfig({ autoRouteCustomChannels: [''] }), /自定义路由排除渠道/);
  assert.throws(() => resolveConfig({ autoRouteCustomModels: [''] }), /自定义路由排除模型/);
  assert.deepEqual(resolveConfig({ autoRouteChannels: [' workbuddy ', 'workbuddy', 'qoder-cn'] }).autoRouteChannels, ['workbuddy', 'qoder-cn']);
  assert.deepEqual(resolveConfig({ autoRouteModels: [' auto:glm-5.3 ', 'auto:glm-5.3'] }).autoRouteModels, ['auto:glm-5.3']);
  assert.deepEqual(resolveConfig({ autoRouteCustomChannels: [' trae-cn ', 'trae-cn'] }).autoRouteCustomChannels, ['trae-cn']);
  assert.deepEqual(resolveConfig({ autoRouteCustomModels: [' auto:deepseek-v4.1-flash ', 'auto:deepseek-v4.1-flash'] }).autoRouteCustomModels, ['auto:deepseek-v4.1-flash']);
  assert.equal(resolveConfig().hideSmallContext, true, '小上下文屏蔽默认开启');
  assert.throws(() => resolveConfig({ hideSmallContext: 'yes' }), /屏蔽小上下文/);
  assert.equal(resolveConfig().hideNonVision, false, '旧配置默认不屏蔽非视觉模型');
  assert.equal(resolveConfig({ hideNonVision: true }).hideNonVision, true);
  for (const hideNonVision of ['true', 1, null]) assert.throws(() => resolveConfig({ hideNonVision }), /屏蔽不支持图片/);
  assert.equal(resolveConfig().smallContextLimit, 500000, '旧配置继续使用 500K');
  assert.equal(resolveConfig({ hideSmallContext: false }).hideSmallContext, false, '旧配置显式关闭仍保留');
  assert.equal(resolveConfig({ smallContextLimit: 200000 }).smallContextLimit, 200000);
  assert.equal(resolveConfig({ smallContextLimit: 400000 }).smallContextLimit, 400000);
  for (const smallContextLimit of [0, 199999, 200001, 399999, 400001, '200000', false]) {
    assert.throws(() => resolveConfig({ smallContextLimit }), /屏蔽阈值/);
  }
  assert.equal(resolveConfig().contextWindowLimit, 500000, '模型上下文上限默认 500K');
  assert.equal(resolveConfig({ contextWindowLimit: 0 }).contextWindowLimit, 0, '0 表示不限制');
  assert.equal(resolveConfig({ contextWindowLimit: 350000 }).contextWindowLimit, 350000);
  for (const contextWindowLimit of [-1, 12.5, '500000', false, null, NaN, Infinity]) {
    assert.throws(() => resolveConfig({ contextWindowLimit }), /模型上下文上限/);
  }
  assert.equal(gatewayURL('http://127.0.0.1:3425/v1/'), 'http://127.0.0.1:3425');
  assert.equal(gatewayURL('https://relay.example/magpie/v1'), 'https://relay.example/magpie');
  for (const url of ['file:///private', 'https://user:secret@example.com', 'https://example.com?key=secret', 'https://example.com/#secret']) assert.throws(() => gatewayURL(url));
  assert.throws(() => resolveConfig({ api: 'invalid' }));
  assert.throws(() => manual({ models: [{ id: 'x' }, { id: ' x ' }] }), /重复/);
  assert.throws(() => manual({ models: [{ id: 'x', contextWindow: 10, maxTokens: 10 }] }), /最大输出/);
  assert.throws(() => manual({ models: [{ id: 'x', reasoningEfforts: ['low,high'] }] }), /思考档位/);
});

test('手工模型独立规划：保留完整 ID、排序、图像能力和实际思考档位', () => {
  const config = manual({ models: [{ id: 'provider/b', reasoningEfforts: ['high', 'max'] }, { id: 'group/a', enabled: false }, { id: 'provider/c', input: ['text', 'image'] }] });
  const entries = modelEntries(config);
  assert.deepEqual(entries.map((m) => m.id), ['provider/b', 'provider/c']);
  assert.deepEqual(entries[0].reasoningEfforts, { high: 'high', max: 'max' });
  assert.deepEqual(entries[1].input, ['text', 'image']);
  assert.equal('enabled' in entries[0], false);
  assert.equal('maxTokens' in entries[1], false, '未知限额保持未知');
});

test('模型上下文上限仅封顶超出上限的模型，保留原始清单，并在输出不小于封顶上下文时省略最大输出', () => {
  const models = [
    { id: 'workbuddy/big', name: 'Big', contextWindow: 1000000, maxTokens: 128000 },
    { id: 'workbuddy-ai/big', name: 'Big', contextWindow: 800000, maxTokens: 64000 },
    { id: 'workbuddy/small', name: 'Small', contextWindow: 200000, maxTokens: 32000 },
    { id: 'workbuddy/unknown', name: 'Unknown', maxTokens: 64000 },
  ];
  // 默认 500K 封顶：直连与自动路由均只裁剪超出上限的模型。
  const directDefault = resolveConfig({ autoRoute: false, models });
  const before = structuredClone(directDefault);
  assert.deepEqual(modelEntries(directDefault).map(({ id, contextWindow, maxTokens }) => ({ id, contextWindow, maxTokens })), [
    { id: 'workbuddy/big', contextWindow: 500000, maxTokens: 128000 },
    { id: 'workbuddy-ai/big', contextWindow: 500000, maxTokens: 64000 },
    { id: 'workbuddy/small', contextWindow: 200000, maxTokens: 32000 },
    { id: 'workbuddy/unknown', contextWindow: undefined, maxTokens: 64000 },
  ]);
  assert.deepEqual(directDefault, before, '封顶不修改插件内保存的原始上下文');

  const autoDefault = resolveConfig({ autoRoute: true, models });
  assert.deepEqual(modelEntries(autoDefault).map(({ id, contextWindow, maxTokens }) => ({ id, contextWindow, maxTokens })), [
    { id: 'auto:big', contextWindow: 500000, maxTokens: 64000 },
    { id: 'auto:small', contextWindow: 200000, maxTokens: 32000 },
    { id: 'auto:unknown', contextWindow: undefined, maxTokens: 64000 },
  ]);

  // 设为 0（不限制）自动恢复原始上游上下文。
  const unlimited = resolveConfig({ autoRoute: false, contextWindowLimit: 0, models });
  assert.deepEqual(modelEntries(unlimited).map((m) => m.contextWindow), [1000000, 800000, 200000, undefined]);

  // 自定义上限压低到不大于原 maxTokens 时省略 maxTokens，避免 llm-pi-ai 校验失败。
  const tight = resolveConfig({ autoRoute: false, contextWindowLimit: 100000, models });
  const tightEntries = modelEntries(tight);
  assert.equal(tightEntries[0].contextWindow, 100000);
  assert.equal('maxTokens' in tightEntries[0], false, '128000 >= 100000 时省略最大输出');
  assert.equal(tightEntries[1].contextWindow, 100000);
  assert.equal(tightEntries[1].maxTokens, 64000, '64000 < 100000 时保留最大输出');
  assert.equal(tightEntries[2].contextWindow, 100000);
  assert.equal(tightEntries[2].maxTokens, 32000);
  assert.equal(tightEntries[3].contextWindow, undefined);
  assert.equal(tightEntries[3].maxTokens, 64000);
});

test('Magpie 全量目录保留上游限额、能力和顺序，默认不勾选并按规范化 ID 去重', () => {
  const rows = catalogModels({ data: [{ id: 'provider/a', display_name: '真实名称', reasoning: true, context_window: 200000, max_output_tokens: 150000, modalities: { input: ['text', 'image'] }, supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] }, { id: ' provider/a ' }, { id: 'group/g', reasoning: true, reasoning_levels: ['high', 'max'] }] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '真实名称');
  assert.equal(rows[0].enabled, false);
  assert.equal(rows[0].maxTokens, 150000);
  assert.deepEqual(rows[0].input, ['text', 'image']);
  assert.deepEqual(rows[0].reasoningEfforts, ['low', 'high']);
  assert.deepEqual(rows[1].reasoningEfforts, ['high', 'max']);
  assert.deepEqual(rows.map((m) => m.id), ['provider/a', 'group/g']);
  assert.ok(rows.every((m) => !m.enabled));
  assert.throws(() => catalogModels({ invalid: [] }), /格式无效/);
  assert.throws(() => catalogModels({ data: [{ id: 'valid' }, null] }), /无效条目/);
  assert.throws(() => catalogModels({ data: [{ id: '' }] }), /模型 ID/);
  // 上游输出上限不小于上下文时只省略该项，其余字段照常导入。
  assert.deepEqual(catalogModels({ data: [{ id: 'x', context_window: 10, max_output_tokens: 10 }] })[0].contextWindow, 10);
  assert.equal('maxTokens' in catalogModels({ data: [{ id: 'x', context_window: 10, max_output_tokens: 10 }] })[0], false);
  assert.deepEqual(catalogModels({ data: [] }), []);
});

test('合并只改独立 provider，保留其它分组与自定义选项，移除不适用的默认档位', () => {
  const current = { providers: { magpie: { models: [{ id: 'native' }] }, [PROVIDER_ID]: { apiKeyEnv: KEY_REF, headers: { custom: 'keep' }, reasoning: 'max' } }, extra: 1 };
  const before = structuredClone(current);
  const result = withProvider(current, manual());
  assert.deepEqual(current, before);
  assert.deepEqual(result.config.providers.magpie, current.providers.magpie);
  assert.deepEqual(result.config.providers[PROVIDER_ID].headers, { custom: 'keep' });
  assert.equal(result.config.providers[PROVIDER_ID].reasoning, undefined);
  assert.equal(result.config.providers[PROVIDER_ID].apiKeyEnv, KEY_REF);
  assert.equal(result.config.providers[PROVIDER_ID].baseURL, 'http://127.0.0.1:3425/v1/');
  assert.equal(withProvider(current, manual({ api: 'anthropic-messages' })).config.providers[PROVIDER_ID].baseURL, 'http://127.0.0.1:3425');
  assert.equal(withProvider(current, manual({ api: 'openai-responses' })).config.providers[PROVIDER_ID].api, 'openai-responses');
  assert.throws(() => withProvider({ providers: { [PROVIDER_ID]: { apiKeyEnv: 'USER_KEY' } } }, manual()), /未覆盖/);
});

test('关闭同步或取消全部勾选会移除专属分组，不会反过来同步全部模型', () => {
  const current = withProvider({ providers: { other: { models: [{ id: 'keep' }] } } }, manual()).config;
  for (const config of [manual({ syncEnabled: false }), manual({ models: [] }), manual({ models: [{ id: 'x', enabled: false }] })]) {
    const next = withProvider(current, config).config;
    assert.equal(next.providers[PROVIDER_ID], undefined);
    assert.deepEqual(next.providers.other, current.providers.other);
  }
  assert.equal(withProvider({}, resolveConfig()).changed, false, '初次加载空清单不写配置');
});

test('离线同步手工清单：保存本机标识到凭据库，配置中仅保留引用，重复同步不写', async () => {
  const host = fakeHost();
  const config = manual();
  const result = await syncModels(config, { editor: host.editor, credentials: host.services.credentials, env: {} });
  assert.equal(result.state, 'updated');
  assert.equal(host.keys.get(KEY_REF), 'magpie-dsh');
  assert.equal(JSON.stringify(host.llm.options.config).includes('magpie-dsh'), false);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[0].name, '手工名称 Group');
  assert.equal((await syncModels(config, { editor: host.editor, credentials: host.services.credentials, env: {} })).state, 'unchanged');
  assert.equal(host.edits.length, 1);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].displayName, 'Magpie');
  // 本机占位标识留在凭据库，但切到远程时不能当作 Key 发出去。
  await assert.rejects(syncModels(manual({ baseURL: 'https://gateway.example' }), { editor: host.editor, credentials: host.services.credentials, env: {} }), /远程/);
});

test('思考档位只接受 llm-pi-ai 支持的级别；目录导入丢弃未知档位', () => {
  assert.throws(() => manual({ models: [{ id: 'x', reasoningEfforts: ['none', 'low'] }] }), /思考档位只能使用/);
  assert.throws(() => manual({ models: [{ id: 'x', reasoningEfforts: ['High'] }] }), /思考档位只能使用/);
  assert.throws(() => manual({ models: [{ id: 'x', reasoningEfforts: ['off'] }] }), /不能只有 off/);
  assert.deepEqual(manual({ models: [{ id: 'x', reasoningEfforts: ['off', 'xhigh'] }] }).models[0].reasoningEfforts, ['off', 'xhigh']);
  const rows = catalogModels({ data: [
    { id: 'codex/a', reasoning: true, supported_reasoning_levels: [{ effort: 'none' }, { effort: 'Low' }, { effort: 'xhigh' }] },
    { id: 'codex/b', reasoning: true, supported_reasoning_levels: ['none', 'off', 'auto'] },
  ] });
  assert.deepEqual(rows[0].reasoningEfforts, ['low', 'xhigh']);
  assert.deepEqual(rows[1].reasoningEfforts, [], '只剩 off 时视为不声明思考');
});

test('锁内合并保留并行添加的其它 provider', async () => {
  const host = fakeHost();
  const edit = host.editor.edit.bind(host.editor);
  host.editor.edit = async (entry, change) => { entry.options.config.providers.newUser = { models: [{ id: 'keep-new' }] }; return edit(entry, change); };
  await syncModels(manual(), { editor: host.editor, credentials: host.services.credentials, env: {} });
  assert.equal(host.llm.options.config.providers.newUser.models[0].id, 'keep-new');
});

test('远程网关缺 Key 或凭据不可写时不生成必然失败的 provider', async () => {
  const host = fakeHost();
  await assert.rejects(syncModels(manual({ baseURL: 'https://gateway.example' }), { editor: host.editor, credentials: host.services.credentials, env: {} }), /远程/);
  host.services.credentials.describe = async () => ({ writable: false });
  await assert.rejects(syncModels(manual(), { editor: host.editor, credentials: host.services.credentials, env: {} }), /不可写/);
  assert.equal(host.edits.length, 0);
  const result = await syncModels(manual(), { editor: host.editor, env: { [KEY_REF]: 'env-secret' } });
  assert.equal(result.state, 'updated');
  assert.equal(host.keys.size, 0);
});

test('自动路由写入合并条目与本机地址，开关往返修复默认模型和白名单引用', async () => {
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: [
    { id: 'a/deepseek', name: 'DeepSeek' }, { id: 'b/deepseek', name: 'DeepSeek' }, { id: 'a/glm', name: 'GLM' },
  ] });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'a/deepseek' };
  host.llm.options.config.allowedModels = [{ provider: PROVIDER_ID, model: 'a/deepseek' }, { provider: PROVIDER_ID, model: 'b/deepseek' }];
  const config = resolveConfig(host.own.options.config);
  assert.throws(() => withProvider({}, config), /本机自动路由监听尚未就绪/);
  const enabled = await syncModels(config, { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' });
  const provider = host.llm.options.config.providers[PROVIDER_ID];
  assert.equal(provider.baseURL, `http://127.0.0.1:9876${ROUTER_BASE_PATH}/v1/`);
  assert.deepEqual(provider.models.map((m) => m.id), ['auto:deepseek', 'auto:glm']);
  assert.equal(provider.models[0].name, 'DeepSeek', '展示名不再拼 Auto');
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:deepseek' });
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'auto:deepseek' }], '同款引用合并后去重');
  assert.equal(enabled.refs.state, 'updated');

  const disabled = resolveConfig({ ...config, autoRoute: false });
  await syncModels(disabled, { editor: host.editor, credentials: host.services.credentials, env: {} });
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((m) => m.id), ['a/deepseek', 'b/deepseek', 'a/glm']);
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'a/deepseek' });
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'a/deepseek' }]);

  const anthropic = withProvider({}, resolveConfig({ ...config, api: 'anthropic-messages' }), { routeOrigin: 'http://127.0.0.1:9876' });
  assert.equal(anthropic.config.providers[PROVIDER_ID].baseURL, `http://127.0.0.1:9876${ROUTER_BASE_PATH}`);
});

test('旧混合分组拆开后保留原型号引用，移除该型号也不能自动改投另一版', async (t) => {
  for (const preview of [false, true]) await t.test(preview ? '原 Preview 条目' : '原正式版条目', async () => {
    const normal = { id: 'qoder-cn/qmodel_latest', name: 'Qwen4-Max' };
    const experimental = { id: 'qoder-cn/qmodel_latest_preview', name: 'Qwen4-Max-Preview' };
    const config = resolveConfig({ autoRoute: true, models: preview ? [experimental, normal] : [normal, experimental] });
    const legacy = planAutoRoute(config, { legacyGrouping: true });
    assert.equal(legacy.entries.length, 1);
    const oldId = `auto:qwen4-max${preview ? '-preview' : ''}`;
    assert.equal(legacy.entries[0].id, oldId);
    const host = fakeHost(config);
    host.llm.options.config.providers[PROVIDER_ID] = { apiKeyEnv: KEY_REF, models: legacy.entries };
    host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: oldId };
    host.llm.options.config.allowedModels = [normal, experimental].map(({ id }) => ({ provider: PROVIDER_ID, model: id }));
    const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };
    for (let i = 0; i < 2; i++) {
      await syncModels(config, options);
      const entries = host.llm.options.config.providers[PROVIDER_ID].models;
      assert.deepEqual(entries.map(({ id }) => id).sort(), ['auto:qwen4-max', 'auto:qwen4-max-preview']);
      assert.deepEqual(entries.map(({ name }) => name).sort(), ['Qwen4-Max', 'Qwen4-Max-Preview']);
      assert.equal(host.llm.options.config.defaultModel.model, oldId);
      assert.deepEqual(host.llm.options.config.allowedModels.map(({ model }) => model), ['auto:qwen4-max', 'auto:qwen4-max-preview']);
    }
    const removed = preview ? experimental : normal;
    const remaining = resolveConfig({ ...config, models: config.models.filter(({ id }) => id !== removed.id) });
    await syncModels(remaining, { ...options, previousConfig: config });
    assert.equal(host.llm.options.config.defaultModel.model, removed.id, '保留原始失效引用，不能因旧合并分组仍有另一版而改投');
  });
});

test('按名合并后旧别名引用（auto: 前缀与裸 ID）反查到合并条目', async () => {
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: [
    { id: 'qwenwork/frontier-1', name: 'Qwen4-Max 预览版' },
    { id: 'qoder-cn/qmodel_latest', name: 'Qwen4-Max-Preview' },
  ] });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:qmodel_latest' };
  host.llm.options.config.allowedModels = [{ provider: PROVIDER_ID, model: 'qoder-cn/qmodel_latest' }, { provider: PROVIDER_ID, model: 'auto:frontier-1' }];
  const result = await syncModels(resolveConfig(host.own.options.config), { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' });
  assert.equal(result.refs.state, 'updated');
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:qwen4-max-preview' });
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'auto:qwen4-max-preview' }], '两个旧 ID 指向同一条目后去重');
});

test('旧 auto ID 由裸 ID 拼成时（大小写不同）也能迁移到新模型名 ID', async () => {
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: [
    { id: 'trae-cn/Doubao-Seed-Evolving-auto-max', name: 'Seed-Evolving (Max)' },
    { id: 'opencode-zen-free/longcat-2.5-free', name: 'LongCat 2.5 Free' },
  ] });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:doubao-seed-evolving-auto-max' };
  host.llm.options.config.allowedModels = [{ provider: PROVIDER_ID, model: 'auto:longcat-2.5' }];
  const result = await syncModels(resolveConfig(host.own.options.config), { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' });
  assert.equal(result.refs.state, 'updated');
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:seed-evolving' });
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'auto:longcat-2.5-free' }]);
});

test('普通显示名改名通过上一轮候选映射旧 auto 引用', async () => {
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: [{ id: 'qwenwork/frontier-1', name: 'Qwen4-Max 预览版' }] });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'qwenwork/frontier-1' };
  host.llm.options.config.allowedModels = [{ provider: PROVIDER_ID, model: 'qwenwork/frontier-1' }];
  const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };
  const config = resolveConfig(host.own.options.config);
  await syncModels(config, options);
  assert.equal(host.llm.options.config.defaultModel.model, 'auto:qwen4-max-preview');
  const renamed = resolveConfig({ ...config, models: [{ ...config.models[0], name: 'My Renamed Model' }] });
  const result = await syncModels(renamed, { ...options, previousConfig: config });
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((row) => row.id), ['auto:my-renamed-model']);
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:my-renamed-model' });
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'auto:my-renamed-model' }]);
  assert.equal(result.refs.state, 'updated');
});

test('关闭自动路由时名称派生 ID 映射回原始候选并去重', async () => {
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: [
    { id: 'qwenwork/frontier-1', name: 'Qwen4-Max 预览版' },
    { id: 'qoder-cn/qmodel_latest', name: 'Qwen4-Max-Preview' },
  ] });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'qoder-cn/qmodel_latest' };
  host.llm.options.config.allowedModels = [{ provider: PROVIDER_ID, model: 'qwenwork/frontier-1' }];
  const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };
  const config = resolveConfig(host.own.options.config);
  await syncModels(config, options);
  assert.equal(host.llm.options.config.defaultModel.model, 'auto:qwen4-max-preview');
  const disabled = resolveConfig({ ...config, autoRoute: false });
  const result = await syncModels(disabled, { ...options, previousConfig: config });
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'qwenwork/frontier-1' });
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'qwenwork/frontier-1' }]);
  assert.equal(result.refs.state, 'updated');
});

test('旧数字后缀迁移到稳定 ID，删除候选不会把旧引用转给同名模型', async () => {
  const rows = [
    { id: 'trae-cn/file_search_agent', name: 'search_agent_qwen_fast' },
    { id: 'trae-cn/search_agent_qwen_fast', name: 'search_agent_qwen_fast' },
  ];
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: rows });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast' };
  host.llm.options.config.allowedModels = [{ provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast-2' }];
  const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };
  const config = resolveConfig(host.own.options.config);
  await syncModels(config, options);
  const initialEntries = host.llm.options.config.providers[PROVIDER_ID].models;
  assert.deepEqual(initialEntries.map((row) => row.id), [
    'auto:search-agent-qwen-fast-51e50d5e3ce7', 'auto:search-agent-qwen-fast-f36fe7f823b5',
  ]);
  assert.equal(host.llm.options.config.defaultModel.model, initialEntries[0].id);
  assert.equal(host.llm.options.config.allowedModels[0].model, initialEntries[1].id);
  const removed = resolveConfig({ ...config, models: [config.models[1]] });
  await syncModels(removed, { ...options, previousConfig: config });
  const remaining = host.llm.options.config.providers[PROVIDER_ID].models[0].id;
  assert.equal(remaining, 'auto:search-agent-qwen-fast');
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: rows[0].id }, '已删除候选保留原始失效引用，不能静默指向剩余模型');
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: remaining }], '剩余候选的旧引用跟随新 ID');
});

test('Seed-Evolving 合并后迁移旧哈希和数字分组引用，白名单去重且重复同步稳定', async (t) => {
  for (const legacyIds of [false, true]) await t.test(legacyIds ? '旧数字 ID' : '旧哈希 ID', async () => {
    const config = resolveConfig({ autoRoute: true, models: [
      { id: 'trae-cn/Doubao-Seed-Evolving-auto-max', name: 'Seed-Evolving (Max)', input: ['text', 'image'], contextWindow: 1000000 },
      { id: 'trae-cn/Doubao-Seed-Evolving-max', name: 'Seed-Evolving (Max)', input: ['text', 'image'], contextWindow: 1000000 },
    ] });
    const host = fakeHost(config);
    const previous = planAutoRoute(config, { legacyIds, legacyGrouping: true });
    assert.equal(previous.entries.length, 2);
    host.llm.options.config.providers[PROVIDER_ID] = { apiKeyEnv: KEY_REF, models: previous.entries };
    host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: previous.entries[1].id };
    host.llm.options.config.allowedModels = previous.entries.map(({ id }) => ({ provider: PROVIDER_ID, model: id }));
    const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };
    for (let i = 0; i < 2; i++) {
      const result = await syncModels(config, options);
      assert.notEqual(result.refs.state, 'failed');
      assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((row) => row.id), ['auto:seed-evolving']);
      assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:seed-evolving' });
      assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'auto:seed-evolving' }]);
      assert.deepEqual(host.own.options.config, config, '不改模型名称、原始 ID、勾选或配置');
    }
  });
});

test('Auto 与豆包 Pro 别名合并后迁移旧引用，高速版引用不改到普通版', async () => {
  const config = resolveConfig({ autoRoute: true, models: [
    { id: 'trae-cn/glm-4.7', name: 'GLM-4.7' },
    { id: 'trae-cn/glm-4.7-auto', name: 'glm-4.7-auto' },
    { id: 'trae-cn/Doubao-Seed-2.1-Pro', name: 'Seed-2.1-Pro-0915' },
    { id: 'doubao-work/doubao-2.1-pro', name: '豆包 2.1 Pro' },
    { id: 'doubao-work/kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
    { id: 'doubao-work/kimi-k3.1-pro-fast', name: 'Kimi K3.1 Pro 高速' },
  ] });
  const host = fakeHost(config);
  host.llm.options.config.providers[PROVIDER_ID] = { apiKeyEnv: KEY_REF, models: planAutoRoute(config, { legacyGrouping: true }).entries };
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:豆包-2.1-pro' };
  host.llm.options.config.allowedModels = ['auto:glm-4.7', 'auto:glm-4.7-auto', 'auto:seed-2.1-pro', 'auto:豆包-2.1-pro', 'auto:kimi-k3.1-pro-高速'].map((model) => ({ provider: PROVIDER_ID, model }));
  const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };
  for (let i = 0; i < 2; i++) {
    await syncModels(config, options);
    assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:seed-2.1-pro' });
    assert.deepEqual(host.llm.options.config.allowedModels.map((m) => m.model), ['auto:glm-4.7', 'auto:seed-2.1-pro', 'auto:kimi-k3.1-pro-高速']);
    assert.equal(host.llm.options.config.providers[PROVIDER_ID].models.length, 4);
  }
});

test('Hy4-Flash (Free)、MiniMax M4 与 Xiaomi MiMo 合并及改名后迁移旧引用，DSH 名称无尾随连字符', async () => {
  const config = resolveConfig({ autoRoute: true, models: [
    { id: 'workbuddy/hy4_flash_free', name: 'Hy4-Flash (Free)' },
    { id: 'trae-cn/hy4-flash-max', name: 'Hy4-Flash (Max)' },
    { id: 'minimax-code/MiniMax-M4', name: 'M4' },
    { id: 'workbuddy/xiaomi-mimo-v2.6-pro', name: 'Xiaomi MiMo-V2.6-Pro' },
    { id: 'mimo-app/mimo-v2.6-pro', name: 'MiMo-V2.6-Pro' },
  ] });
  const host = fakeHost(config);
  const legacy = planAutoRoute(config, { legacyGrouping: true });
  assert.deepEqual(legacy.entries.map((row) => row.id), [
    'auto:hy4-flash-(free)', 'auto:hy4-flash', 'auto:m4', 'auto:xiaomi-mimo-v2.6-pro', 'auto:mimo-v2.6-pro',
  ]);
  host.llm.options.config.providers[PROVIDER_ID] = { apiKeyEnv: KEY_REF, models: legacy.entries };
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:hy4-flash-(free)' };
  host.llm.options.config.allowedModels = [
    'auto:hy4-flash-(free)', 'auto:hy4-flash', 'auto:m4', 'auto:xiaomi-mimo-v2.6-pro', 'auto:mimo-v2.6-pro',
  ].map((model) => ({ provider: PROVIDER_ID, model }));
  const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };
  for (let i = 0; i < 2; i++) {
    await syncModels(config, options);
    assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map(({ id, name }) => [id, name]), [
      ['auto:hy4-flash', 'Hy4-Flash'],
      ['auto:minimax-m4', 'MiniMax-M4'],
      ['auto:mimo-v2.6-pro', 'MiMo-V2.6-Pro'],
    ]);
    assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:hy4-flash' });
    assert.deepEqual(host.llm.options.config.allowedModels.map((m) => m.model), [
      'auto:hy4-flash', 'auto:minimax-m4', 'auto:mimo-v2.6-pro',
    ]);
    assert.deepEqual(host.own.options.config, config, '不改写保存的模型名称、ID 或勾选');
  }
});

test('旧数字后缀与真实模型名碰撞时按 provider 实际方案迁移', async () => {
  const rows = [
    { id: 'trae-cn/file_search_agent', name: 'search_agent_qwen_fast' },
    { id: 'trae-cn/search_agent_qwen_fast', name: 'search_agent_qwen_fast' },
    { id: 'trae-cn/actual-second-agent', name: 'search_agent_qwen_fast 2' },
  ];
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: rows });
  const config = resolveConfig(host.own.options.config);
  const legacy = planAutoRoute(config, { legacyIds: true });
  assert.deepEqual(legacy.entries.map((row) => row.id), [
    'auto:search-agent-qwen-fast', 'auto:search-agent-qwen-fast-2', 'auto:search-agent-qwen-fast-2-2',
  ]);
  host.llm.options.config.providers[PROVIDER_ID] = { apiKeyEnv: KEY_REF, models: legacy.entries };
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast-2' };
  host.llm.options.config.allowedModels = [{ provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast-2-2' }];
  await syncModels(config, { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' });
  assert.deepEqual(host.llm.options.config.defaultModel, {
    provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast-f36fe7f823b5',
  }, '旧同名组必须迁移到自己的稳定 ID，不能留给真实名称以 2 结尾的模型');
  assert.deepEqual(host.llm.options.config.allowedModels, [{ provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast-2' }]);
  const defaultModel = structuredClone(host.llm.options.config.defaultModel);
  const allowedModels = structuredClone(host.llm.options.config.allowedModels);
  await syncModels(config, { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' });
  assert.deepEqual(host.llm.options.config.defaultModel, defaultModel, '稳定方案再次同步也不能被 legacy 碰撞反向抢占');
  assert.deepEqual(host.llm.options.config.allowedModels, allowedModels);
});

test('按渠道与按模型混合同步：DSH 名称区分自动路由与独立渠道，零路由时直连上游，局部切换正确迁移引用', async () => {
  const models = [
    { id: 'workbuddy/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'qoder-cn/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'trae-cn/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
    { id: 'workbuddy/deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    { id: 'qoder-cn/deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
    { id: 'workbuddy/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    { id: 'qoder-cn/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
  ];
  const host = fakeHost({ syncEnabled: true, autoRouteMode: 'off', models });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'trae-cn/deepseek-v4.1-flash' };
  host.llm.options.config.allowedModels = [
    { provider: PROVIDER_ID, model: 'workbuddy/deepseek-v4.1-flash' },
    { provider: PROVIDER_ID, model: 'qoder-cn/deepseek-v4.1-flash' },
    { provider: PROVIDER_ID, model: 'trae-cn/deepseek-v4.1-flash' },
  ];
  const options = { editor: host.editor, credentials: host.services.credentials, env: {}, routeOrigin: 'http://127.0.0.1:9876' };

  // 按渠道路由（空选择）没有任何 auto 条目，直接连 Magpie 网关，不依赖 routeOrigin。
  const emptyChannel = resolveConfig({ syncEnabled: true, autoRouteMode: 'channel', autoRouteChannelFilter: 'include', autoRouteChannels: [], models });
  const emptyPlanned = withProvider({}, emptyChannel);
  assert.equal(emptyPlanned.config.providers[PROVIDER_ID].baseURL, 'http://127.0.0.1:3425/v1/');
  assert.equal(emptyPlanned.config.providers[PROVIDER_ID].models.length, 7);

  // 按渠道路由选择 WorkBuddy + Qoder，Trae 单拎出去。
  const byChannel = resolveConfig({ syncEnabled: true, autoRouteMode: 'channel', autoRouteChannelFilter: 'include', autoRouteChannels: ['workbuddy', 'qoder-cn'], models });
  await syncModels(byChannel, options);
  const channelProvider = host.llm.options.config.providers[PROVIDER_ID];
  assert.equal(channelProvider.baseURL, `http://127.0.0.1:9876${ROUTER_BASE_PATH}/v1/`);
  assert.deepEqual(channelProvider.models.map(({ id, name }) => [id, name]), [
    ['auto:deepseek-v4.1-flash', 'DeepSeek V4.1 Flash'],
    ['trae-cn/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash Trae'],
    ['auto:deepseek-v4-flash', 'DeepSeek-V4-Flash'],
    ['auto:deepseek-v4-pro', 'DeepSeek-V4-Pro'],
  ]);
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'trae-cn/deepseek-v4.1-flash' }, '独立渠道引用保持不变');
  assert.deepEqual(host.llm.options.config.allowedModels, [
    { provider: PROVIDER_ID, model: 'auto:deepseek-v4.1-flash' },
    { provider: PROVIDER_ID, model: 'trae-cn/deepseek-v4.1-flash' },
  ], '加入自动路由的 AB 合并去重，独立的 C 保留');

  // 切换到按模型路由并排除 deepseek-v4.1-flash：flash 拆回三渠道，v4-flash 和 v4-pro 自动路由；原 auto:deepseek-v4.1-flash 引用迁回直连成员。
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:deepseek-v4.1-flash' };
  host.llm.options.config.allowedModels = [
    { provider: PROVIDER_ID, model: 'auto:deepseek-v4.1-flash' },
    { provider: PROVIDER_ID, model: 'auto:deepseek-v4-pro' },
  ];
  const byModel = resolveConfig({ syncEnabled: true, autoRouteMode: 'model', autoRouteModelFilter: 'exclude', autoRouteModels: ['auto:deepseek-v4.1-flash'], models });
  await syncModels(byModel, { ...options, previousConfig: byChannel });
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map(({ id, name }) => [id, name]), [
    ['workbuddy/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash WorkBuddy'],
    ['qoder-cn/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash Qoder'],
    ['trae-cn/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash Trae'],
    ['auto:deepseek-v4-flash', 'DeepSeek-V4-Flash'],
    ['auto:deepseek-v4-pro', 'DeepSeek-V4-Pro'],
  ]);
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'workbuddy/deepseek-v4.1-flash' }, '被排除的模型从 auto 迁回其直连成员');
  assert.deepEqual(host.llm.options.config.allowedModels, [
    { provider: PROVIDER_ID, model: 'workbuddy/deepseek-v4.1-flash' },
    { provider: PROVIDER_ID, model: 'auto:deepseek-v4-pro' },
  ], '仍在自动路由中的模型保持 auto 引用');

  // 切换到自定义路由：同时排除 Trae 渠道与 DeepSeek V4.1 Flash 模型，冲突时以不路由为准。
  const customCfg = resolveConfig({
    syncEnabled: true, autoRouteMode: 'custom',
    autoRouteCustomChannels: ['trae-cn'],
    autoRouteCustomModels: ['auto:deepseek-v4.1-flash'],
    models,
  });
  await syncModels(customCfg, { ...options, previousConfig: byModel });
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map(({ id, name }) => [id, name]), [
    ['workbuddy/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash WorkBuddy'],
    ['qoder-cn/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash Qoder'],
    ['trae-cn/deepseek-v4.1-flash', 'DeepSeek-V4.1-Flash Trae'],
    ['auto:deepseek-v4-flash', 'DeepSeek-V4-Flash'],
    ['auto:deepseek-v4-pro', 'DeepSeek-V4-Pro'],
  ]);
  // 切换到自定义路由：排除 MiniMax Code 与未知新渠道时，不进自动路由的条目均标记供应商，与自动路由条目明确区分。
  const customWithUnknown = resolveConfig({
    syncEnabled: true, autoRouteMode: 'custom',
    autoRouteCustomChannels: ['minimax-code', 'new-relay'],
    models: [
      { id: 'workbuddy/minimax-m4', name: 'MiniMax-M4' },
      { id: 'minimax-code/m4', name: 'M4' },
      { id: 'new-relay/glm-5.3', name: 'GLM-5.3' },
      { id: 'workbuddy/glm-5.3', name: 'GLM-5.3' },
    ],
  });
  assert.deepEqual(modelEntries(customWithUnknown).map(({ id, name }) => [id, name]), [
    ['auto:minimax-m4', 'MiniMax-M4'],
    ['minimax-code/m4', 'MiniMax-M4 MiniMax Code'],
    ['new-relay/glm-5.3', 'GLM-5.3 New-Relay'],
    ['auto:glm-5.3', 'GLM-5.3'],
  ]);
  // 自定义路由下全部排除时零路由直连 Magpie 网关，不依赖 routeOrigin。
  const customAllDirect = resolveConfig({
    syncEnabled: true, autoRouteMode: 'custom',
    autoRouteCustomChannels: ['workbuddy', 'qoder-cn', 'trae-cn'],
    models,
  });
  assert.equal(withProvider({}, customAllDirect).config.providers[PROVIDER_ID].baseURL, 'http://127.0.0.1:3425/v1/');
});
