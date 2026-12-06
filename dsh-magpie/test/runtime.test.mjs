import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelManager } from '../lib/runtime.js';
import { KEY_REF, PROVIDER_ID, resolveConfig, revision } from '../lib/config.js';
import { apply } from '../lib/index.js';
import { fakeHost } from '../fixtures/host.mjs';
import { MagpieBackend } from '../lib/backend.js';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { ROUTER_PATH } from '../lib/router.js';
import { registerChannelSessions, SESSION_HEADER } from '../lib/channel-load.js';

const config = { syncEnabled: true, autoRoute: false, models: [{ id: 'manual/unlisted', name: '自己的目录' }] };
function setup(options) {
  const host = fakeHost();
  const manager = new ModelManager(host.ctx, {}, { env: {}, ...options });
  manager.routeEndpoint = { baseURL: () => 'http://127.0.0.1:9876' };
  return { ...host, manager };
}

test('DSH 的同一轮沿用渠道，故障后采用新渠道，同一会话的新一轮重新分配', async (t) => {
  const config = { autoRouteMode: 'all', models: [
    { id: 'a/model', name: 'Model', input: ['text', 'image'] },
    { id: 'b/model', name: 'Model' },
  ] };
  const host = fakeHost(config);
  const main = { id: 'main', status: 'running', session: { id: 'main', openTurnStartSeq: 0 } };
  const other = { id: 'other', status: 'running', session: { id: 'other', openTurnStartSeq: 17 } };
  host.services.agents = {
    list: () => [main, other],
    turnBoundaryOf: (session) => ({ openTurnStartSeq: session.openTurnStartSeq }),
  };
  let failB = false;
  const attempts = [];
  const manager = new ModelManager(host.ctx, config, { env: {}, backend: {}, fetchImpl: async (url, init) => {
    if (url.endsWith('/v1/magpie/quotas')) return Response.json({ data: [] });
    assert.equal(init.headers[SESSION_HEADER], undefined);
    const { model } = JSON.parse(init.body);
    attempts.push(model);
    if (failB && model === 'b/model') return Response.json({ error: { message: 'unavailable' } }, { status: 503 });
    return Response.json({ model });
  } });
  registerChannelSessions(host.ctx, manager);
  const hook = host.events.get('llm-pi-ai/request-headers')[0];
  const server = createServer((req, res) => manager.router.handle(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { manager.router.stop(); server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const baseURL = `http://127.0.0.1:${server.address().port}${ROUTER_PATH}`;
  const select = async (agent, { purpose, image = false } = {}) => {
    const headers = hook({ provider: PROVIDER_ID, baseURL, sessionId: agent.id, purpose },
      new Headers({ authorization: 'Bearer magpie-dsh', 'content-type': 'application/json' }));
    const content = image ? [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] : 'hello';
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: 'POST', headers, body: JSON.stringify({ model: 'auto:model', messages: [{ role: 'user', content }] }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).model;
  };

  assert.equal(await select(other), 'a/model');
  assert.equal(await select(main), 'b/model');
  other.session.openTurnStartSeq = null;
  assert.equal(await select(main, { purpose: 'session-title' }), 'a/model');
  assert.equal(await select(main), 'b/model', '其它对话结束、A 重新空闲后，主对话仍接着用 B');
  failB = true;
  assert.equal(await select(main), 'a/model');
  assert.deepEqual(attempts.slice(-2), ['b/model', 'a/model'], '先尝试本轮原渠道，再在故障后切换');
  failB = false;
  other.session.openTurnStartSeq = 41;
  // 保持其它对话在 A，让主对话开始新一轮后可重新选到 B。
  assert.equal(await select(other, { image: true }), 'a/model');
  assert.equal(await select(main), 'a/model', '切换后，本轮继续沿用 A');
  main.session.openTurnStartSeq = 82;
  assert.equal(await select(main), 'b/model', '同一会话仍为 running，新轮次也会重新均衡');
  assert.equal(await select(main, { image: true }), 'a/model', '原渠道不支持本次输入时改用兼容渠道');
});

test('真实路由余额不足可通过渠道状态接口查看并恢复，读取不联网且不编辑配置', async (t) => {
  const host = fakeHost({ autoRouteMode: 'all', models: [{ id: 'qoder-cn/model', name: 'Model' }] });
  let reads = 0;
  const manager = new ModelManager(host.ctx, host.own.options.config, { env: {}, backend: { describe: async () => ({}) }, fetchImpl: async (url) => {
    reads++;
    return url.endsWith('/v1/magpie/quotas') ? Response.json({ data: [] })
      : Response.json({ error: { message: '余额不足' } }, { status: 400 });
  } });
  const server = createServer((req, res) => manager.router.handle(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { manager.router.stop(); server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const before = await manager.describe();
  assert.equal(reads, 0, '读取页面不拉额度和模型目录');
  const request = () => fetch(`http://127.0.0.1:${server.address().port}${ROUTER_PATH}/chat/completions`, {
    method: 'POST', headers: { authorization: 'Bearer magpie-dsh', 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'auto:model', messages: [{ role: 'user', content: 'hello' }] }),
  });
  assert.equal((await request()).status, 400);
  const blocked = (await manager.handle({ action: 'channel-status' })).channelStatus.blocked[0];
  assert.equal(blocked.id, 'qoder-cn');
  assert.equal((await manager.describe()).channelStatus.blocked.length, 1);
  const failedReads = reads;
  assert.equal((await request()).status, 503);
  assert.equal(reads, failedReads, '停用后不再请求上游');
  await assert.rejects(manager.handle({ action: 'channel-recover', provider: blocked.id, token: 'old-token' }), (error) => error.status === 409);
  const recovered = await manager.handle({ action: 'channel-recover', provider: blocked.id, token: blocked.token });
  assert.equal(recovered.channelStatus.blocked.length, 0);
  assert.equal((await request()).status, 400);
  assert.equal((await manager.describe()).revision, before.revision);
  assert.deepEqual(host.edits, [], '恢复渠道不改写任何插件或 DSH 模型配置');
});

test('保存手工清单不拉 Magpie 目录，重建实例后仍保留', async () => {
  const host = setup({ fetchImpl: () => { throw new Error('手工保存不应该联网'); } });
  const view = await host.manager.describe();
  const result = await host.manager.handle({ action: 'save', revision: view.revision, config });
  assert.equal(result.saved, true);
  assert.equal(result.sync.ok, true);
  assert.equal(result.catalogChanges, undefined, '普通保存不产生导入统计');
  assert.equal(host.own.options.config.models[0].id, 'manual/unlisted');
  assert.equal(host.own.options.config.models[0].name, '自己的目录');
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[0].name, '自己的目录 Manual');
  const reopened = new ModelManager(host.ctx, host.own.options.config, { env: {} });
  assert.deepEqual((await reopened.describe()).config, result.config);
  assert.deepEqual(result.nativeProviders, ['magpie']);
  assert.equal(result.providerNames['workbuddy-ai'], 'WorkBuddy GL');
  assert.equal(result.providerNames.workbuddy, 'WorkBuddy');
});

test('清空程序路径后普通保存和全量同步均恢复默认目录，保留其它配置', async (t) => {
  for (const action of ['save', 'sync-catalog']) await t.test(action, async () => {
    const magpiePath = join(process.cwd(), 'previous-magpie.exe');
    const defaultPath = join(process.cwd(), 'fixture-default', 'magpie.exe');
    const host = fakeHost({ magpiePath, models: [{ id: 'manual-model' }], extraSetting: 'keep' });
    const backend = { describe: async (path) => ({ path: path || defaultPath }), settings: () => ({ available: false }) };
    const fetchImpl = async (url) => ({ ok: true, json: async () => url.endsWith('/api/hello') ? { name: 'magpie' } : { data: [{ id: 'catalog-model' }] } });
    const options = { env: {}, backend, fetchImpl };
    const manager = new ModelManager(host.ctx, host.own.options.config, options);
    const initial = await manager.describe();
    const result = await manager.handle({ action, revision: initial.revision, config: { ...initial.config, magpiePath: '' } });
    assert.equal(result.saved, true);
    assert.equal(result.sync.ok, true);
    assert.equal(Object.hasOwn(host.own.options.config, 'magpiePath'), false);
    assert.equal(result.config.magpiePath, undefined);
    assert.equal(result.backend.path, defaultPath);
    assert.equal(host.own.options.config.extraSetting, 'keep');
    assert.equal(result.config.models[0].id, action === 'save' ? 'manual-model' : 'catalog-model');
    const reopened = new ModelManager(host.ctx, host.own.options.config, options);
    const reloaded = await reopened.describe();
    assert.equal(reloaded.backend.path, defaultPath);
    assert.equal(reloaded.revision, result.revision);
    const patched = await reopened.handle({ action: 'patch', revision: reloaded.revision, patch: { closeOnExit: true } });
    assert.equal(patched.backend.path, defaultPath, '后续即时设置不能带回旧路径');
    assert.equal(Object.hasOwn(host.own.options.config, 'magpiePath'), false);
  });
});

test('两个页面保存时拒绝过期版本，保留新清单和凭据', async () => {
  const host = setup();
  const initial = await host.manager.describe();
  await host.manager.handle({ action: 'save', revision: initial.revision, config });
  await assert.rejects(host.manager.handle({ action: 'save', revision: initial.revision, config: { models: [{ id: 'stale' }] }, apiKey: 'stale-key' }), (error) => error.status === 409);
  assert.equal(host.own.options.config.models[0].id, 'manual/unlisted');
  assert.equal(host.keys.get(KEY_REF), 'magpie-dsh');
});

test('同时保存串行核对版本，只有一个相同版本的修改可生效', async () => {
  const host = setup();
  const view = await host.manager.describe();
  const results = await Promise.allSettled(['a', 'b'].map((id) => host.manager.handle({ action: 'save', revision: view.revision, config: { models: [{ id }] } })));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.status, 409);
});

test('即时开关在锁内拒绝过期或缺失的版本，不改配置、分组或 Magpie 设置', async () => {
  let lightweight = 0;
  const backend = { describe: async () => ({}), settings: () => ({ available: false }), ensureLightweight: () => { lightweight++; } };
  const host = setup({ backend });
  const initial = await host.manager.describe();
  await host.manager.handle({ action: 'save', revision: initial.revision, config });
  const latest = structuredClone([host.own.options.config, host.llm.options.config, [...host.keys]]);
  for (const revision of [initial.revision, undefined]) {
    await assert.rejects(host.manager.handle({ action: 'patch', revision, patch: { autoLightweight: true, syncEnabled: false } }), (error) => error.status === 409);
    assert.deepEqual([host.own.options.config, host.llm.options.config, [...host.keys]], latest);
  }
  // 模拟通过其它编辑入口在 configEditor 取得锁之前写入，版本必须在 change 回调里核对。
  const current = await host.manager.describe();
  const edit = host.editor.edit.bind(host.editor);
  host.editor.edit = (entry, change) => {
    host.own.options.config = { ...host.own.options.config, models: [{ id: 'changed-under-lock' }] };
    return edit(entry, change);
  };
  await assert.rejects(host.manager.handle({ action: 'patch', revision: current.revision, patch: { autoLightweight: true } }), (error) => error.status === 409);
  assert.equal(host.own.options.config.models[0].id, 'changed-under-lock');
  assert.equal(lightweight, 0);
});

test('即时开关返回本次写入的版本，不借用写入后其它页面的新版本', async () => {
  const backend = { describe: async () => ({}), settings: () => ({ available: false }) };
  const host = setup({ backend });
  const initial = await host.manager.describe();
  const edit = host.editor.edit.bind(host.editor);
  host.editor.edit = async (entry, change) => {
    await edit(entry, change);
    host.own.options.config = { ...host.own.options.config, models: [{ id: 'other-page-after-patch' }] };
  };
  const result = await host.manager.handle({ action: 'patch', revision: initial.revision, patch: { closeOnExit: true } });
  const patched = resolveConfig({ ...initial.config, closeOnExit: true });
  assert.deepEqual(result.config, patched);
  assert.equal(result.revision, revision(patched));
  assert.equal(host.own.options.config.models[0].id, 'other-page-after-patch');
  await assert.rejects(host.manager.handle({ action: 'save', revision: result.revision, config: result.config }), (error) => error.status === 409);
});

test('模型清单已保存但同步失败时如实返回，可修复后再同步', async () => {
  const host = setup();
  host.services.credentials.set = async () => { throw new Error('locked'); };
  const result = await host.manager.handle({ action: 'save', revision: (await host.manager.describe()).revision, config });
  assert.equal(result.saved, true);
  assert.equal(result.sync.ok, false);
  assert.equal(host.own.options.config.models[0].id, 'manual/unlisted');
  assert.equal(host.llm.options.config.providers[PROVIDER_ID], undefined);
  host.services.credentials.set = async (ref, value) => host.keys.set(ref, value);
  assert.equal((await host.manager.handle({ action: 'sync', revision: result.revision })).sync.ok, true);
});

test('Key 写凭据库，GET 不回显；空输入沿用，环境变量不被表单覆盖', async () => {
  const host = setup();
  await host.manager.handle({ action: 'save', revision: (await host.manager.describe()).revision, config, apiKey: 'secret-new-key' });
  const view = await host.manager.describe();
  assert.equal(host.keys.get(KEY_REF), 'secret-new-key');
  assert.equal(view.keyConfigured, true);
  assert.equal(JSON.stringify(view).includes('secret-new-key'), false);
  assert.equal(JSON.stringify(host.own.options.config).includes('secret-new-key'), false);
  await host.manager.handle({ action: 'save', revision: view.revision, config, apiKey: '' });
  assert.equal(host.keys.get(KEY_REF), 'secret-new-key');
  const envManager = new ModelManager(host.ctx, {}, { env: { [KEY_REF]: 'from-env' } });
  assert.equal((await envManager.describe()).keyWritable, false);
  await assert.rejects(envManager.handle({ action: 'save', revision: view.revision, config, apiKey: 'replace-env' }), /不可写/);
});

test('全量同步覆盖目录并保留已有勾选，新出现的模型默认不勾选', async () => {
  const calls = [];
  const host = setup({ fetchImpl: async (url) => { calls.push(url); return { ok: true, json: async () => url.endsWith('/api/hello') ? { name: 'magpie', version: 'test' } : { data: [{ id: 'workbuddy-ai/b', display_name: 'B', context_window: 1000000, max_output_tokens: 128000 }, { id: 'new/a', display_name: 'A' }] } }; } });
  host.own.options.config = { autoRoute: false, models: [{ id: 'workbuddy/disabled' }, { id: 'workbuddy-ai/b', name: '旧名字', enabled: false }, { id: 'manual' }] };
  const initial = await host.manager.describe();
  // 未完成的空手工条目会被目录修复；草稿里重新勾选的 b 必须保留，即使旧快照里它未勾选。
  const result = await host.manager.handle({ action: 'sync-catalog', revision: initial.revision, config: { ...initial.config, models: [{ id: '' }, { id: 'workbuddy-ai/b', enabled: true }] } });
  assert.equal(result.saved, true);
  assert.equal(result.sync.ok, true);
  assert.deepEqual(result.catalogChanges, { added: 1 });
  // 同步后按模型名称排序保存：A 在 B 前，与上游返回顺序无关。
  assert.deepEqual(result.config.models.map((m) => m.id), ['new/a', 'workbuddy-ai/b']);
  assert.equal(result.config.models[1].name, 'B');
  assert.equal(result.config.models[1].maxTokens, 128000);
  assert.equal(result.config.models[0].enabled, false, '新模型只加入候选清单');
  assert.equal(result.config.models[1].enabled, true, '按 ID 保留当前草稿的勾选');
  assert.equal(result.config.syncEnabled, true);
  assert.deepEqual(host.own.options.config.models, result.config.models);
  assert.equal(result.config.models[1].contextWindow, 1000000, '插件清单保留上游原始上下文');
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((m) => m.id), ['workbuddy-ai/b']);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[0].contextWindow, 500000, '同步到 DSH 时按默认 500K 上限封顶');
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[0].name, 'B WorkBuddy GL');
  assert.deepEqual(host.llm.options.config.providers.magpie.models, [{ id: 'native' }]);
  assert.deepEqual(host.llm.options.config.providers.unrelated.models, [{ id: 'keep' }]);
  assert.deepEqual(calls.map((url) => new URL(url).pathname), ['/api/hello', '/v1/models']);
  const editsBefore = host.edits.length;
  host.manager.fetch = async () => ({ ok: true, json: async () => ({ name: 'other-app' }) });
  await assert.rejects(host.manager.handle({ action: 'sync-catalog', revision: result.revision, config: result.config }), /身份/);
  assert.equal(host.edits.length, editsBefore);
});

