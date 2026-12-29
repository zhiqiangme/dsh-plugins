import { REVIEW_PURPOSE, REVIEWER_TIMEOUT_CODE, reviewTimeoutMessage, routeReview } from './review-route.js';

// RC1 在 llm/stream 前先解析辅助模型，再调用 prepareCall。两个阶段没有独立事件。
// 只装饰当前服务实例，卸载时不覆盖其他插件后来安装的方法。
function wrap(service, key, decorate) {
  const own = Object.getOwnPropertyDescriptor(service, key);
  const wrapped = decorate(service[key]);
  Object.defineProperty(service, key, { configurable: true, writable: true, value: wrapped });
  return () => {
    if (Object.getOwnPropertyDescriptor(service, key)?.value !== wrapped) return;
    if (own) Object.defineProperty(service, key, own);
    else Reflect.deleteProperty(service, key);
  };
}

async function runStage(state, run, route) {
  const { settings, signal, logger, onRecord } = state;
  const timeout = settings.reviewTimeoutMs;
  for (;;) {
    signal.throwIfAborted();
    const controller = new AbortController();
    const active = AbortSignal.any([signal, controller.signal]);
    const interrupted = Promise.withResolvers();
    const cancel = () => interrupted.reject(active.reason);
    let timer;
    try {
      if (timeout > 0) {
        const remaining = timeout - (Date.now() - state.attemptStarted);
        const error = new Error(`${REVIEWER_TIMEOUT_CODE}: ${reviewTimeoutMessage(timeout)}`);
        if (remaining <= 0) controller.abort(error);
        else timer = setTimeout(() => controller.abort(error), remaining);
      }
      active.throwIfAborted();
      active.addEventListener('abort', cancel, { once: true });
      // 不响应取消的适配器也不能占住审查链。过期的结果不会进入下一阶段。
      const work = Promise.resolve().then(() => {
        active.throwIfAborted();
        return run(active);
      });
      const result = await Promise.race([interrupted.promise, work]);
      active.throwIfAborted();
      return result;
    } catch (error) {
      const timedOut = controller.signal.aborted;
      const aborted = signal.aborted || (!timedOut && error?.name === 'AbortError');
      if (aborted || state.retriesUsed >= settings.reviewRetries) {
        onRecord({
          at: new Date().toISOString(),
          provider: route?.provider,
          model: route?.model,
          elapsedMs: Date.now() - state.started,
          outcome: aborted ? 'aborted' : timedOut ? 'timeout' : 'error',
        });
        throw active.reason ?? error;
      }
      state.retriesUsed++;
      state.attemptStarted = Date.now();
      logger.warn(`[dsh-auto-review] 审查模型${route ? '准备' : '解析'}失败，重试 ${state.retriesUsed}/${settings.reviewRetries}`);
    } finally {
      clearTimeout(timer);
      active.removeEventListener('abort', cancel);
    }
  }
}

export function installReviewPreparation({ auxiliaryModel, llm }, { getSettings, logger, onRecord }) {
  if (typeof auxiliaryModel?.select !== 'function' || typeof llm?.prepareCall !== 'function') return;
  const lifetime = new AbortController();
  const selected = new WeakMap();
  const undo = [];
  const dispose = () => {
    lifetime.abort();
    while (undo.length) {
      const restore = undo.pop();
      restore();
    }
  };
  try {
    undo.push(wrap(auxiliaryModel, 'select', original => function (...args) {
      const [task, warn, primary, signal] = args;
      // 内置审查传入会话模型快照。测试按钮使用惰性回调，已有自己的独立超时。
      if (lifetime.signal.aborted || task?.id !== REVIEW_PURPOSE || typeof primary !== 'object'
          || !primary || !(signal instanceof AbortSignal)) return original.apply(this, args);
      const started = Date.now();
      const state = {
        settings: getSettings(), started, attemptStarted: started, retriesUsed: 0, logger, onRecord,
        signal: AbortSignal.any([signal, lifetime.signal]),
      };
      return runStage(state, active => original.call(this, task, warn, primary, active)).then(selection => {
        selected.set(signal, { state, selection });
        return selection;
      });
    }));
    undo.push(wrap(llm, 'prepareCall', original => function (...args) {
      const [config, signal, configure] = args;
      const match = selected.get(signal);
      // 同一审查的三个阶段共用宿主分配的 signal，再校验配置回调和模型，避免影响并行主对话。
      if (!match || match.selection.configure !== configure || match.selection.route.provider !== config.provider
          || match.selection.route.model !== config.model) return original.apply(this, args);
      selected.delete(signal);
      const { state } = match;
      return runStage(state, active => original.call(this, config, active, configure), config).then(call => {
        // RC1 准备好的调用只能发送一次。首轮复用宿主绑定的适配器，后续重试才重新准备。
        let dispatched = false;
        return Object.freeze({
          ...call,
          stream(options) {
            if (dispatched) throw new Error('审查请求已经发送');
            dispatched = true;
            if (options.purpose !== REVIEW_PURPOSE || options.signal !== signal) return call.stream(options);
            let first = true;
            return routeReview(options, state.settings, {
              preparation: state, logger, onRecord,
              dispatch(request) {
                if (!first) return llm.stream(request);
                first = false;
                return call.stream(request);
              },
            }) ?? call.stream(options);
          },
        });
      });
    }));
    return dispose;
  } catch (error) {
    dispose();
    logger.warn('[dsh-auto-review] 无法接入审查准备阶段，保留流式请求保护', error);
  }
}
