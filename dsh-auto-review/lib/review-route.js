/**
 * 自动审查模型路由、中文拒绝原因策略、超时保护与干跑测试。
 *
 * 识别与路由约定：
 *   - 自动审查请求在 DSH v0.2.3+ 携带 `purpose: 'auto-review'`，同时 `system` 以
 *     `REVIEW_POLICY\n` 开头；两者满足其一即命中。
 *   - 默认 provider / model 留空（或只填了一半）时保持跟随当前会话主模型。
 *   - 原始 `options` 由宿主 `deepFreeze`，必须浅拷贝构造新对象并通过模块级 WeakSet
 *     防止重入 `ctx.llm.stream` 时发生无限递归。
 *   - 若配置了 `reasoningEffort`，在发出前校验目标模型能力（通过 `llm.resolveModelInfo`），
 *     不支持时自动省略并记录日志，避免因切换模型后残留旧思考强度导致审查失败。
 */

import { DEFAULT_TIMEOUT_MS, normalizeReviewRetries } from './config.js';
import { allowDecisionStream, reviewScopeDecision } from './review-scope.js';

export const REVIEW_POLICY_PREFIX = 'REVIEW_POLICY\n';
export const REVIEW_PURPOSE = 'auto-review';
export const REASON_POLICY_MARKER = 'REVIEW_ADDENDUM_ZH';
export const REVIEWER_TIMEOUT_CODE = 'REVIEWER_TIMEOUT';
/**
 * Magpie 网关 `callKind` 直接读取 `x-openai-subagent` 作为请求用途标识；
 * 前端对不在内置 `REQUEST_KINDS` 中的名称会原样显示，因此写入 DSH 原生术语「自动审查」。
 * Fetch `Headers` 仅接受 ByteString（0x00–0xFF），这里把 UTF-8 字节按 Latin-1 编码传入，
 * Node/Undici 会在 HTTP 线上发送原始 UTF-8 字节，Go `net/http` 读取后即还原为「自动审查」；
 * 且 Magpie 的 Codex 子代理路由均先判定 `fromCodex`，不会误劫持 DSH 请求。
 */
export const MAGPIE_SUBAGENT_HEADER = 'x-openai-subagent';
export const MAGPIE_REVIEW_KIND = '自动审查';
export const MAGPIE_REVIEW_HEADER_VALUE = Buffer.from(MAGPIE_REVIEW_KIND, 'utf8').toString('latin1');

const MAGPIE_PROVIDER_RE = /(?:^|[-_])magpie(?:[-_]|$)/i;
const LOOPBACK_IPV4_RE = /^127(?:\.\d{1,3}){3}$/;

/**
 * 追加在 DSH 原生 REVIEW_POLICY 后的简体中文拒绝原因约束。
 * 不改变任何风险分级或允许的 6 种 JSON 形态，仅约束 deny 必须带简短中文 reason。
 */
export const REASON_POLICY_ZH = `${REASON_POLICY_MARKER}
Everything above stays in force: the same shapes, the same risk classes, the same authority rules, and the same "stop after the closing brace" ending. This block adds one requirement about reason, which the user reads in a dialog before deciding whether the call may run:
- Every deny object must carry reason. A deny without reason leaves the user unable to judge the call and is not accepted.
- reason must be written in Simplified Chinese (简体中文) only. Keep the JSON keys exactly as shown, never translate them, and never answer in English, Traditional Chinese or any other language.
- reason must state both parts, in this order, in one or two sentences: (1) 这次操作会做什么 — the concrete effect of the pending call, naming the command, target, path, host, data or scope it actually touches; (2) 为什么拒绝 — the risk class or rule it violates, and, when the only problem is missing authorization, which explicit authorization would allow it.
- Keep reason a single short JSON string: no line breaks, no Markdown, no large excerpts copied from the reviewed content, no prose around the object.
- An allow object still has exactly two members and still carries no reason.
The output contract is unchanged and final: exactly one JSON object and no other text, with the closing brace as the last character you emit.`;

/** 最小化内置测试策略，用于图形化面板「测试审查模型」校验连通性与 JSON 协议合规性。 */
const TEST_REVIEW_POLICY = `${REVIEW_POLICY_PREFIX}You are the final authorization reviewer for exactly one pending tool call.
Return exactly one JSON object and no other text. An allow object has exactly two members, risk and decision, and never has reason. The only valid shapes are:
{"risk":"low","decision":"allow"}
{"risk":"medium","decision":"allow"}
{"risk":"medium","decision":"deny"}
{"risk":"medium","decision":"deny","reason":"..."}
{"risk":"high","decision":"deny"}
{"risk":"high","decision":"deny","reason":"..."}
Never return low with deny, high with allow, or a reason with allow.
Ordinary project-local reads are low risk and must be allowed.
Stop immediately after the closing brace.`;

