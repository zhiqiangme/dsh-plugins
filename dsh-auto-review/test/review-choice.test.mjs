import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import {
  AUTO_REVIEW_DENIED_CODE,
  AUTO_REVIEW_FAILED_CODE,
  CARD_LANGUAGE_EN,
  CARD_LANGUAGE_ZH,
  REVIEW_CHOICE_QUESTION_ID,
  allowOnceLabel,
  buildReviewQuestion,
  createReviewChoiceListener,
  keepDeniedLabel,
  keepOutermost,
  resolveCardLanguage,
  reviewDenialKind,
} from '../lib/review-choice.js';

test('reviewDenialKind 识别三种自动审查拦截结果并忽略普通结果', () => {
  assert.equal(reviewDenialKind({ kind: 'allow' }), undefined);
  assert.equal(reviewDenialKind({ kind: 'deny', reason: 'other policy' }), undefined);
  assert.equal(reviewDenialKind({ kind: 'deny', info: { code: AUTO_REVIEW_DENIED_CODE } }), 'denied');
  assert.equal(reviewDenialKind({ kind: 'deny', info: { code: AUTO_REVIEW_FAILED_CODE } }), 'failed');
  assert.equal(reviewDenialKind({ kind: 'deny', reason: 'Auto review of tool "pwsh" failed; timeout' }), 'failed');
  assert.equal(reviewDenialKind({ kind: 'ask', reason: 'Auto review denied tool "pwsh": dangerous' }), 'ask');
});

test('resolveCardLanguage 按 DSH locale.preference 返回 zh / en / undefined', () => {
  const withPref = (preference) => ({ describe: () => [{ ns: 'locale', value: { preference } }] });
  assert.equal(resolveCardLanguage(withPref('zh-CN')), CARD_LANGUAGE_ZH);
  assert.equal(resolveCardLanguage(withPref('en-US')), CARD_LANGUAGE_EN);
  assert.equal(resolveCardLanguage(withPref('auto')), undefined);
  assert.equal(resolveCardLanguage(undefined), undefined);
});

test('ask_user_question 保留后续策略的原始决定，不追加询问卡', async () => {
  const exec = { name: 'ask_user_question', agent: { id: 's1' } };
  for (const mode of ['deny', 'ask']) {
    let prompts = 0;
    const listener = createReviewChoiceListener({
      onBlock: () => mode,
      userQuestions: () => ({ ask: async () => { prompts++; } }),
    });
    for (const gate of [
      { kind: 'allow' },
      { kind: 'cancel' },
      { kind: 'deny', reason: 'other policy' },
      { kind: 'deny', info: { code: AUTO_REVIEW_DENIED_CODE } },
      { kind: 'ask', reason: 'Auto review denied tool "ask_user_question"' },
    ]) {
      let calls = 0;
      const result = await listener(exec, async () => { calls++; return gate; });
      assert.equal(calls, 1);
      assert.equal(result, gate);
    }
    assert.equal(prompts, 0);
  }
});

test('onBlock: ask 仅在明确点选放行一次时放行，维持拒绝或提问失败均保持拒绝并硬化 ask', async () => {
  const agent = { id: 's1' };
  const exec = { name: 'pwsh', arguments: { command: 'rm -rf ./tmp', cwd: '/repo' }, agent };
  const askGate = {
    kind: 'ask',
    reason: 'Auto review denied tool "pwsh": 会删除目录',
    displayReason: { zh: '自动审查拒绝：会删除目录', en: 'Auto review denied: deletes dir' },
  };

  // 1. 明确点选放行一次
  let capturedQuestion;
  const allowListener = createReviewChoiceListener({
    onBlock: () => 'ask',
    language: () => CARD_LANGUAGE_ZH,
    userQuestions: () => ({
      async ask(req) {
        capturedQuestion = req;
        return { answers: [{ id: REVIEW_CHOICE_QUESTION_ID, selected: [allowOnceLabel(CARD_LANGUAGE_ZH)] }] };
      },
    }),
  });
  const allowed = await allowListener(exec, async () => askGate);
  assert.deepEqual(allowed, { kind: 'allow' });
  assert.deepEqual(capturedQuestion.questions[0].intent, {
    kind: 'approval', approve: allowOnceLabel('zh'), reject: keepDeniedLabel('zh'),
  });
  assert.match(capturedQuestion.questions[0].detail, /rm -rf \.\/tmp/);
  assert.match(capturedQuestion.questions[0].question, /原因：会删除目录/);
  assert.doesNotMatch(capturedQuestion.questions[0].question, /rm -rf|\/repo/);

  // 2. 选择维持拒绝：ask 形态转为终态 AUTO_REVIEW_DENIED，避免宿主再弹第二次审批
  const denyListener = createReviewChoiceListener({
    onBlock: () => 'ask',
    language: () => CARD_LANGUAGE_ZH,
    userQuestions: () => ({
      async ask() {
        return { answers: [{ id: REVIEW_CHOICE_QUESTION_ID, selected: [keepDeniedLabel(CARD_LANGUAGE_ZH)] }] };
      },
    }),
  });
  const denied = await denyListener(exec, async () => askGate);
  assert.equal(denied.kind, 'deny');
  assert.equal(denied.info.code, AUTO_REVIEW_DENIED_CODE);

  // 3. 提问出错（例如子代理 DELEGATED_CALLER）时一律退回原 gate，绝不放行
  const errorListener = createReviewChoiceListener({
    onBlock: () => 'ask',
    userQuestions: () => ({ async ask() { throw new Error('DELEGATED_CALLER'); } }),
  });
  assert.deepEqual(await errorListener(exec, async () => askGate), askGate);

  // 4. onBlock: deny（及未配置时的默认行为）沿用 DSH 默认处理，不调 userQuestions
  let asked = false;
  for (const value of ['deny', undefined]) {
    const passthrough = createReviewChoiceListener({
      onBlock: () => value,
      userQuestions: () => ({ async ask() { asked = true; return {}; } }),
    });
    assert.deepEqual(await passthrough(exec, async () => askGate), askGate);
  }
  assert.equal(asked, false);
});

