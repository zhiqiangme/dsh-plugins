import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { Context, Service } from '@deepseek-ai/cordis';

function loadClientBundle() {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let registration;
  const windowObj = {
    __ModuleLoader__: {
      load(value) {
        registration = value;
      },
    },
    crypto: webcrypto,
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

test('客户端 bundle ID、插槽注册、字典类型与纯函数契约', () => {
  const { registration, exports } = loadClientBundle();
  assert.equal(registration.id, '@zhiqiangme/dsh-auto-review');
  assert.equal(exports.name, 'dsh-auto-review-client');
  assert.deepEqual(exports.inject, ['slots', 'locale', 'remote', 'configForms']);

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
      get: () => ({ subscribe: () => () => {}, getSnapshot: () => ({}) }),
    },
    remote: { $on: () => () => {} },
    slots: {
      inject(_name, cb) { cb(); },
      register(meta) { registeredSlots.push(meta); return () => {}; },
    },
  };
  exports.apply(fakeCtx);

  assert.deepEqual(
    registeredSlots.map((item) => [item.name, item.key]),
    [
      ['plugins.bundle.config', '@zhiqiangme/dsh-auto-review'],
      ['plugins.row.config', '@zhiqiangme/dsh-auto-review#dsh-auto-review'],
    ],
  );
  // 校验字典所有值必须是字符串（DSH locale.bind 不支持函数值）
  assert.equal(registeredLocales.length, 1);
  for (const [lang, dict] of Object.entries(registeredLocales[0].dicts)) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, 'string', `${lang}.${key} 必须是字符串`);
    }
  }

  // routeKey 往返，支持包含 /、@、: 等特殊字符的 provider/model ID
  const key = exports.routeKeyOf('openrouter/proxy', 'anthropic/claude-haiku@latest');
  assert.deepEqual(exports.parseRouteKey(key), {
    provider: 'openrouter/proxy',
    model: 'anthropic/claude-haiku@latest',
  });
  assert.deepEqual(exports.parseRouteKey(''), { provider: '', model: '' });

  // 半配置自动归零为跟随主模型
  assert.equal(exports.normalizeDraft({ provider: 'only-provider', model: '' }).provider, '');
  assert.equal(exports.normalizeDraft({ provider: 'p', model: 'm', reasoningEffort: 'low' }).reasoningEffort, 'low');
  assert.equal(exports.pinnedInstallSpec('26.12.11'), '@zhiqiangme/dsh-auto-review@26.12.11');
  assert.equal(exports.pinnedInstallSpec('latest'), undefined);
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