test('导入新增按同步前已保存完整目录的 ID 比较，忽略草稿增删、同名更新和重复项，同步失败也保留统计', async () => {
  let catalog = [{ id: 'p/keep', display_name: '名字已更新' }, { id: 'p/new' }, { id: 'p/new' }];
  const host = setup({ fetchImpl: async (url) => ({ ok: true, json: async () => url.endsWith('/api/hello') ? { name: 'magpie' } : { data: catalog } }) });
  host.own.options.config = { autoRoute: false, models: [{ id: 'p/removed' }, { id: 'p/keep' }] };
  const initial = await host.manager.describe();
  const imported = await host.manager.handle({ action: 'sync-catalog', revision: initial.revision,
    config: { ...initial.config, models: [{ id: 'p/new', enabled: false }] } });
  assert.equal(imported.config.models.length, 2, '增加一个同时删除一个，总数不变');
  assert.deepEqual(imported.catalogChanges, { added: 1 }, '草稿已有但尚未保存的 new 仍是本次新导入的 ID');
  const repeated = await host.manager.handle({ action: 'sync-catalog', revision: imported.revision,
    config: { ...imported.config, models: [] } });
  assert.deepEqual(repeated.catalogChanges, { added: 0 }, '草稿删掉的已保存模型再导入，不误报新增');
  catalog = [...catalog, { id: 'p/another' }];
  host.manager.sync = async () => ({ ok: false, reason: 'DSH 暂时不可写' });
  const partial = await host.manager.handle({ action: 'sync-catalog', revision: repeated.revision, config: repeated.config });
  assert.equal(partial.saved, true);
  assert.equal(partial.sync.ok, false);
  assert.deepEqual(partial.catalogChanges, { added: 1 }, '清单已导入，DSH 同步失败不丢失新增统计');
});

