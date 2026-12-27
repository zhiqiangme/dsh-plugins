/**
 * 将 DSH 新建主会话的默认权限模式自动切换为「自动审查」（auto）。
 *
 * 为什么不能写进 DSH 原生的 `permission.defaultPreset`：
 *   DSH 的 `PermissionPresetService` 把 `auto` 保留为动态会话级预设，明确拒绝将其写入静态
 *   `defaultPreset` 配置（写入后宿主会抛出 `unknown default preset "auto"`）。
 *
 * 因此本模块在 `agent/created` 边界介入：仅对真正新建的空白主会话调用
 * `permissionPresets.set(session, 'auto')`，严格避开历史会话恢复（resume）、Fork 派生
 * （isSeeded）与一切派生会话（DSH 协议约定只有普通主会话省略 `header.origin`：
 * 0.2.x 的 'subagent' / 'side'，0.3.0 起新增的 'rewind' 等都不应改写权限）。
 *
 * 同时兼容启动竞态：若 DSH 刚启动时首个空白会话早于本插件或内置 `experimental-auto-review`
 * 注册完成，会在插件挂载与 `permission-presets/catalog-changed` 时对未处理过的纯空白初始
 * 会话补切一次；已处理过的会话记入 WeakSet，用户后续手动切换模式时绝不覆盖。
 */

export const AUTO_PRESET = 'auto';

/** 只要日志里出现过这些事件，会话就已经不是全新空白会话。 */
const NON_BLANK_EVENT_TYPES = new Set([
  'user/message',
  'assistant/message',
  'turn/start',
  'session/end-seed',
]);

/** 判断内置自动审查（auto）预设当前是否已注册可用。 */
export function isAutoPresetAvailable(permissionPresets) {
  return Array.isArray(permissionPresets?.names) && permissionPresets.names.includes(AUTO_PRESET);
}

