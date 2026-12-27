/**
 * dsh-auto-review —— 为 DSH 内置「自动审查」提供：
 *   1. 只读展示并测试 DSH 内置自动授权审查使用的模型；
 *   2. 新建主会话默认自动切换为「自动审查（auto）」权限模式；
 *   3. 审查范围过滤（全部工具调用 / 仅敏感操作）、中文拒绝原因、超时保护与拒绝/失败弹窗询问。
 *
 * 所有宿主服务（llm、permissionPresets、settings、userQuestions、webServer 等）均按需软取或
 * 动态 inject，任何可选服务缺失都不会阻断 DSH 启动或整包加载。
 */

import { Config, readSettings } from './config.js';
import { installDefaultAutoReview } from './default-mode.js';
import { installReviewPreparation } from './review-preparation.js';
import {
  createReviewChoiceListener,
  keepOutermost,
  resolveCardLanguage,
} from './review-choice.js';
import { applyReviewHeaders, routeReview } from './review-route.js';
import { registerPanelRoutes } from './web.js';

export { Config };

export const name = 'dsh-auto-review';
export const inject = [];

function normalizeLogger(ctx) {
  const candidate = ctx?.logger;
  const fallback = console;
  const pick = (method) =>
    typeof candidate?.[method] === 'function' ? candidate[method].bind(candidate) : fallback[method].bind(fallback);
  return {
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  };
}

function getService(ctx, serviceName) {
  try {
    if (typeof ctx?.get === 'function') {
      const value = ctx.get(serviceName);
      if (value !== undefined) return value;
    }
  } catch {
    /* 未就绪 */
  }
  try {
    return ctx?.[serviceName];
  } catch {
    return undefined;
  }
}

export function apply(ctx, config = {}) {
  const logger = normalizeLogger(ctx);
  const getSettings = () => readSettings(config);

  let settingsService;
  let llmService;
  let lastReview = null;
  const onRecord = (record) => { lastReview = record; };

  // 关闭宿主自动生成的原始表单，只展示客户端定制卡片；同时保留 settings 服务供卡片语言识别。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['settings'], (child) => {
      const service = child?.settings ?? getService(child, 'settings');
      if (typeof service?.configure === 'function') {
        child.effect(() => service.configure({ auto: false }, ctx.fiber), `${name}: settings auto-form`);
      }
      child.effect(() => {
        settingsService = service;
        return () => {
          if (settingsService === service) settingsService = undefined;
        };
      }, `${name}: settings binding`);
    });
  }

  // 1. 新建主会话默认切换为自动审查（auto）。
  const defaultMode = installDefaultAutoReview(ctx, {
    isEnabled: () => getSettings().defaultAutoReview,
    logger,
  });

  // 2. 在 llm/stream 层拦截自动审查请求，执行范围过滤、中文原因策略与超时保护。
  const attachLlm = (child, llm) => {
    child.effect(() => {
      llmService = llm;
      const off = child.on(
        'llm/stream',
        (options, next) => {
          const stream = routeReview(options, getSettings(), {
            dispatch: (request) => llm.stream(request),
            logger,
            onRecord,
          });
          return stream === undefined ? next() : stream;
        },
        { global: true, prepend: true },
      );
      return () => {
        off?.();
        if (llmService === llm) llmService = undefined;
      };
    }, `${name}: llm review router`);
  };

  if (typeof ctx.inject === 'function') {
    ctx.inject(['auxiliaryModel', 'llm'], (child) => {
      child.effect(() => installReviewPreparation(child, { getSettings, logger, onRecord }),
        `${name}: review preparation`);
    });
    ctx.inject(['llm'], (child) => {
      const llm = child?.llm ?? getService(child, 'llm');
      if (llm) attachLlm(child, llm);
    });
  } else {
    const llm = getService(ctx, 'llm');
    if (llm) attachLlm(ctx, llm);
  }

  // 2b. 经由 Magpie 或本机回环网关发出的自动审查请求附加用途头，便于在 Magpie 路由页区分「自动审查」。
  ctx.effect(() => {
    if (typeof ctx.on !== 'function') return undefined;
    return ctx.on(
      'llm-pi-ai/request-headers',
      (request, headers, next) => {
        const out = next();
        applyReviewHeaders(request, out ?? headers);
        return out;
      },
      { global: true },
    );
  }, `${name}: magpie review purpose header`);

  // 3. 在 tools/pre-execute 最外层把审查拒绝 / 失败交还给用户决定（onBlock: ask）。
  const choiceListener = createReviewChoiceListener({
    onBlock: () => getSettings().onBlock,
    approvalPolicy: (session) => getService(ctx, 'approval')?.overrideOf?.(session),
    userQuestions: () => getService(ctx, 'userQuestions'),
    language: () => resolveCardLanguage(settingsService),
    onAskError: (error) => {
      logger.warn(`[${name}] 弹出审查选择卡片失败（已维持原拒绝）：${error instanceof Error ? error.message : String(error)}`);
    },
  });
  ctx.effect(
    () => keepOutermost(ctx, 'tools/pre-execute', choiceListener, (error) => {
      logger.warn(`[${name}] 重排 tools/pre-execute 监听器失败：${error instanceof Error ? error.message : String(error)}`);
    }),
    `${name}: review choice wrapper`,
  );

  // 4. 插件详情页状态与模型测试路由。
  registerPanelRoutes(ctx, {
    logger,
    getSettings,
    getDefaultModeStatus: () => defaultMode.status(),
    getLastReview: () => lastReview,
    getLlm: () => llmService ?? getService(ctx, 'llm'),
  });
}