test('合法空目录清空清单并移除 DSH 分组；异常目录及网络失败保留原配置', async () => {
  const host = setup();
  const saved = await host.manager.handle({ action: 'save', revision: (await host.manager.describe()).revision, config });
  const previous = structuredClone([host.own.options.config, host.llm.options.config, [...host.keys]]);
  const edits = host.edits.length;
  for (const payload of [{ wrong: [] }, { data: [{ id: 'valid' }, null] }, { data: [{ id: '' }] }, { data: [{ id: 'invalid-limit', context_window: 10.5 }] }, { data: Array.from({ length: 513 }, (_, i) => ({ id: `x${i}` })) }]) {
    host.manager.fetch = async (url) => ({ ok: true, json: async () => url.endsWith('/api/hello') ? { name: 'magpie' } : payload });
    await assert.rejects(host.manager.handle({ action: 'sync-catalog', revision: saved.revision, config: saved.config }));
    assert.deepEqual([host.own.options.config, host.llm.options.config, [...host.keys]], previous);
    assert.equal(host.edits.length, edits);
  }
  host.manager.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(host.manager.handle({ action: 'sync-catalog', revision: saved.revision, config: saved.config }), /offline/);
  assert.deepEqual([host.own.options.config, host.llm.options.config, [...host.keys]], previous);
  host.manager.fetch = async (url) => ({ ok: true, json: async () => url.endsWith('/api/hello') ? { name: 'magpie' } : { data: [] } });
  const cleared = await host.manager.handle({ action: 'sync-catalog', revision: saved.revision, config: saved.config });
  assert.deepEqual(cleared.config.models, []);
  assert.deepEqual(host.own.options.config.models, []);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID], undefined);
  assert.equal(cleared.sync.count, 0);
  assert.deepEqual(cleared.catalogChanges, { added: 0 });
});

