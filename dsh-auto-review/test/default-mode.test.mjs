import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Context, Service } from '@deepseek-ai/cordis';
import {
  AUTO_PRESET,
  installDefaultAutoReview,
  isEligibleForDefaultAuto,
} from '../lib/default-mode.js';

function createSession({
  id = 'session-1',
  header = {},
  events = [],
} = {}) {
  const log = [...events];
  return {
    id,
    header: { id, ...header },
    log,
    append(type, data) {
      log.push({ seq: log.length, type, data });
    },
    snapshotEvents() {
      return [...log];
    },
  };
}

class FakePermissionPresets extends Service {
  constructor(ctx, { auto = true, defaultPreset = 'workspace-write', failSet = false } = {}) {
    super(ctx, 'permissionPresets');
    this.auto = auto;
    this.defaultPreset = defaultPreset;
    this.failSet = failSet;
    this.setCalls = [];
  }

  get names() {
    return this.auto ? ['workspace-write', 'danger-full-access', AUTO_PRESET] : ['workspace-write', 'danger-full-access'];
  }

  current(session) {
    const presetEvents = session.log.filter((event) => event.type === 'permission/preset');
    return presetEvents.at(-1)?.data?.preset ?? this.defaultPreset;
  }

  set(session, name) {
    this.setCalls.push({ sessionId: session.id, name });
    if (this.failSet) throw new Error('set failed');
    if (!this.names.includes(name)) throw new Error(`unknown preset ${name}`);
    session.append('permission/preset', { preset: name });
  }

  enableAuto() {
    this.auto = true;
    this.ctx.emit('permission-presets/catalog-changed');
  }
}

class FakeAgents extends Service {
  constructor(ctx, initial = []) {
    super(ctx, 'agents');
    this.items = [...initial];
  }

  list() {
    return [...this.items];
  }
}

test('新建空白主会话自动切换为 auto（支持在 pinInitialPermission 之前或之后运行）', async () => {
  const root = new Context();
  let perms;
  await root.plugin({
    name: 'host',
    apply(ctx) {
      perms = new FakePermissionPresets(ctx, { auto: true, defaultPreset: 'workspace-write' });
      // 模拟宿主 PermissionPresetService 的 prepend 监听
      ctx.on('agent/created', ({ agent }) => {
        const hasPreset = agent.session.log.some((e) => e.type === 'permission/preset');
        if (!hasPreset) agent.session.append('permission/preset', { preset: perms.defaultPreset });
      }, { global: true, prepend: true });
    },
  });

  await root.plugin({
    name: 'auto-review-default',
    apply(ctx) {
      installDefaultAutoReview(ctx, { isEnabled: () => true });
    },
  });

  const session = createSession({ id: 'fresh-1' });
  await root.serial('agent/created', { agent: { id: session.id, session }, source: 'startup' });
  assert.equal(perms.current(session), AUTO_PRESET);
  // 插件后注册的 prepend 排在最前，因此不会多写一条 workspace-write
  assert.deepEqual(session.log.map((e) => e.data.preset), [AUTO_PRESET]);
});

test('恢复会话、Fork、侧边对话、子代理与已有消息的会话均不被修改', () => {
  const perms = { defaultPreset: 'workspace-write' };
  const resumed = createSession({ id: 'resumed' });
  assert.equal(isEligibleForDefaultAuto(resumed, { source: 'resume', permissionPresets: perms }), false);

  const forked = createSession({ id: 'forked', header: { isSeeded: true } });
  assert.equal(isEligibleForDefaultAuto(forked, { source: 'startup', permissionPresets: perms }), false);

  const subagent = createSession({ id: 'sub', header: { origin: 'subagent' } });
  assert.equal(isEligibleForDefaultAuto(subagent, { source: 'startup', permissionPresets: perms }), false);

  const side = createSession({ id: 'side', header: { origin: 'side' } });
  assert.equal(isEligibleForDefaultAuto(side, { source: 'startup', permissionPresets: perms }), false);

  // DSH 0.3.0 新增 rewind 来源；其它未知派生来源同样不改写权限
  const rewind = createSession({ id: 'rewind', header: { origin: 'rewind' } });
  assert.equal(isEligibleForDefaultAuto(rewind, { source: 'startup', permissionPresets: perms }), false);
  const unknown = createSession({ id: 'unknown-origin', header: { origin: 'future-origin' } });
  assert.equal(isEligibleForDefaultAuto(unknown, { source: 'startup', permissionPresets: perms }), false);

  const nonBlank = createSession({
    id: 'non-blank',
    events: [{ seq: 0, type: 'user/message', data: { content: [] } }],
  });
  assert.equal(isEligibleForDefaultAuto(nonBlank, { source: 'startup', permissionPresets: perms }), false);

  const customPreset = createSession({
    id: 'explicit-other',
    events: [{ seq: 0, type: 'permission/preset', data: { preset: 'danger-full-access' } }],
  });
  assert.equal(isEligibleForDefaultAuto(customPreset, { source: 'startup', permissionPresets: perms }), false);

  const userSwitched = createSession({
    id: 'user-switched',
    events: [
      { seq: 0, type: 'permission/preset', data: { preset: 'workspace-write' } },
      { seq: 1, type: 'permission/preset', data: { preset: 'danger-full-access' } },
    ],
  });
  assert.equal(isEligibleForDefaultAuto(userSwitched, { source: 'startup', permissionPresets: perms }), false);
});