/** 安全读取会话事件快照；无接口或会话已释放时返回 undefined（调用方按不可操作处理）。 */
function readSessionEvents(session) {
  if (typeof session?.snapshotEvents !== 'function') return [];
  try {
    const events = session.snapshotEvents();
    return Array.isArray(events) ? events : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 判断一个会话是否符合「自动切为 auto」的严格准入条件。
 *
 * @param {object} session
 * @param {{ source?: string, permissionPresets?: object }} [options]
 * @returns {boolean}
 */
export function isEligibleForDefaultAuto(session, { source, permissionPresets } = {}) {
  if (!session || typeof session !== 'object') return false;
  // 只作用于新启动的会话；resume / compact / clear 等恢复路径一律保持原权限。
  if (source !== undefined && source !== 'startup') return false;

  const header = session.header ?? {};
  if (header.isSeeded === true) return false;
  // 0.3.0 起 SessionOrigin 扩展为 'subagent' | 'side' | 'rewind'；这里按协议排除所有带
  // origin 的派生会话，避免以后新增来源时又漏掉一类。
  if (header.origin !== undefined && header.origin !== null && header.origin !== '') return false;

  const events = readSessionEvents(session);
  if (events === undefined) return false;

  const presetEvents = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    if (NON_BLANK_EVENT_TYPES.has(event.type)) return false;
    if (event.type === 'permission/preset') presetEvents.push(event);
  }

  // 超过 1 条预设事件说明用户或上层已经切换过模式，不能覆盖。
  if (presetEvents.length > 1) return false;
  if (presetEvents.length === 1) {
    const recorded = presetEvents[0]?.data?.preset;
    // 已经是 auto 时无需重复写入。
    if (recorded === AUTO_PRESET) return false;
    // 只有单条预设恰好等于宿主默认预设（由 pinInitialPermission 写入）时才替换；
    // 若调用方显式指定了其他预设，尊重其选择。
    const hostDefault = safeDefaultPreset(permissionPresets);
    if (hostDefault !== undefined && recorded !== hostDefault) return false;
  }

  return true;
}

/** 安全读取宿主当前的静态默认预设名。 */
export function safeDefaultPreset(permissionPresets) {
  try {
    const value = permissionPresets?.defaultPreset;
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 安装「默认模式设为自动审查」的运行时协调器。
 *
 * @param {object} ctx Cordis Context
 * @param {{ isEnabled: () => boolean, logger?: object }} options
 */
export function installDefaultAutoReview(ctx, { isEnabled, logger }) {
  const handled = new WeakSet();
  /** 启动时因 auto-review 尚未注册而暂存的纯空白初始会话。 */
  const pending = new Set();

  let permissionPresets;

  const tryApply = (session, source) => {
    if (!session || handled.has(session)) return false;
    // 延迟补切和扫描都按 startup 处理，必须在丢失原始来源前排除恢复会话。
    // 开关关闭时创建的会话也不应在之后打开开关时被追溯修改。
    if (!isEnabled() || (source !== undefined && source !== 'startup')) {
      handled.add(session);
      pending.delete(session);
      return false;
    }
    if (!permissionPresets || typeof permissionPresets.set !== 'function') {
      pending.add(session);
      return false;
    }
    if (!isAutoPresetAvailable(permissionPresets)) {
      // 内置自动审查插件尚未就绪（或未启用）；暂存以待启动期 catalog-changed 补切。
      if (isEligibleForDefaultAuto(session, { source, permissionPresets })) {
        pending.add(session);
      } else {
        handled.add(session);
      }
      return false;
    }

    handled.add(session);
    pending.delete(session);

    if (!isEligibleForDefaultAuto(session, { source, permissionPresets })) {
      return false;
    }

    try {
      const current = typeof permissionPresets.current === 'function'
        ? permissionPresets.current(session)
        : undefined;
      if (current === AUTO_PRESET) return false;
      permissionPresets.set(session, AUTO_PRESET);
      return true;
    } catch (error) {
      logger?.warn?.(
        `[dsh-auto-review] 将新会话设为自动审查失败（已保留原默认模式）：${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  };

  const flushPending = () => {
    if (!permissionPresets || !isAutoPresetAvailable(permissionPresets)) return;
    for (const session of [...pending]) {
      pending.delete(session);
      tryApply(session, 'startup');
    }
  };

  const scanExistingAgents = () => {
    let agents;
    try {
      agents = ctx.get?.('agents') ?? ctx.agents;
    } catch {
      agents = undefined;
    }
    if (typeof agents?.list !== 'function') return;
    for (const agent of agents.list()) {
      if (agent?.session) tryApply(agent.session, 'startup');
    }
  };

  // 以 prepend + 同步 snapshotEvents 注册：DSH 0.3.0 的 agent/created 事件带 `{ prepend: true }`，
  // 与内置 dsh-experimental-auto-review 一致，确保在 PermissionPresetService.pinInitialPermission
  // 之前写入 auto，让会话日志干净无多余的中间预设事件；即使顺序相反也能安全覆盖初始默认。
  ctx.effect(() => {
    const offCreated = ctx.on('agent/created', (payload) => {
      const session = payload?.agent?.session;
      if (!session) return;
      tryApply(session, payload?.source);
    }, { global: true, prepend: true });

    const offDisposed = ctx.on('session/disposed', (session) => {
      pending.delete(session);
    }, { global: true });

    const offAgentDisposed = ctx.on('agent/disposed', (payload) => {
      if (payload?.agent?.session) pending.delete(payload.agent.session);
    }, { global: true });

    const offCatalog = ctx.on('permission-presets/catalog-changed', () => {
      flushPending();
      if (isAutoPresetAvailable(permissionPresets)) scanExistingAgents();
    }, { global: true });

    return () => {
      offCreated?.();
      offDisposed?.();
      offAgentDisposed?.();
      offCatalog?.();
      pending.clear();
    };
  }, 'dsh-auto-review: default-mode listeners');

  const bindService = (service) => {
    permissionPresets = service;
    flushPending();
    scanExistingAgents();
  };

  if (typeof ctx.inject === 'function') {
    ctx.inject(['permissionPresets'], (scoped) => {
      const service = scoped?.permissionPresets ?? scoped?.get?.('permissionPresets');
      bindService(service);
      scoped.effect(() => () => {
        if (permissionPresets === service) permissionPresets = undefined;
      }, 'dsh-auto-review: permissionPresets binding');
    });
  } else if (ctx.permissionPresets) {
    bindService(ctx.permissionPresets);
  }

  return {
    status: () => ({
      autoAvailable: isAutoPresetAvailable(permissionPresets),
      permissionServiceAvailable: Boolean(permissionPresets),
      hostDefaultPreset: safeDefaultPreset(permissionPresets),
    }),
  };
}