test('全量同步下载期间其他页面修改配置时，锁内拒绝旧版本，保留新清单', async () => {
  let release, started;
  const ready = new Promise((resolve) => { started = resolve; });
  const payload = new Promise((resolve) => { release = resolve; });
  const host = setup({ fetchImpl: async (url) => ({ ok: true, json: async () => {
    if (url.endsWith('/api/hello')) return { name: 'magpie' };
    started(); return payload;
  } }) });
  const initial = await host.manager.describe();
  const pending = host.manager.handle({ action: 'sync-catalog', revision: initial.revision, config: initial.config });
  await ready;
  await host.editor.edit(host.own, () => config);
  release({ data: [{ id: 'remote' }] });
  await assert.rejects(pending, (error) => error.status === 409);
  assert.deepEqual(host.own.options.config, config);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID], undefined);
  assert.equal(host.keys.size, 0);
});

test('保存完整配置、非法模型和缺少版本都须拒绝', async () => {
  const host = setup();
  const revision = (await host.manager.describe()).revision;
  await assert.rejects(host.manager.handle({ action: 'save', revision }), /完整/);
  await assert.rejects(host.manager.handle({ action: 'save', revision, config: { models: [{ id: '' }] } }), /模型 ID/);
  await assert.rejects(host.manager.handle({ action: 'save', config }), /重新载入/);
  assert.deepEqual(host.edits, []);
});

