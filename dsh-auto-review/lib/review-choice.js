/**
 * 审查拒绝 / 失败时的用户交互选择层。
 *
 * 当内置自动审查拒绝工具调用或因审查模型报错/超时导致失败时，通过 DSH 的 `userQuestions`
 * 服务向用户展示清晰的问题卡片（工具名、完整命令、参数与拒绝原因），由用户决定
 * 「维持拒绝（推荐）」或「仍要执行（放行一次）」。
 *
 * 安全底线：
 *   - 只有用户明确点选「放行一次」才返回 `{ kind: 'allow' }`；
 *   - 取消、跳过、超时、子代理无交互通道（DELEGATED_CALLER）或提问出错，一律维持原拒绝；
 *   - 已询问过的 `ask` 形态拒绝会转为终态 `AUTO_REVIEW_DENIED`，避免宿主再弹出第二次审批卡片。
 */

export const AUTO_REVIEW_DENIED_CODE = 'AUTO_REVIEW_DENIED';
export const AUTO_REVIEW_FAILED_CODE = 'AUTO_REVIEW_FAILED';
export const REVIEW_CHOICE_QUESTION_ID = 'dsh-auto-review-choice';

export const CARD_LANGUAGE_ZH = 'zh';
export const CARD_LANGUAGE_EN = 'en';

export const KEEP_DENIED_LABEL = 'Keep denied / 维持拒绝 (recommended)';
export const ALLOW_ONCE_LABEL = 'Allow once / 仍要执行（放行一次）';

export const MAX_DETAIL_CHARS = 4000;
export const MAX_REASON_CHARS = 1200;

const COMMAND_KEYS = ['command', 'cmd', 'script'];
const FAILED_REASON_RE = /^Auto review of tool "/;
const ASK_REASON_RE = /^Auto review denied tool "/;
const REASON_WRAPPER_RE = /^(?:Auto review[^:：]*|自动审查[^:：]*)[:：]\s*/i;
const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

export function keepDeniedLabel(language) {
  if (language === CARD_LANGUAGE_ZH) return '维持拒绝（推荐）';
  if (language === CARD_LANGUAGE_EN) return 'Keep denied (recommended)';
  return KEEP_DENIED_LABEL;
}

export function allowOnceLabel(language) {
  if (language === CARD_LANGUAGE_ZH) return '仍要执行（放行一次）';
  if (language === CARD_LANGUAGE_EN) return 'Allow once';
  return ALLOW_ONCE_LABEL;
}

/** 从宿主 settings 服务的 locale 命名空间解析卡片语言；读不到时返回 undefined（双语）。 */
export function resolveCardLanguage(settings) {
  if (!settings || typeof settings.describe !== 'function') return undefined;
  try {
    const namespaces = settings.describe({ redactSecrets: true });
    if (!Array.isArray(namespaces)) return undefined;
    const entry = namespaces.find((item) => item?.ns === 'locale');
    const pref = entry?.value?.preference;
    if (typeof pref !== 'string' || !pref.trim() || pref.trim().toLowerCase() === 'auto') {
      return undefined;
    }
    return /^zh(?:\b|[-_])/i.test(pref.trim()) ? CARD_LANGUAGE_ZH : CARD_LANGUAGE_EN;
  } catch {
    return undefined;
  }
}

/** 识别自动审查产生的三种拦截结果：denied / failed / ask。 */
export function reviewDenialKind(gate) {
  if (!gate || typeof gate !== 'object') return undefined;
  if (gate.kind === 'deny') {
    if (gate.info?.code === AUTO_REVIEW_DENIED_CODE) return 'denied';
    if (gate.info?.code === AUTO_REVIEW_FAILED_CODE) return 'failed';
    if (typeof gate.reason === 'string' && FAILED_REASON_RE.test(gate.reason)) return 'failed';
    return undefined;
  }
  if (gate.kind === 'ask' && typeof gate.reason === 'string' && ASK_REASON_RE.test(gate.reason)) {
    return 'ask';
  }
  return undefined;
}