test('启动竞态：内置 auto-review 晚于初始空白会话注册时，catalog-changed 补切一次且绝不覆盖后续手动切换', async () => {
  const root = new Context();
  const initialSession = createSession({
    id: 'boot-blank',
    events: [{ seq: 0, type: 'permission/preset', data: { preset: 'workspace-write' } }],
  });
  let perms;
  await root.plugin({
    name: 'host',
    apply(ctx) {
      new FakeAgents(ctx, [{ id: initialSession.id, session: initialSession }]);
      perms = new FakePermissionPresets(ctx, { auto: false, defaultPreset: 'workspace-write' });
    },
  });

  let controller;
  await root.plugin({
    name: 'auto-review-default',
    apply(ctx) {
      controller = installDefaultAutoReview(ctx, { isEnabled: () => true });
    },
  });

  assert.equal(controller.status().autoAvailable, false);
  assert.equal(perms.current(initialSession), 'workspace-write');

  // 内置 experimental-auto-review 晚到注册 auto 预设
  perms.enableAuto();
  assert.equal(controller.status().autoAvailable, true);
  assert.equal(perms.current(initialSession), AUTO_PRESET);

  // 用户之后手动切回 workspace-write；再次广播 catalog-changed 绝不能强行改回 auto
  perms.set(initialSession, 'workspace-write');
  root.emit('permission-presets/catalog-changed');
  assert.equal(perms.current(initialSession), 'workspace-write');
});

test('权限服务晚加载时只补切新建会话，恢复的空白会话保持原权限', async () => {
  const root = new Context();
  const fresh = createSession({ id: 'fresh' });
  const resumed = createSession({ id: 'resumed' });
  await root.plugin({
    name: 'auto-review-default',
    apply(ctx) { installDefaultAutoReview(ctx, { isEnabled: () => true }); },
  });
  await root.serial('agent/created', { agent: { session: fresh }, source: 'startup' });
  await root.serial('agent/created', { agent: { session: resumed }, source: 'resume' });

  let perms;
  await root.plugin({
    name: 'late-host',
    apply(ctx) {
      new FakeAgents(ctx, [{ session: fresh }, { session: resumed }]);
      perms = new FakePermissionPresets(ctx, { defaultPreset: 'danger-full-access' });
    },
  });
  root.emit('permission-presets/catalog-changed');
  assert.equal(perms.current(fresh), AUTO_PRESET);
  assert.equal(perms.current(resumed), 'danger-full-access');
  assert.deepEqual(perms.setCalls, [{ sessionId: 'fresh', name: AUTO_PRESET }]);
});

test('开关关闭时不改动新会话，之后再打开也不追溯之前建好的空白会话', async () => {
  const root = new Context();
  let enabled = false;
  let perms;
  await root.plugin({
    name: 'host',
    apply(ctx) {
      perms = new FakePermissionPresets(ctx, { auto: true });
    },
  });
  await root.plugin({
    name: 'auto-review-default',
    apply(ctx) {
      installDefaultAutoReview(ctx, { isEnabled: () => enabled });
    },
  });

  const before = createSession({ id: 'before' });
  await root.serial('agent/created', { agent: { id: before.id, session: before }, source: 'startup' });
  assert.equal(perms.current(before), 'workspace-write');

  enabled = true;
  root.emit('permission-presets/catalog-changed');
  assert.equal(perms.current(before), 'workspace-write');

  const after = createSession({ id: 'after' });
  await root.serial('agent/created', { agent: { id: after.id, session: after }, source: 'startup' });
  assert.equal(perms.current(after), AUTO_PRESET);
});

test('permissionPresets.set 抛错时仅记录警告，不阻断会话创建', async () => {
  const root = new Context();
  const warnings = [];
  await root.plugin({
    name: 'host',
    apply(ctx) {
      new FakePermissionPresets(ctx, { auto: true, failSet: true });
    },
  });
  await root.plugin({
    name: 'auto-review-default',
    apply(ctx) {
      installDefaultAutoReview(ctx, {
        isEnabled: () => true,
        logger: { warn: (msg) => warnings.push(msg) },
      });
    },
  });

  const session = createSession({ id: 'safe-fail' });
  await assert.doesNotReject(() => root.serial('agent/created', { agent: { id: session.id, session }, source: 'startup' }));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /set failed/);
});