test('插件入口立即返回，等待宿主服务，释放路由，配置热更新不重启', async () => {
  // 关掉开机启动：真实 apply 会探测用户主目录下的 Magpie，测试不能启动真实程序。
  const quiet = { ...config, autoStart: false, autoUpdate: false, dailyModels: false };
  const host = fakeHost(quiet);
  const pending = [];
  host.ctx.inject = (names, run) => pending.push({ names, run });
  assert.equal(apply(host.ctx, quiet), undefined);
  assert.equal(host.routes.length, 0);
  await pending.find((p) => p.names.includes('webServer')).run(host.ctx);
  await pending.find((p) => p.names.includes('configEditor')).run();
  assert.equal(host.routes.length, 3);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[0].id, 'manual/unlisted');
  await host.editor.edit(host.own, (raw) => ({ ...raw, syncEnabled: false }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(host.llm.options.config.providers[PROVIDER_ID], undefined, '原始配置保存应就地同步');
  await host.ctx.dispose();
  assert.equal(host.routes.length, 0);
  assert.equal(host.hooks.length, 0);
});

test('关闭后的 manager 不再接受配置写入', async () => {
  const host = setup();
  host.manager.disposed = true;
  await assert.rejects(host.manager.handle({ action: 'save', revision: (await host.manager.describe()).revision, config }), /关闭/);
});

test('保存的程序路径是目录时保存成功、卡片仍可读取；本机占位标识不算已保存 Key', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-magpie-runtime-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, 'folder.exe');
  mkdirSync(folder);
  const host = setup({ backend: new MagpieBackend({ env: { DSH_MAGPIE_BACKEND_ROOT: root }, platform: 'win32', arch: 'x64', probe: async () => '0.1.0', isRunning: async () => false }) });
  const view = await host.manager.describe();
  const saved = await host.manager.handle({ action: 'save', revision: view.revision, config: { ...config, magpiePath: folder } });
  assert.equal(saved.saved, true);
  assert.match(saved.backend.reason, /普通文件/);
  const reloaded = await host.manager.describe();
  assert.equal(reloaded.config.magpiePath, folder);
  assert.equal(host.keys.get(KEY_REF), 'magpie-dsh');
  assert.equal(reloaded.keyConfigured, false);
});

test('手动排过序时，全量同步保留卡片上的顺序，新模型按名称接在末尾，标记保留', async () => {
  const catalog = { data: [{ id: 'p/zeta', display_name: 'Zeta' }, { id: 'p/new-b', display_name: 'New B' }, { id: 'p/alpha', display_name: 'Alpha' }, { id: 'p/new-a', display_name: 'New A' }] };
  const host = setup({ fetchImpl: async (url) => ({ ok: true, json: async () => url.endsWith('/api/hello') ? { name: 'magpie' } : catalog }) });
  const initial = await host.manager.describe();
  // 卡片草稿里 Zeta 被拖到 Alpha 前；已删除的 gone 不会被带回。
  const draft = { ...initial.config, manualOrder: true, models: [{ id: 'p/zeta', enabled: true }, { id: 'p/gone' }, { id: 'p/alpha', enabled: false }] };
  const result = await host.manager.handle({ action: 'sync-catalog', revision: initial.revision, config: draft });
  assert.deepEqual(result.config.models.map((m) => m.id), ['p/zeta', 'p/alpha', 'p/new-a', 'p/new-b']);
  assert.deepEqual(result.config.models.map((m) => m.enabled), [true, false, false, false], '已有勾选与未勾选都保留，新模型不勾选');
  assert.equal(result.config.manualOrder, true);
  const automatic = await host.manager.handle({ action: 'sync-catalog', revision: result.revision, config: { ...result.config, manualOrder: false } });
  assert.deepEqual(automatic.config.models.map((m) => m.id), ['p/alpha', 'p/new-a', 'p/new-b', 'p/zeta']);
  assert.deepEqual(automatic.config.models.map((m) => m.enabled), [false, false, false, true], '自动模型顺序也按 ID 保留选择');
});