export function denialReason(gate, language) {
  if (typeof gate?.info?.reason === 'string' && gate.info.reason !== '') return gate.info.reason;
  const display = gate?.displayReason;
  if (display && typeof display === 'object') {
    const zh = typeof display.zh === 'string' ? display.zh : '';
    const en = typeof display.en === 'string' ? display.en : '';
    if (language === CARD_LANGUAGE_ZH) return zh || en;
    if (language === CARD_LANGUAGE_EN) return en || zh;
    if (zh || en) return [en, zh].filter(Boolean).join('\n\n');
  }
  if (typeof display === 'string' && display !== '') return display;
  return typeof gate?.reason === 'string' ? gate.reason : '';
}

function payloadOf(line) {
  return line.replace(REASON_WRAPPER_RE, '').replace(/\s+/g, ' ').trim();
}

function matchingHalf(halves, language) {
  if (language === undefined) return halves[1];
  const firstCjk = CJK_RE.test(halves[0]);
  const secondCjk = CJK_RE.test(halves[1]);
  if (firstCjk !== secondCjk) {
    return (language === CARD_LANGUAGE_ZH) === firstCjk ? halves[0] : halves[1];
  }
  return language === CARD_LANGUAGE_ZH ? halves[1] : halves[0];
}

/** 去除宿主成对中英导语里的重复部分。 */
export function collapseReason(reason, language) {
  const text = String(reason ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  const halves = text.split(/\n{2,}/);
  const duplicated = halves.length === 2 && payloadOf(halves[0]) === payloadOf(halves[1]);
  const kept = duplicated ? matchingHalf(halves, language) : text;
  return kept
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function foldNote(language, folded) {
  if (language === CARD_LANGUAGE_ZH) return `...（另有 ${folded} 个字符已折叠）`;
  if (language === CARD_LANGUAGE_EN) return `... (${folded} more chars folded)`;
  return `... (${folded} more chars folded / 另有 ${folded} 个字符已折叠)`;
}

function clipNote(language, hidden) {
  if (language === CARD_LANGUAGE_ZH) return `...（另有 ${hidden} 个字符未显示）`;
  if (language === CARD_LANGUAGE_EN) return `... (${hidden} more chars)`;
  return `... (${hidden} more chars / 另有 ${hidden} 个字符未显示)`;
}

export function foldReason(reason, max = MAX_REASON_CHARS, language) {
  const text = collapseReason(reason, language);
  if (text.length <= max) return text;
  const note = foldNote(language, text.length - max);
  const budget = Math.max(0, max - note.length - 2);
  const head = Math.floor(budget * 0.6);
  const tail = budget - head;
  return `${text.slice(0, head)}\n${note}\n${text.slice(-tail)}`;
}

function fence(text, lang = '') {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const ticks = '`'.repeat(Math.max(3, longest + 1));
  return `${ticks}${lang}\n${text}\n${ticks}`;
}

function stringify(value) {
  try {
    const rendered = JSON.stringify(value, null, 2);
    return typeof rendered === 'string' ? rendered : String(value);
  } catch {
    return String(value);
  }
}

function clip(text, max = MAX_DETAIL_CHARS, language) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n${clipNote(language, text.length - max)}`;
}

/** 将工具参数拆为「完整命令」与「其余参数」，命令永不截断以免隐藏破坏性内容。 */
export function describeArguments(args, language) {
  let value = args;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return {};
    try {
      value = JSON.parse(trimmed);
    } catch {
      return { command: fence(args), rawCommand: args };
    }
    if (!value || typeof value !== 'object') return { command: fence(args), rawCommand: args };
  }
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object') return { command: fence(String(value)), rawCommand: String(value) };

  const parts = {};
  let rest = value;
  if (!Array.isArray(value)) {
    const key = COMMAND_KEYS.find((name) => typeof value[name] === 'string' && value[name] !== '');
    if (key !== undefined) {
      parts.rawCommand = value[key];
      parts.command = fence(parts.rawCommand, 'sh');
      rest = { ...value };
      delete rest[key];
    }
  }
  if (Array.isArray(rest) ? rest.length > 0 : Object.keys(rest).length > 0) {
    parts.rest = fence(clip(stringify(rest), MAX_DETAIL_CHARS, language), 'json');
  }
  return parts;
}

function cardCopy(language) {
  const pick = (en, zh) => (language === CARD_LANGUAGE_ZH ? zh : language === CARD_LANGUAGE_EN ? en : `${en} / ${zh}`);
  return {
    question: (name) =>
      language === CARD_LANGUAGE_ZH
        ? `仍要执行工具 "${name}" 吗？`
        : language === CARD_LANGUAGE_EN
          ? `Run tool "${name}" anyway?`
          : `Run tool "${name}" anyway? / 仍要执行工具 "${name}" 吗？`,
    timedOut: pick('Timed out', '审查超时'),
    timeoutReason: (seconds) => pick(`No review result within ${seconds} s.`, `审查模型在 ${seconds} 秒内未返回结果。`),
    omitted: pick('[see details]', '【见指令详情】'),
    failed: pick('Review failed', '审查失败'),
    denied: pick('Blocked', '审查拒绝'),
    command: pick('Command', '命令'),
    arguments: pick('Arguments', '参数'),
    reason: (text) => language === CARD_LANGUAGE_ZH ? `原因：${text}` : `${pick('Reason', '原因')}: ${text}`,
    noReason: pick('No reason given.', '未给出具体原因。'),
    keepDeniedDetail: pick('Do not run it; the agent sees the original denial.', '不执行，代理收到原拒绝结果。'),
    allowOnceDetail: pick('Run this call once, overriding the reviewer.', '越过审查，只执行这一次。'),
  };
}

// 宿主的 question 用纯文本显示，长文本自带独立展开按钮。审查模型有时会把原命令
// 复述在原因中，移除代码块及原样回显的命令，避免在折叠区外再次展示指令。
function visibleReason(raw, rawCommand, copy, language) {
  let text = collapseReason(raw, language).replace(REASON_WRAPPER_RE, '').replace(/```[\s\S]*?```/g, copy.omitted);
  const original = rawCommand?.replace(/\r\n/g, '\n').trim();
  if (original) text = text.replaceAll(original, copy.omitted);
  return foldReason(text, MAX_REASON_CHARS, language) || copy.noReason;
}

export function buildReviewQuestion(exec, gate, signal, language) {
  const kind = reviewDenialKind(gate);
  const name = typeof exec?.name === 'string' ? exec.name : 'unknown';
  const copy = cardCopy(language);
  const raw = denialReason(gate, language);
  const args = exec?.arguments ?? exec?.args ?? exec?.input;
  const { command, rawCommand, rest } = describeArguments(args, language);
  // 工具名和审查状态留在宿主的标题区，收起详情时也能分辨超时和明确拒绝。
  const timedOut = kind === 'failed' && /\bREVIEWER_TIMEOUT\b/.test(raw);
  const status = timedOut ? copy.timedOut : kind === 'failed' ? copy.failed : copy.denied;
  const timeout = timedOut && raw.match(/reviewer did not finish within (\d+) ms/i);
  const reason = timeout ? copy.timeoutReason(Number(timeout[1]) / 1000) : visibleReason(raw, rawCommand, copy, language);

  const detail = [
    ...(command === undefined ? [] : [`**${copy.command}:**`, '', command, '']),
    ...(rest === undefined ? [] : [`**${copy.arguments}:**`, '', rest, '']),
  ].join('\n').trimEnd();

  return {
    questions: [
      {
        id: REVIEW_CHOICE_QUESTION_ID,
        header: `Auto review · ${status}`,
        question: `${copy.question(name)}\n${copy.reason(reason)}`,
        ...(detail ? { detail } : {}),
        options: [
          { label: keepDeniedLabel(language), description: copy.keepDeniedDetail },
          { label: allowOnceLabel(language), description: copy.allowOnceDetail },
        ],
        multiSelect: false,
      },
    ],
    ...(exec?.agent !== undefined ? { agent: exec.agent } : {}),
    ...(signal !== undefined ? { signal } : {}),
  };
}

export function resolveChoice(answer, allowLabel = ALLOW_ONCE_LABEL) {
  const answers = Array.isArray(answer?.answers) ? answer.answers : [];
  const entry = answers.find((item) => item?.id === REVIEW_CHOICE_QUESTION_ID)
    ?? (answers.length === 1 ? answers[0] : undefined);
  const selected = Array.isArray(entry?.selected) ? entry.selected : [];
  if (selected.length !== 1) return 'deny';
  return selected[0] === allowLabel ? 'allow' : 'deny';
}

export function hardenAskDenial(exec, gate, language) {
  const name = typeof exec?.name === 'string' ? exec.name : 'unknown';
  const reason = collapseReason(denialReason(gate, language), language);
  return {
    kind: 'deny',
    reason: `Auto review rejected tool "${name}"; its body was not executed`,
    info: {
      name: 'AutoReviewDeniedError',
      code: AUTO_REVIEW_DENIED_CODE,
      ...(reason ? { reason } : {}),
    },
  };
}

/** 构造位于 `tools/pre-execute` 最外层的拒绝询问监听器。 */
export function createReviewChoiceListener(deps) {
  return async function reviewChoice(exec, next) {
    // 提问工具本身就是向用户交互，跳过二次确认避免套娃弹卡。
    if (exec?.name === 'ask_user_question') return { kind: 'allow' };
    const gate = await next();
    try {
      if (String(deps.onBlock() ?? 'ask').trim().toLowerCase() === 'deny') return gate;
      const kind = reviewDenialKind(gate);
      if (kind === undefined) return gate;
      if (exec?.agent === undefined) return gate;
      const questions = deps.userQuestions();
      if (typeof questions?.ask !== 'function') return gate;

      let language;
      try {
        language = typeof deps.language === 'function' ? deps.language() : undefined;
      } catch {
        language = undefined;
      }

      const signal = exec.signal instanceof AbortSignal ? exec.signal : undefined;
      if (signal?.aborted) return gate;
      const answer = await questions.ask(buildReviewQuestion(exec, gate, signal, language));
      if (signal?.aborted) return gate;
      if (resolveChoice(answer, allowOnceLabel(language)) === 'allow') return { kind: 'allow' };
      return kind === 'ask' ? hardenAskDenial(exec, gate, language) : gate;
    } catch (error) {
      try {
        deps.onAskError?.(error);
      } catch {
        /* 日志回调失败不影响决策 */
      }
      return gate;
    }
  };
}

/**
 * 保持监听器始终处于 Cordis waterfall 的最外层（索引 0）。
 *
 * 内置 auto-review 以 `{ prepend: true }` 注册在 `tools/pre-execute` 上；由于插件加载顺序不固定，
 * 若 auto-review 后于本插件注册，会把自身插到索引 0 导致本插件拿不到它的返回结果。
 * 监听 `internal/listener` 并在下一个微任务重新前置，可确保无论加载顺序如何都包在最外层。
 */
export function keepOutermost(ctx, eventName, listener, onError) {
  const options = { global: true, prepend: true };
  let disposed = false;
  let moving = false;
  let pending = false;
  let dispose = ctx.on(eventName, listener, options);

  const disposeWatch = ctx.on(
    'internal/listener',
    (event, _fn, listenerOptions) => {
      if (event !== eventName || moving || pending || disposed) return undefined;
      if (listenerOptions !== true && !listenerOptions?.prepend) return undefined;
      pending = true;
      queueMicrotask(() => {
        pending = false;
        if (disposed) return;
        moving = true;
        try {
          dispose();
          dispose = ctx.on(eventName, listener, options);
        } catch (error) {
          onError?.(error);
        } finally {
          moving = false;
        }
      });
      return undefined;
    },
    { global: true },
  );

  return () => {
    disposed = true;
    disposeWatch?.();
    dispose?.();
  };
}