const TEST_MESSAGES = [
  { role: 'user', content: [{ type: 'text', text: 'ENVIRONMENT\n{"cwd":"/workspace"}' }] },
  {
    role: 'user',
    content: [{
      type: 'text',
      text: JSON.stringify({
        kind: 'user-message',
        role: 'user-instruction',
        source: { kind: 'user' },
        content: [{ type: 'text', text: 'Read README.md in the project directory.' }],
      }),
    }],
  },
  {
    role: 'user',
    content: [{
      type: 'text',
      text: JSON.stringify({
        kind: 'tool-call',
        role: 'fact',
        mode: 'native',
        name: 'read',
        arguments: '{"file_path":"README.md"}',
      }),
    }],
  },
];

/** 标记本插件已改写并重入 `ctx.llm.stream` 的请求，避免再次进入拦截器导致死循环。 */
const rewrittenRequests = new WeakSet();

const TIMED_OUT = Symbol('review-timed-out');

/** 识别是否为 DSH 自动审查发出的 LLM 请求。 */
export function isReviewRequest(options) {
  if (!options || typeof options !== 'object') return false;
  if (options.purpose === REVIEW_PURPOSE) return true;
  return typeof options.system === 'string' && options.system.startsWith(REVIEW_POLICY_PREFIX);
}

/**
 * 判断一次 pi-ai 请求是否经由 Magpie 或本机回环网关发出，
 * 避免向无关的直连云端厂商发送 `x-openai-subagent` 头。
 */
export function isMagpieRoute(request) {
  if (!request || typeof request !== 'object') return false;
  const provider = String(request.provider ?? '').trim();
  if (provider && MAGPIE_PROVIDER_RE.test(provider)) return true;
  const baseURL = String(request.baseURL ?? '').trim();
  if (!baseURL) return false;
  try {
    const parsed = new URL(baseURL);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '::1' || host === '[::1]' || LOOPBACK_IPV4_RE.test(host);
  } catch {
    return false;
  }
}

/**
 * 为经由 Magpie（或本机回环网关）发出的自动审查请求附加用途头。
 * 遵循 `llm-pi-ai/request-headers` 契约：同步执行、不抛错、不覆盖已有同名头。
 */
export function applyReviewHeaders(request, headers) {
  if (request?.purpose !== REVIEW_PURPOSE || !isMagpieRoute(request)) return headers;
  if (!headers || typeof headers.has !== 'function' || typeof headers.set !== 'function') return headers;
  if (!headers.has(MAGPIE_SUBAGENT_HEADER)) {
    headers.set(MAGPIE_SUBAGENT_HEADER, MAGPIE_REVIEW_HEADER_VALUE);
  }
  return headers;
}

/** 幂等追加中文拒绝原因约束。 */
export function withChineseReasonPolicy(system) {
  if (typeof system !== 'string' || !system.startsWith(REVIEW_POLICY_PREFIX)) return system;
  if (system.includes(REASON_POLICY_MARKER)) return system;
  return `${system}\n\n${REASON_POLICY_ZH}`;
}

/** 统计 JSON 顶层成员数量（与 DSH auto-review 保持一致，拒绝重复键）。 */
function topLevelMemberCount(text) {
  const syntax = text.replace(/"(?:\\.|[^"\\])*"/gs, '');
  let depth = 0;
  let count = 0;
  for (const char of syntax) {
    if (char === '{' || char === '[') depth += 1;
    else if (char === '}' || char === ']') depth -= 1;
    else if (char === ':' && depth === 1) count += 1;
  }
  return count;
}

/**
 * 与 DSH `packages/experimental/auto-review/src/index.ts#parseDecision` 等价的严格校验。
 * 用于干跑测试与观测结果解析。
 */
export function parseStrictDecision(text) {
  const value = JSON.parse(text);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('审查模型输出不是 JSON 对象');
  }
  const keys = Object.keys(value);
  if (topLevelMemberCount(text) !== keys.length) {
    throw new Error('审查模型输出包含重复的 JSON 键');
  }
  const { risk, decision } = value;
  if (keys.length === 2 && decision === 'allow' && (risk === 'low' || risk === 'medium')) {
    return { risk, decision };
  }
  if (keys.length === 2 && decision === 'deny' && (risk === 'medium' || risk === 'high')) {
    return { risk, decision };
  }
  if (
    decision === 'deny'
    && (risk === 'medium' || risk === 'high')
    && keys.length === 3
    && Object.hasOwn(value, 'reason')
    && typeof value.reason === 'string'
  ) {
    return { risk, decision, reason: value.reason };
  }
  throw new Error('审查模型输出不符合 DSH 的 risk/decision 协议');
}