test('开关即时修改只接受白名单字段和当前版本，不带入草稿；同步开关改完立即重写分组', async () => {
  let lightweight = 0;
  // 替身程序管理：不读写真实的 Magpie 设置。
  const backend = { describe: async () => ({}), settings: () => ({ available: false }), ensureLightweight: () => { lightweight++; } };
  const host = setup({ backend });
  const before = await host.manager.describe();
  const saved = await host.manager.handle({ action: 'save', revision: before.revision, config });
  await assert.rejects(host.manager.handle({ action: 'patch', revision: saved.revision, patch: { models: [] } }), /只能直接修改/);
  await assert.rejects(host.manager.handle({ action: 'patch', revision: saved.revision, patch: {} }), /只能直接修改/);
  await assert.rejects(host.manager.handle({ action: 'patch', revision: saved.revision, patch: { sidebarEntry: 'hidden' } }), /侧边栏入口/);
  const patched = await host.manager.handle({ action: 'patch', revision: saved.revision, patch: { closeOnExit: true, sidebarEntry: 'never' } });
  assert.equal(patched.sync, undefined);
  assert.equal(host.own.options.config.closeOnExit, true);
  assert.equal(host.own.options.config.sidebarEntry, 'never');
  assert.equal(host.own.options.config.models[0].id, 'manual/unlisted', '清单不受影响');
  assert.equal(host.manager.config.closeOnExit, true);
  const lightweightResult = await host.manager.handle({ action: 'patch', revision: patched.revision, patch: { autoLightweight: true } });
  assert.equal(lightweight, 1);
  const off = await host.manager.handle({ action: 'patch', revision: lightweightResult.revision, patch: { syncEnabled: false } });
  assert.equal(off.sync.ok, true);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID], undefined);
  // 新版本号可直接用于后续保存。
  assert.equal((await host.manager.handle({ action: 'save', revision: off.revision, config: off.config })).saved, true);
});

test('列表屏蔽开关和阈值即时持久化，重建后保留且不重写 DSH 分组', async () => {
  const host = setup({ backend: { describe: async () => ({}), settings: () => ({ available: false }) } });
  const before = await host.manager.describe();
  let current = await host.manager.handle({ action: 'save', revision: before.revision, config: {
    ...config, models: [{ id: 'a/small', contextWindow: 128000 }, { id: 'a/medium', contextWindow: 200000 }],
  } });
  const provider = structuredClone(host.llm.options.config.providers[PROVIDER_ID]);
  const models = structuredClone(current.config.models);
  const edits = host.edits.length;
  await assert.rejects(host.manager.handle({ action: 'patch', revision: current.revision, patch: { smallContextLimit: 128000 } }), /屏蔽阈值/);
  const patches = [{ smallContextLimit: 200000 }, { smallContextLimit: 400000 }, { hideSmallContext: false }, { hideSmallContext: true, smallContextLimit: 500000 }, { hideNonVision: true }, { hideNonVision: false }];
  for (const patch of patches) {
    current = await host.manager.handle({ action: 'patch', revision: current.revision, patch });
    assert.equal(current.sync, undefined);
    for (const [key, value] of Object.entries(patch)) assert.equal(current.config[key], value);
    assert.deepEqual(current.config.models, models);
    assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID], provider);
    const reopened = new ModelManager(host.ctx, host.own.options.config, { env: {}, backend: host.manager.backend });
    assert.deepEqual((await reopened.describe()).config, current.config);
  }
  assert.equal(host.edits.length, edits + patches.length, '只写插件配置，不触发分组同步');
});

test('模型上下文上限即时保存并同步到 DSH 模型目录，调高或取消后自动恢复原始上下文', async () => {
  const host = setup({ backend: { describe: async () => ({}), settings: () => ({ available: false }) } });
  const before = await host.manager.describe();
  const saved = await host.manager.handle({ action: 'save', revision: before.revision, config: {
    syncEnabled: true, autoRoute: false, models: [
      { id: 'a/big', name: 'Big', contextWindow: 1000000, maxTokens: 128000 },
      { id: 'a/small', name: 'Small', contextWindow: 200000, maxTokens: 32000 },
      { id: 'a/unknown', name: 'Unknown' },
    ],
  } });
  const dshModels = () => host.llm.options.config.providers[PROVIDER_ID].models;
  assert.equal(saved.config.contextWindowLimit, 500000);
  assert.deepEqual(dshModels().map((m) => m.contextWindow), [500000, 200000, undefined]);
  assert.equal(host.own.options.config.models[0].contextWindow, 1000000, '原始上限原样保留');

  await assert.rejects(host.manager.handle({ action: 'patch', revision: saved.revision, patch: { contextWindowLimit: -1 } }), /模型上下文上限/);
  const custom = await host.manager.handle({ action: 'patch', revision: saved.revision, patch: { contextWindowLimit: 100000 } });
  assert.equal(custom.sync.ok, true);
  assert.deepEqual(dshModels().map((m) => [m.contextWindow, m.maxTokens]), [[100000, undefined], [100000, 32000], [undefined, undefined]]);

  const unlimited = await host.manager.handle({ action: 'patch', revision: custom.revision, patch: { contextWindowLimit: 0 } });
  assert.equal(unlimited.sync.ok, true);
  assert.deepEqual(dshModels().map((m) => [m.contextWindow, m.maxTokens]), [[1000000, 128000], [200000, 32000], [undefined, undefined]]);
  assert.equal(host.own.options.config.models[0].contextWindow, 1000000);
});

test('自动路由监听尚未就绪时不会把模型请求指向 DSH 网页端口', async () => {
  const host = setup();
  host.manager.routeEndpoint = undefined;
  const before = await host.manager.describe();
  const result = await host.manager.handle({ action: 'save', revision: before.revision, config: { syncEnabled: true, autoRoute: true, models: [{ id: 'a/deepseek' }] } });
  assert.deepEqual(result.sync, { ok: false, reason: '本机自动路由监听尚未就绪' });
  assert.equal(host.llm.options.config.providers[PROVIDER_ID], undefined);
});

