import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { autoConnect } from '../lib/auto-connect.js';
import { resolvePluginConfig } from '../lib/config.js';

async function fixture(t, { inherited = { searchProvider: 'deepseek-search-api' }, override = {}, legacy, installed = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'tavily-setup-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const profile = { dir, startedBundles: [] };
  const bundles = installed ? ['@zhiqiangme/dsh-tavily-search'] : [];
  await writeFile(join(dir, 'package.json'), JSON.stringify({ dsh: { profile: { bundles } } }));
  const base = { ...inherited, fetchProvider: 'http' };
  const entry = { options: { name: '@deepseek-ai/dsh-web', id: 'web', config: { ...base, ...override } } };
  const web = { entry, inherited: base, override };
  const entries = [web];
  if (legacy) entries.push({ entry: { options: { id: 'web-deepseek-api' } }, override: legacy });
  const editor = {
    configuration: () => entries,
    async edit(row, change) {
      assert.equal(row, entry);
      const current = row.options.config;
      row.options.config = change(current);
      web.override = row.options.config;
    },
  };
  const calls = [];
  const service = {
    async search(request, signal) {
      calls.push([this, request, signal]);
      return entry.options.config.searchProvider;
    },
    async searchReady() {
      return entry.options.config.searchProvider === 'dsh-tavily-search';
    },
  };
  const controller = new AbortController();
  const run = (ready) => autoConnect({
    profile,
    ready,
    editor,
    webService: service,
    providerId: 'dsh-tavily-search',
    resolved: resolvePluginConfig(),
    signal: controller.signal,
  });
  return { run, editor, web, service, calls, controller };
}

function delayEdit(editor) {
  const entered = Promise.withResolvers();
  const lock = Promise.withResolvers();
  const edit = editor.edit;
  editor.edit = async (...args) => {
    entered.resolve();
    await lock.promise;
    return edit(...args);
  };
  return { entered: entered.promise, resolve: lock.resolve };
}

test('先于 Tavily 收到就绪通知的插件也会等待选路，挂载阶段不会死锁', async (t) => {
  const { run, editor, service, calls } = await fixture(t);
  const lock = delayEdit(editor);
  let start;
  const setup = run({ onReady(fn) { start = fn; } });
  assert.equal(await service.searchReady(), false);
  const first = service.search({ query: 'early' });
  const ready = service.searchReady();
  start();
  await lock.entered;
  assert.equal(calls.length, 0);
  lock.resolve();
  await setup;
  assert.equal(await first, 'dsh-tavily-search');
  assert.equal(await ready, true);
});

test('就绪前卸载取消回调并还原宿主，不写配置', async (t) => {
  const { run, editor, service, controller } = await fixture(t);
  const original = { ...service };
  let cancelled = false;
  editor.edit = () => assert.fail('不应写配置');
  const setup = run({ onReady: () => () => { cancelled = true; } });
  controller.abort();
  await setup;
  assert.equal(cancelled, true);
  assert.deepEqual(service, original);
});

test('首次接入期间并发搜索和可用性检查等待配置生效，保留调用方和参数', async (t) => {
  const { run, editor, service, calls } = await fixture(t, { inherited: {} });
  const original = { ...service };
  const lock = delayEdit(editor);
  const setup = run();
  await lock.entered;
  const request = { query: 'test', llmProvider: 'deepseek-official' };
  const signal = new AbortController().signal;
  const ready = service.searchReady(request.llmProvider);
  const searches = [service.search(request, signal), service.search({ query: 'second' })];
  await Promise.resolve();
  assert.equal(calls.length, 0);
  lock.resolve();
  await setup;
  assert.equal(await ready, true);
  assert.deepEqual(await Promise.all(searches), ['dsh-tavily-search', 'dsh-tavily-search']);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], service);
  assert.equal(calls[0][1], request);
  assert.equal(calls[0][2], signal);
  assert.deepEqual(service, original);
});