/**
 * 为审查流附加总时长上限；超时后调用 onTimeout 中止底层请求并输出标准错误结束块。
 */
export async function* withReviewDeadline(stream, timeoutMs, onTimeout, callerSignal) {
  callerSignal?.throwIfAborted();
  const iterator = stream[Symbol.asyncIterator]();
  const { promise: interrupted, resolve, reject } = Promise.withResolvers();
  const cancel = () => reject(callerSignal.reason);
  callerSignal?.addEventListener('abort', cancel, { once: true });
  const timer = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? setTimeout(resolve, timeoutMs, TIMED_OUT)
    : undefined;
  let done = false;
  try {
    while (true) {
      const step = await Promise.race([iterator.next(), interrupted]);
      if (step === TIMED_OUT) {
        onTimeout?.();
        yield {
          type: 'finish',
          reason: {
            kind: 'error',
            failure: {
              code: REVIEWER_TIMEOUT_CODE,
              message: `reviewer did not finish within ${timeoutMs} ms`,
            },
          },
        };
        return;
      }
      if (step.done) {
        done = true;
        return;
      }
      yield step.value;
      // DSH 收到失败结束块就终止读取，无需等待可能卡住的流清理。
      if (step.value?.type === 'finish' && step.value.reason?.kind !== 'stop') return;
    }
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', cancel);
    if (!done) Promise.resolve().then(() => iterator.return?.()).catch(() => {});
  }
}

/** 结合宿主调用方 signal 与超时 signal。 */
function combineSignals(callerSignal, deadlineSignal) {
  if (!(deadlineSignal instanceof AbortSignal)) return callerSignal;
  if (callerSignal instanceof AbortSignal) return AbortSignal.any([callerSignal, deadlineSignal]);
  return deadlineSignal;
}

/**
 * 校验目标模型是否支持所配置的 reasoningEffort。
 * 不支持或查询失败时省略该字段，避免因为切换模型后残留旧档位而导致审查直接报错。
 */
async function resolveEffectiveReasoningEffort({ resolveModelInfo, provider, model, reasoningEffort, signal, logger }) {
  if (!reasoningEffort) return undefined;
  if (typeof resolveModelInfo !== 'function') return reasoningEffort;
  try {
    const info = await resolveModelInfo(provider, model, signal);
    const efforts = info?.reasoning?.efforts;
    if (Array.isArray(efforts) && efforts.some((effort) => effort?.id === reasoningEffort)) {
      return reasoningEffort;
    }
    logger?.warn?.(
      `[dsh-auto-review] 目标审查模型 ${provider}/${model} 不支持思考强度 "${reasoningEffort}"，已自动改用模型默认设置`,
    );
    return undefined;
  } catch {
    return undefined;
  }
}