test('自动路由模式与渠道/模型筛选即时保存并重写 provider，引用与后续版本号连续，清理旧布尔字段', async () => {
  const host = setup();
  // 模拟旧配置遗留的 autoRoute: true 字段，保存或即时修改后应自动迁到 autoRouteMode 并清理旧键。
  host.own.options.config = { autoRoute: true };
  const before = await host.manager.describe();
  assert.equal(before.config.autoRouteMode, 'all');
  const saved = await host.manager.handle({ action: 'save', revision: before.revision, config: {
    syncEnabled: true, autoRouteMode: 'off', models: [
      { id: 'workbuddy/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
      { id: 'qoder-cn/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
      { id: 'trae-cn/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
      { id: 'workbuddy/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
      { id: 'qoder-cn/deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
    ],
  } });
  assert.equal(Object.hasOwn(host.own.options.config, 'autoRoute'), false, '保存后清除废弃的旧布尔字段');
  assert.deepEqual(saved.autoRouteGroups.map((g) => [g.id, g.name, g.members.length]), [
    ['auto:deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 3],
    ['auto:deepseek-v4-pro', 'DeepSeek-V4-Pro', 2],
  ]);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].baseURL, 'http://127.0.0.1:3425/v1/');
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models.length, 5);

  // 兼容旧的布尔 patch
  const enabled = await host.manager.handle({ action: 'patch', revision: saved.revision, patch: { autoRoute: true } });
  assert.equal(enabled.config.autoRouteMode, 'all');
  assert.equal(enabled.sync.ok, true);
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((m) => m.id), ['auto:deepseek-v4.1-flash', 'auto:deepseek-v4-pro']);
  assert.match(host.llm.options.config.providers[PROVIDER_ID].baseURL, /\/plugins\/dsh-magpie\/router\/v1\/$/);

  // 按渠道路由：选择 WorkBuddy + Qoder，Trae 单独保留
  const byChannel = await host.manager.handle({
    action: 'patch', revision: enabled.revision,
    patch: { autoRouteMode: 'channel', autoRouteChannelFilter: 'include', autoRouteChannels: ['workbuddy', 'qoder-cn'] },
  });
  assert.equal(byChannel.sync.ok, true);
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((m) => m.id), [
    'auto:deepseek-v4.1-flash', 'trae-cn/deepseek-v4.1-flash', 'auto:deepseek-v4-pro',
  ]);

  // 按模型路由：排除 deepseek-v4.1-flash
  const byModel = await host.manager.handle({
    action: 'patch', revision: byChannel.revision,
    patch: { autoRouteMode: 'model', autoRouteModelFilter: 'exclude', autoRouteModels: ['auto:deepseek-v4.1-flash'] },
  });
  assert.equal(byModel.sync.ok, true);
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((m) => m.id), [
    'workbuddy/deepseek-v4.1-flash', 'qoder-cn/deepseek-v4.1-flash', 'trae-cn/deepseek-v4.1-flash', 'auto:deepseek-v4-pro',
  ]);

  // 自定义路由：同时排除 Qoder 渠道与 deepseek-v4-pro 模型，冲突时以不路由为准
  const custom = await host.manager.handle({
    action: 'patch', revision: byModel.revision,
    patch: { autoRouteMode: 'custom', autoRouteCustomChannels: ['qoder-cn'], autoRouteCustomModels: ['auto:deepseek-v4-pro'] },
  });
  assert.equal(custom.sync.ok, true);
  assert.deepEqual(host.llm.options.config.providers[PROVIDER_ID].models.map((m) => m.id), [
    'auto:deepseek-v4.1-flash', 'qoder-cn/deepseek-v4.1-flash', 'workbuddy/deepseek-v4-pro', 'qoder-cn/deepseek-v4-pro',
  ]);

  // 切回不路由：恢复直连 Magpie 网关
  const disabled = await host.manager.handle({ action: 'patch', revision: custom.revision, patch: { autoRouteMode: 'off' } });
  assert.equal(disabled.sync.ok, true);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models.length, 5);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].baseURL, 'http://127.0.0.1:3425/v1/');
});

test('网关状态检查不报错：应答为 Magpie 时在线，失败或身份不符时未连接', async () => {
  const backend = { describe: async () => ({}), settings: () => ({ available: false }) };
  let reply = async () => ({ ok: true, json: async () => ({ name: 'magpie', version: '0.1.9' }) });
  const host = setup({ backend, fetchImpl: (...args) => reply(...args) });
  assert.deepEqual((await host.manager.handle({ action: 'status' })).gateway, { online: true, version: '0.1.9' });
  reply = async () => ({ ok: true, json: async () => ({ name: 'other' }) });
  assert.deepEqual((await host.manager.handle({ action: 'status' })).gateway, { online: false });
  reply = async () => { throw new TypeError('fetch failed'); };
  assert.deepEqual((await host.manager.handle({ action: 'status' })).gateway, { online: false });
});

