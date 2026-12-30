const levels = ['max', 'xhigh', 'high', 'medium', 'low', 'minimal'];

export function chooseEffort(reasoning, target, highestFallback) {
  if (!levels.includes(target)) return;
  const supported = new Set(reasoning?.efforts?.map(item => item.id));
  if (supported.has(target)) return target;
  // 供应商的列表顺序并不统一，未知档位和 off 都不能当作最高推理等级。
  if (highestFallback) return levels.find(level => supported.has(level));
}

function sameRoute(a, b) {
  return a?.provider === b?.provider && a?.model === b?.model;
}

export function installEffort(ctx, config) {
  const states = new WeakMap();
  const lifetime = new AbortController();
  ctx.effect(() => () => lifetime.abort(), 'session defaults lifetime');

  function track(agent) {
    const { origin } = agent.session.header;
    if (!agent.model || (origin && origin !== 'subagent')) return;
    const state = { agent, route: agent.model.current(), generation: 0 };
    states.set(agent.session, state);
    return state;
  }

  async function apply(state, route, setting, signal) {
    const { agent, generation } = state;
    const target = setting.get();
    if (!route || !levels.includes(target) || route.reasoningEffort === target) return;
    // 模型元数据可能需要远程查询。限制等待时间，避免阻塞新会话的创建。
    const stop = AbortSignal.any([lifetime.signal, AbortSignal.timeout(3000), ...(signal ? [signal] : [])]);
    try {
      stop.throwIfAborted();
      // 部分适配器不响应 signal，仍须按时归还 agent/created。
      const info = await Promise.race([
        ctx.llm.resolveModelInfo(route.provider, route.model, stop),
        new Promise(resolve => stop.addEventListener('abort', () => resolve(null), { once: true })),
      ]);
      if (!info || stop.aborted) return;
      const effort = chooseEffort(info.reasoning, target, config.highestFallback.get());
      if (!effort || effort === route.reasoningEffort || target !== setting.get()) return;
      if (setting === config.switchEffort && !config.onSwitch.get()) return;
      // 快速来回切换、手动调档和恢复同一会话都可能发生在异步查询期间。
      if (states.get(agent.session) !== state || generation !== state.generation) return;
      const current = agent.model.current();
      if (!sameRoute(route, current) || current?.reasoningEffort !== route.reasoningEffort) return;
      // select 同步发布 model/selection。不能把自己的初始化写入当成手动调档。
      state.applying = true;
      try {
        agent.model.select({ provider: route.provider, model: route.model, reasoningEffort: effort });
      } finally {
        state.applying = false;
      }
    } catch (error) {
      if (!stop.aborted) ctx.logger.warn('会话推理等级保持原值', error);
    }
  }

  // 热加载只记住已有选择，不修改已打开的会话。
  for (const agent of ctx.agents.list()) track(agent);
  ctx.on('agent/created', async ({ agent, source, signal }) => {
    const state = track(agent);
    if (!state || source !== 'startup') return;
    // 子代理即使带入父会话历史，也会在启动时单独选择模型，换模型时 DSH 会清除继承的等级。
    const { origin, isSeeded } = agent.session.header;
    if (isSeeded && origin !== 'subagent') return;
    await apply(state, state.route, config.newEffort, signal);
  }, { global: true });
  ctx.on('agent/disposed', ({ agent }) => {
    if (states.get(agent.session)?.agent === agent) states.delete(agent.session);
  }, { global: true });

  ctx.on('session/event', (session, event) => {
    const state = states.get(session);
    if (!state || event.type !== 'model/selection') return;
    const switched = !sameRoute(state.route, event.data);
    state.route = event.data;
    state.generation++;
    if (state.applying || !config.onSwitch.get() || (!switched && config.allowManual.get())) return;
    void apply(state, event.data, config.switchEffort);
  }, { global: true });
}