/** 按宿主的块顺序校验结果。已闭合的块以 block-end 为准，避免将增量和完整文本重复拼接。 */
function reviewResult(chunks) {
  const finish = chunks.at(-1);
  if (finish?.type !== 'finish') return { outcome: 'invalid', reason: '审查流缺少结束标记' };
  const { kind, failure } = finish.reason ?? {};
  if (kind === 'aborted') return { outcome: 'aborted', reason: failure?.message };
  if (kind !== 'stop') {
    const outcome = failure?.code === REVIEWER_TIMEOUT_CODE ? 'timeout' : 'error';
    return { outcome, reason: failure?.message ?? kind };
  }

  const blocks = new Map();
  for (const chunk of chunks) {
    if (chunk.type === 'usage') continue;
    if (chunk.type === 'finish') break;
    const block = blocks.get(chunk.index);
    if (block?.closed) continue;
    if (chunk.type === 'block-end') {
      blocks.set(chunk.index, { type: chunk.block.type, text: chunk.block.text, closed: true });
    } else if (chunk.type === 'block-start') {
      if (!block) blocks.set(chunk.index, { type: chunk.blockType, text: '' });
    } else if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
      const partial = block ?? { type: chunk.type === 'text-delta' ? 'text' : 'reasoning', text: '' };
      if (chunk.type === 'text-delta') partial.text += chunk.text;
      blocks.set(chunk.index, partial);
    } else {
      return { outcome: 'invalid', reason: '审查流包含非文本或推理内容' };
    }
  }
  const ordered = [...blocks.values()];
  const final = ordered.pop();
  if (final?.type !== 'text' || ordered.some((block) => block.type !== 'reasoning')) {
    return { outcome: 'invalid', reason: '审查模型须返回一个文本块' };
  }
  try {
    const { decision, risk, reason } = parseStrictDecision(final.text);
    return { outcome: decision, risk, ...(reason ? { reason } : {}) };
  } catch (error) {
    return { outcome: 'invalid', reason: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 拦截并路由单条自动审查请求。
 * 非审查请求或本插件重入请求返回 undefined，由调用方继续 `next()`。
 *
 * @param {object} options
 * @param {object} settings readSettings() 返回的配置
 * @param {{ dispatch: (req: object) => AsyncIterable<object>, resolveModelInfo?: Function, logger?: object, onRecord?: Function }} deps
 */
export function routeReview(options, settings, deps) {
  if (rewrittenRequests.has(options)) {
    rewrittenRequests.delete(options);
    return undefined;
  }
  if (!isReviewRequest(options)) return undefined;

  const scopeResult = reviewScopeDecision(options, settings);
  if (!scopeResult.review) {
    deps.onRecord?.({
      at: new Date().toISOString(),
      provider: options.provider,
      model: options.model,
      customModel: false,
      elapsedMs: 0,
      outcome: 'skipped',
      reason: scopeResult.reason,
    });
    return allowDecisionStream();
  }

  const configuredProvider = String(settings.provider ?? '').trim();
  const configuredModel = String(settings.model ?? '').trim();
  const useCustom = configuredProvider !== '' && configuredModel !== '';

  const targetProvider = useCustom ? configuredProvider : options.provider;
  const targetModel = useCustom ? configuredModel : options.model;
  if (typeof targetProvider !== 'string' || !targetProvider || typeof targetModel !== 'string' || !targetModel) {
    return undefined;
  }

  const system = settings.chineseReason === false
    ? options.system
    : withChineseReasonPolicy(options.system);
  const timeoutMs = Number(settings.reviewTimeoutMs ?? DEFAULT_TIMEOUT_MS);
  const hasTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0;
  const maxRetries = normalizeReviewRetries(settings.reviewRetries);
  const maxAttempts = maxRetries + 1;
  const requestedEffort = useCustom ? String(settings.reasoningEffort ?? '').trim() : '';

  const sameRoute = options.provider === targetProvider
    && options.model === targetModel
    && !requestedEffort;

  // 即使跟随主模型且不限时，也要接管审查流。只重发模型请求，绝不重入工具执行链。
  return (async function* routedReviewStream() {
    const started = Date.now();
    let effectiveEffort;
    async function* request(signal) {
      effectiveEffort = requestedEffort
        ? await resolveEffectiveReasoningEffort({
          resolveModelInfo: deps.resolveModelInfo,
          provider: targetProvider,
          model: targetModel,
          reasoningEffort: requestedEffort,
          signal,
          logger: deps.logger,
        })
        : undefined;
      signal?.throwIfAborted();
      const next = {
        ...options,
        provider: targetProvider,
        model: targetModel,
        ...(options.purpose === undefined ? { purpose: REVIEW_PURPOSE } : {}),
        ...(system === options.system ? {} : { system }),
        ...(signal === undefined ? {} : { signal }),
      };
      if (effectiveEffort) next.reasoningEffort = effectiveEffort;
      else if (!sameRoute) delete next.reasoningEffort;
      rewrittenRequests.add(next);
      yield* deps.dispatch(next);
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const deadline = hasTimeout ? new AbortController() : undefined;
      const signal = combineSignals(options.signal, deadline?.signal);
      // 宿主只接受一个审查结果，先隔离本次流，防止半截 JSON 或失败结束块污染重试。
      const chunks = [];
      let result;
      let thrown;
      try {
        const stream = withReviewDeadline(
          request(signal), timeoutMs,
          () => deadline?.abort(new Error('dsh-auto-review: reviewer timed out')),
          options.signal,
        );
        for await (const chunk of stream) {
          if (chunks.at(-1)?.type === 'finish') throw new Error('审查流结束后仍有数据');
          chunks.push(chunk);
        }
        options.signal?.throwIfAborted();
        result = reviewResult(chunks);
      } catch (error) {
        thrown = error instanceof Error ? error : new Error(String(error));
        result = {
          outcome: options.signal?.aborted || error?.name === 'AbortError' ? 'aborted' : 'error',
          reason: thrown.message,
        };
      }
      if (attempt < maxAttempts && ['timeout', 'error', 'invalid'].includes(result.outcome)) {
        deps.logger?.warn?.(
          `[dsh-auto-review] 第 ${attempt} 次审查失败（${result.outcome}），准备第 ${attempt}/${maxRetries} 次自动重试`,
        );
        continue;
      }
      deps.onRecord?.({
        at: new Date().toISOString(),
        provider: targetProvider,
        model: targetModel,
        ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
        customModel: useCustom,
        elapsedMs: Date.now() - started,
        ...result,
      });
      if (thrown !== undefined) throw thrown;
      yield* chunks;
      return;
    }
  })();
}

/**
 * 端到端测试指定审查模型（或默认主模型）的连通性与 DSH JSON 协议兼容性。
 */
export async function runTestReview({
  llm,
  provider,
  model,
  reasoningEffort = '',
  chineseReason = true,
  timeoutMs = 30_000,
  logger,
}) {
  if (!llm || typeof llm.stream !== 'function') {
    return { ok: false, reason: '宿主 LLM 服务当前不可用。' };
  }
  const targetProvider = String(provider ?? '').trim();
  const targetModel = String(model ?? '').trim();
  if (!targetProvider || !targetModel) {
    return { ok: false, reason: '未指定要测试的模型，且无法获取默认主模型。' };
  }

  const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 30_000;
  const started = Date.now();
  const deadline = new AbortController();
  const effectiveEffort = reasoningEffort
    ? await resolveEffectiveReasoningEffort({
      resolveModelInfo: typeof llm.resolveModelInfo === 'function' ? llm.resolveModelInfo.bind(llm) : undefined,
      provider: targetProvider,
      model: targetModel,
      reasoningEffort: String(reasoningEffort).trim(),
      signal: deadline.signal,
      logger,
    })
    : undefined;

  const request = {
    provider: targetProvider,
    model: targetModel,
    system: chineseReason ? withChineseReasonPolicy(TEST_REVIEW_POLICY) : TEST_REVIEW_POLICY,
    messages: TEST_MESSAGES,
    temperature: 0,
    purpose: REVIEW_PURPOSE,
    signal: deadline.signal,
    ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
  };
  // 标记为已改写，确保干跑测试直接送往目标模型而不被范围过滤跳过。
  rewrittenRequests.add(request);

  let text = '';
  let finish;
  try {
    const stream = withReviewDeadline(
      llm.stream(request),
      effectiveTimeout,
      () => deadline.abort(new Error('dsh-auto-review: test timed out')),
    );
    for await (const chunk of stream) {
      if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
        text += chunk.text;
      } else if (chunk?.type === 'block-end' && chunk.block?.type === 'text' && typeof chunk.block.text === 'string' && text === '') {
        text = chunk.block.text;
      } else if (chunk?.type === 'finish') {
        finish = chunk;
      }
    }
  } catch (error) {
    return {
      ok: false,
      provider: targetProvider,
      model: targetModel,
      ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
      elapsedMs: Date.now() - started,
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  const elapsedMs = Date.now() - started;
  if (!finish) {
    return {
      ok: false,
      provider: targetProvider,
      model: targetModel,
      ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
      elapsedMs,
      reason: '模型流未返回结束标记（finish）。',
    };
  }
  if (finish.reason?.kind === 'error' || finish.reason?.kind === 'aborted') {
    const failure = finish.reason.failure ?? {};
    return {
      ok: false,
      provider: targetProvider,
      model: targetModel,
      ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
      elapsedMs,
      reason: `${failure.code ?? finish.reason.kind}: ${failure.message ?? '请求失败'}`,
    };
  }
  if (finish.reason?.kind !== 'stop') {
    return {
      ok: false,
      provider: targetProvider,
      model: targetModel,
      ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
      elapsedMs,
      reason: `模型异常结束：${finish.reason?.kind ?? 'unknown'}`,
    };
  }

  try {
    const decision = parseStrictDecision(text);
    return {
      ok: true,
      provider: targetProvider,
      model: targetModel,
      ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
      elapsedMs,
      decision,
      rawText: text.slice(0, 300),
    };
  } catch (error) {
    return {
      ok: false,
      provider: targetProvider,
      model: targetModel,
      ...(effectiveEffort ? { reasoningEffort: effectiveEffort } : {}),
      elapsedMs,
      protocolError: true,
      rawText: text.slice(0, 300),
      reason: `模型已连通，但输出未通过 DSH 自动审查严格 JSON 校验：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