test('全量同步默认按模型名称排序，手动顺序时保留现有顺序；目录顺序标记与接口均已移除', async () => {
  const catalog = { data: [{ id: 'p/zeta' }, { id: 'p/new-b' }, { id: 'p/alpha' }] };
  const host = setup({ fetchImpl: async (url) => ({ ok: true, json: async () => url.endsWith('/api/hello') ? { name: 'magpie' } : catalog }) });
  const initial = await host.manager.describe();
  await host.manager.handle({ action: 'save', revision: initial.revision, config });
  await assert.rejects(host.manager.handle({ action: 'catalog-order' }), /不支持的操作/, '「默认排序」的目录顺序接口已移除');
  const current = await host.manager.describe();
  const result = await host.manager.handle({ action: 'sync-catalog', revision: current.revision, config: { ...current.config, catalogOrder: true, models: [{ id: 'p/zeta', enabled: true }, { id: 'p/new-b', enabled: false }] } });
  assert.deepEqual(result.config.models.map((m) => m.id), ['p/alpha', 'p/new-b', 'p/zeta'], '按模型名称排序，旧的目录顺序标记不再生效');
  assert.deepEqual(result.config.models.map((m) => m.enabled), [false, false, true], '保留已有选择，新模型不勾选');
  assert.equal(result.config.catalogOrder, undefined, '目录顺序标记已从配置中移除');
  const manual = await host.manager.handle({ action: 'sync-catalog', revision: result.revision, config: { ...result.config, manualOrder: true, models: [{ id: 'p/zeta' }, { id: 'p/alpha' }] } });
  assert.deepEqual(manual.config.models.map((m) => m.id), ['p/zeta', 'p/alpha', 'p/new-b'], '手动顺序保留现有顺序，新模型按名称接在末尾');
});

test('主流程保存改名和即时关闭自动路由都会迁移名称派生引用', async () => {
  const host = setup();
  const initial = await host.manager.describe();
  const saved = await host.manager.handle({ action: 'save', revision: initial.revision, config: {
    syncEnabled: true, autoRoute: true, models: [{ id: 'qwenwork/frontier-1', name: 'Qwen4-Max 预览版' }],
  } });
  assert.equal(saved.sync.ok, true);
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:qwen4-max-preview' };
  const renamed = await host.manager.handle({ action: 'save', revision: saved.revision, config: {
    ...saved.config, models: [{ ...saved.config.models[0], name: 'My Renamed Model' }],
  } });
  assert.equal(renamed.sync.ok, true);
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:my-renamed-model' });
  const disabled = await host.manager.handle({ action: 'patch', revision: renamed.revision, patch: { autoRoute: false } });
  assert.equal(disabled.sync.ok, true);
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'qwenwork/frontier-1' });
});

test('同步失败后的重试仍从最后成功配置迁移名称派生引用', async () => {
  const host = setup();
  const initial = await host.manager.describe();
  const saved = await host.manager.handle({ action: 'save', revision: initial.revision, config: {
    syncEnabled: true, autoRoute: true, models: [{ id: 'qwenwork/frontier-1', name: 'Qwen4-Max 预览版' }],
  } });
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:qwen4-max-preview' };
  const setCredential = host.services.credentials.set;
  host.services.credentials.set = async () => { throw new Error('凭据只读'); };
  const failed = await host.manager.handle({ action: 'save', revision: saved.revision, apiKey: 'new-key', config: {
    ...saved.config, models: [{ ...saved.config.models[0], name: 'My Renamed Model' }],
  } });
  assert.equal(failed.saved, true);
  assert.equal(failed.sync.ok, false);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[0].id, 'auto:qwen4-max-preview');
  host.services.credentials.set = setCredential;
  const retried = await host.manager.handle({ action: 'sync', revision: failed.revision });
  assert.equal(retried.sync.ok, true);
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[0].id, 'auto:my-renamed-model');
  assert.deepEqual(host.llm.options.config.defaultModel, { provider: PROVIDER_ID, model: 'auto:my-renamed-model' });
});

test('provider 已更新但引用修复失败时重试仍按旧方案迁移', async () => {
  const rows = [
    { id: 'trae-cn/file_search_agent', name: 'search_agent_qwen_fast' },
    { id: 'trae-cn/search_agent_qwen_fast', name: 'search_agent_qwen_fast' },
    { id: 'trae-cn/actual-second-agent', name: 'search_agent_qwen_fast 2' },
  ];
  const host = fakeHost({ syncEnabled: true, autoRoute: true, models: rows });
  host.llm.options.config.providers[PROVIDER_ID] = { apiKeyEnv: KEY_REF, models: [
    { id: 'auto:search-agent-qwen-fast' }, { id: 'auto:search-agent-qwen-fast-2' }, { id: 'auto:search-agent-qwen-fast-2-2' },
  ] };
  host.llm.options.config.defaultModel = { provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast-2' };
  const manager = new ModelManager(host.ctx, host.own.options.config, { env: {} });
  manager.routeEndpoint = { baseURL: () => 'http://127.0.0.1:9876' };
  const edit = host.editor.edit.bind(host.editor);
  let failReferences = true, providerEdits = 0;
  host.editor.edit = async (entry, change) => {
    if (failReferences && entry === host.llm) {
      providerEdits++;
      if (providerEdits === 2) throw new Error('引用写入失败');
    }
    return edit(entry, change);
  };
  const failed = await manager.sync();
  assert.equal(failed.ok, false);
  assert.match(failed.reason, /引用修复失败/);
  assert.equal(host.llm.options.config.defaultModel.model, 'auto:search-agent-qwen-fast-2');
  assert.equal(host.llm.options.config.providers[PROVIDER_ID].models[1].id, 'auto:search-agent-qwen-fast-f36fe7f823b5');
  failReferences = false;
  const retried = await manager.sync();
  assert.equal(retried.ok, true);
  assert.deepEqual(host.llm.options.config.defaultModel, {
    provider: PROVIDER_ID, model: 'auto:search-agent-qwen-fast-f36fe7f823b5',
  });
});