test('排队的搜索可单独取消，等锁期间用户指定的提供方优先', async (t) => {
  const { run, editor, web, service, calls } = await fixture(t);
  const lock = delayEdit(editor);
  const setup = run();
  await lock.entered;
  const abort = new AbortController();
  const cancelled = service.search({ query: 'cancel' }, abort.signal);
  const pending = service.search({ query: 'keep' });
  abort.abort();
  await assert.rejects(cancelled, { name: 'AbortError' });
  web.override = { searchProvider: 'other' };
  web.entry.options.config = { ...web.inherited, ...web.override };
  lock.resolve();
  await setup;
  assert.equal(await pending, 'other');
  assert.equal(calls.length, 1);
});

test('卸载时立即解除等待，恢复继承的方法且不覆盖后续插件的更改', async (t) => {
  const { run, editor, service, controller, web } = await fixture(t);
  const lock = delayEdit(editor);
  const proto = { search: service.search };
  delete service.search;
  Object.setPrototypeOf(service, proto);
  const setup = run();
  await lock.entered;
  assert.equal(Object.hasOwn(service, 'search'), true);
  const pending = service.search({ query: 'test' });
  const replacement = async () => false;
  service.searchReady = replacement;
  controller.abort();
  assert.equal(Object.hasOwn(service, 'search'), false);
  assert.equal(service.searchReady, replacement);
  assert.equal(await pending, web.inherited.searchProvider);
  lock.resolve();
  await setup;
  assert.deepEqual(web.entry.options.config, web.inherited);
});

test('首次加载选择 Tavily，恢复默认后重启不再接入或暂缓搜索', async (t) => {
  const { run, web, service } = await fixture(t);
  await run();
  assert.deepEqual(web.entry.options.config, { searchProvider: 'dsh-tavily-search', fetchProvider: 'http' });
  web.entry.options.config = { ...web.inherited };
  web.override = {};
  const original = { ...service };
  const restart = run({ onReady: () => assert.fail('已初始化的配置无需等待启动') });
  assert.deepEqual(service, original);
  await restart;
  assert.deepEqual(web.entry.options.config, web.inherited);
});

test('新版 DSH 按模型线路选择默认搜索时仍可首次接入，恢复后保持动态默认', async (t) => {
  const { run, web } = await fixture(t, { inherited: {} });
  await run();
  assert.deepEqual(web.entry.options.config, { searchProvider: 'dsh-tavily-search', fetchProvider: 'http' });
  web.entry.options.config = { ...web.inherited };
  web.override = {};
  await run();
  assert.deepEqual(web.entry.options.config, { fetchProvider: 'http' });
});

test('保留显式搜索选择、部署自定义默认值、旧版接入和仅通过 overlay 加载的插件', async (t) => {
  for (const options of [
    { override: { searchProvider: 'deepseek-search-api' } },
    { inherited: {}, override: { searchProvider: 'deepseek-official' } },
    { inherited: { searchProvider: 'custom-search' } },
    { legacy: { apiKeyEnv: 'DSH_TAVILY_SEARCH_PLACEHOLDER' } },
    { installed: false },
  ]) {
    const { run, editor } = await fixture(t, options);
    editor.edit = () => assert.fail('不应写入搜索配置');
    await run();
  }
});

test('等待配置锁期间用户切换提供方时，保留新选择', async (t) => {
  const { run, web, editor } = await fixture(t);
  const edit = editor.edit;
  editor.edit = (entry, change) => {
    web.override = { searchProvider: 'deepseek-official' };
    entry.options.config = { ...web.inherited, ...web.override };
    return edit(entry, change);
  };
  await run();
  assert.equal(web.entry.options.config.searchProvider, 'deepseek-official');
});

test('DSH 写入失败后恢复原路由并可以重试首次接入', async (t) => {
  const { run, web, editor, service } = await fixture(t);
  const original = { ...service };
  const edit = editor.edit;
  editor.edit = async () => { throw new Error('Profile write failed'); };
  const setup = run();
  const pending = service.search({ query: 'test' });
  await assert.rejects(setup, /Profile write failed/);
  assert.equal(await pending, web.inherited.searchProvider);
  assert.deepEqual(service, original);
  editor.edit = edit;
  await run();
  assert.equal(web.entry.options.config.searchProvider, 'dsh-tavily-search');
});