test('卡片完整保留超长命令并折叠超长原因文本', () => {
  const longCommand = `echo ${'x'.repeat(5000)}`;
  const longReason = `原因开头 ${'a'.repeat(2000)} 结尾错误码`;
  const req = buildReviewQuestion(
    { name: 'pwsh', arguments: { command: longCommand } },
    { kind: 'deny', info: { code: AUTO_REVIEW_DENIED_CODE, reason: longReason } },
    undefined,
    CARD_LANGUAGE_ZH,
  );
  const { question, detail } = req.questions[0];
  assert.ok(detail.includes(longCommand), '命令内容绝不能被截断');
  assert.ok(!question.includes(longCommand));
  assert.match(question, /个字符已折叠/);
  assert.ok(question.includes('结尾错误码'));
});

test('超时原因留在标题，技能参数只在指令详情中显示', () => {
  const gate = {
    kind: 'deny', info: { code: AUTO_REVIEW_FAILED_CODE },
    reason: 'Auto review of tool "skill" failed: reviewer ended with error REVIEWER_TIMEOUT: reviewer did not start output within 10000 ms',
  };
  const [item] = buildReviewQuestion({ name: 'skill', arguments: { name: 'demo-skill' } }, gate, undefined, CARD_LANGUAGE_ZH).questions;
  assert.equal(item.header, 'Auto review · 审查超时');
  assert.match(item.question, /"skill".*\n原因：审查模型在 10 秒内未输出首字/);
  assert.doesNotMatch(item.question, /demo-skill|REVIEWER_TIMEOUT/);
  assert.match(item.detail, /demo-skill/);
  assert.deepEqual(item.options.map(o => o.label), [keepDeniedLabel('zh'), allowOnceLabel('zh')]);
});

test('审查模型复述指令时，外部只保留解释；无参数时仍说明审批范围', () => {
  const gate = { kind: 'deny', info: { code: AUTO_REVIEW_DENIED_CODE, reason: 'Blocked echo example because it changes state.' } };
  const [item] = buildReviewQuestion({ name: 'bash', args: { command: 'echo example' } }, gate, undefined, CARD_LANGUAGE_EN).questions;
  assert.match(item.question, /because it changes state/);
  assert.doesNotMatch(item.question, /echo example/);
  assert.match(item.detail, /echo example/);
  const [empty] = buildReviewQuestion({ name: 'test' }, { kind: 'deny', info: { code: AUTO_REVIEW_FAILED_CODE } }).questions;
  assert.match(empty.detail, /无参数/);
  assert.match(empty.question, /未给出具体原因/);
});

test('原生终态拒绝、子代理和 never 策略不弹卡片，错配的答案不能放行', async () => {
  let asks = 0;
  const listener = createReviewChoiceListener({
    onBlock: () => 'ask',
    approvalPolicy: session => session.policy,
    userQuestions: () => ({ ask: async () => {
      asks++;
      return { answers: [{ id: 'another-question', selected: [allowOnceLabel('zh')] }] };
    } }),
    language: () => 'zh',
  });
  const exec = { name: 'read', agent: { session: {} } };
  const failed = { kind: 'deny', info: { code: AUTO_REVIEW_FAILED_CODE } };
  const denied = { kind: 'deny', info: { code: AUTO_REVIEW_DENIED_CODE } };
  assert.equal(await listener(exec, async () => denied), denied);
  for (const session of [{ header: { origin: 'subagent' } }, { policy: 'never' }]) {
    assert.equal(await listener({ ...exec, agent: { session } }, async () => failed), failed);
  }
  assert.equal(asks, 0);
  assert.equal(await listener(exec, async () => failed), failed);
  assert.equal(asks, 1);
});

test('真实 Cordis：无论内置 auto-review 先注册还是后注册，keepOutermost 始终处于最外层', async () => {
  for (const order of ['review-first', 'choice-first']) {
    const root = new Context();
    const trace = [];
    const registerReview = () => root.on('tools/pre-execute', async (_exec, next) => {
      trace.push('review');
      await next();
      return { kind: 'deny', info: { code: AUTO_REVIEW_DENIED_CODE, reason: 'blocked' } };
    }, { global: true, prepend: true });

    const registerChoice = () => keepOutermost(root, 'tools/pre-execute', async (_exec, next) => {
      trace.push('choice-before');
      const gate = await next();
      trace.push(`choice-after:${gate.kind}`);
      return { kind: 'allow' };
    });

    if (order === 'review-first') {
      registerReview();
      registerChoice();
    } else {
      registerChoice();
      registerReview();
    }
    // 等待 keepOutermost 的微任务重排完成
    await Promise.resolve();
    await Promise.resolve();

    const result = await root.waterfall('tools/pre-execute', { name: 'pwsh' }, async () => ({ kind: 'allow' }));
    assert.deepEqual(result, { kind: 'allow' }, `加载顺序 ${order} 应拿到审查结果并覆写`);
    assert.deepEqual(trace, ['choice-before', 'review', 'choice-after:deny']);
  }
});
