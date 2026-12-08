import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDER_NAMES, displayModelName, dshModelName } from '../lib/names.js';
import { modelEntries } from '../lib/models.js';
import { resolveConfig } from '../lib/config.js';
import { clientHarness } from '../fixtures/client.mjs';

test('前端预览和 DSH 同步使用相同供应商简称，区分 WorkBuddy 国内与国际版', () => {
  const client = clientHarness();
  const names = {
    workbuddy: 'WorkBuddy', 'workbuddy-ai': 'WorkBuddy GL', 'opencode-zen-free': 'OpenCode',
    'qoder-cn': 'Qoder', qoder: 'Qoder GL', 'trae-cn': 'Trae', 'trae-global': 'Trae GL',
    zcode: 'ZCode', 'mimo-app': 'MiMo', 'commandcode-plan': 'CommandCode', cline: 'Cline', codex: 'Codex',
    codearts: 'CodeArts', 'doubao-work': 'DoubaoWork', qwenwork: 'QwenWork', 'minimax-code': 'MiniMax Code',
  };
  for (const [id, shortName] of Object.entries(names)) {
    const row = { id: `${id}/deepseek-v4.1-flash`, name: 'DeepSeek V4.1 Flash' };
    const expected = `DeepSeek V4.1 Flash ${shortName}`;
    assert.equal(displayModelName(row), expected);
    assert.equal(client.module.displayModelName(row, PROVIDER_NAMES), expected);
  }
});

test('重复同步不叠加简称，手工名称、完整 ID、排序及勾选原样保存', () => {
  const config = resolveConfig({ autoRoute: false, models: [
    { id: 'workbuddy/model', name: 'DeepSeek-Flash' },
    { id: 'workbuddy-ai/model', name: 'Deepseek-V4.1-Flash WorkBuddy GL' },
    { id: 'opencode-zen-free/model', name: 'DeepSeek V4.1 Flash opencode' },
    { id: 'qoder-cn/unselected', enabled: false },
  ] });
  const before = structuredClone(config);
  const entries = modelEntries(config);
  assert.deepEqual(config, before);
  assert.deepEqual(entries.map((row) => row.id), ['workbuddy/model', 'workbuddy-ai/model', 'opencode-zen-free/model']);
  assert.deepEqual(entries.map((row) => row.name), ['DeepSeek-V4.1-Flash WorkBuddy', 'DeepSeek-V4.1-Flash WorkBuddy GL', 'DeepSeek-V4.1-Flash OpenCode'], 'DSH 名字本名空格换 -，后缀保留空格');
  assert.deepEqual(modelEntries(config), entries);
});

test('前端和 DSH 统一 Flash 别名并保留尾缀，不误改其他版本或手工前缀', () => {
  const client = clientHarness();
  for (const [name, expected] of [
    ['DeepSeek-Flash', 'DeepSeek V4.1 Flash'],
    ['deepseek flash', 'DeepSeek V4.1 Flash'],
    ['Deepseek-V4.1-Flash', 'DeepSeek V4.1 Flash'],
    ['DeepSeek_V4.1_Flash', 'DeepSeek V4.1 Flash'],
    ['DeepSeek V4.1 Flash Free', 'DeepSeek V4.1 Flash Free'],
    ['DeepSeek-V4.1-Flash (Max)', 'DeepSeek V4.1 Flash (Max)'],
    ['DeepSeek-Flash Qoder', 'DeepSeek V4.1 Flash Qoder'],
    ['DeepSeek V3 Flash', 'DeepSeek V3 Flash'],
    ['DeepSeek V4.2 Flash', 'DeepSeek V4.2 Flash'],
    ['DeepSeek V4.1 Pro', 'DeepSeek V4.1 Pro'],
    ['DeepSeek Flashlight', 'DeepSeek Flashlight'],
    ['我的 DeepSeek Flash', '我的 DeepSeek Flash'],
    ['Qwen3.8-Flash', 'Qwen3.8-Flash'],
    ['Qwen4-Max 预览版', 'Qwen4-Max Preview'],
    ['Qwen4-Max（预览版）', 'Qwen4-Max Preview'],
    ['hy4-flash', 'Hy4-Flash'],
    ['hy4 flash', 'Hy4-Flash'],
    ['hy4_flash', 'Hy4-Flash'],
    ['HY4-Flash (Free)', 'Hy4-Flash (Free)'],
  ]) {
    const row = { id: 'qoder-cn/dfmodel', name };
    const label = expected.endsWith(' Qoder') ? expected : `${expected} Qoder`;
    assert.equal(displayModelName(row), label);
    assert.equal(client.module.displayModelName(row, PROVIDER_NAMES), label);
    assert.equal(row.name, name);
  }
});

test('DSH 名字本名内空格换 -，与供应商后缀保留空格，已带后缀不重复', () => {
  assert.equal(dshModelName({ id: 'qoder-cn/x', name: 'DeepSeek V4.1 Flash' }), 'DeepSeek-V4.1-Flash Qoder');
  assert.equal(dshModelName({ id: 'trae-cn/x', name: 'LongCat 2.5 Free' }), 'LongCat-2.5 Trae');
  assert.equal(dshModelName({ id: 'workbuddy/x', name: 'DeepSeek V4.1 Flash WorkBuddy' }), 'DeepSeek-V4.1-Flash WorkBuddy');
  assert.equal(dshModelName({ id: 'qwenwork/x', name: 'Qwen4-Max 预览版' }), 'Qwen4-Max-Preview QwenWork');
  assert.equal(displayModelName({ id: 'qoder-cn/x', name: 'DeepSeek V4.1 Flash' }), 'DeepSeek V4.1 Flash Qoder', '卡片管理显示仍保留空格');
});

test('DSH 显示去掉独立 Free 标签，自动组和原始路由 ID 保持不变，不误改 Freestyle 名称', () => {
  for (const autoRoute of [true, false]) {
    const config = resolveConfig({ autoRoute, models: [
      { id: 'opencode-zen-free/longcat-2.5-free', name: 'LongCat 2.5 Free' },
      { id: 'opencode-zen-free/minimax-m3.1-flash-free', name: 'MiniMax M3.1 Flash Free' },
      { id: 'trae-cn/minimax-m3.1-flash-max', name: 'MiniMax-M3.1-Flash (Max)' },
      { id: 'custom/freestyle-2', name: 'Freestyle-2' },
    ] });
    const original = structuredClone(config);
    const entries = modelEntries(config);
    assert.deepEqual(entries.map(({ id, name }) => [id, name]), autoRoute ? [
      ['auto:longcat-2.5-free', 'LongCat-2.5'],
      ['auto:minimax-m3.1-flash-free', 'MiniMax-M3.1-Flash'],
      ['auto:freestyle-2', 'Freestyle-2'],
    ] : [
      ['opencode-zen-free/longcat-2.5-free', 'LongCat-2.5 OpenCode'],
      ['opencode-zen-free/minimax-m3.1-flash-free', 'MiniMax-M3.1-Flash OpenCode'],
      ['trae-cn/minimax-m3.1-flash-max', 'MiniMax-M3.1-Flash-(Max) Trae'],
      ['custom/freestyle-2', 'Freestyle-2 Custom'],
    ]);
    assert.deepEqual(config, original, '仅改变同步显示名，不改保存的名称、ID 或候选');
  }
  for (const name of ['Model-Free', 'Model_Free', 'Model (Free)', 'Model（Free）', 'Model-(Free)', 'Model-（Free）', 'Model_(Free)']) {
    assert.equal(dshModelName({ id: 'custom/model', name }), 'Model Custom');
  }
  assert.equal(dshModelName({ id: 'custom/model', name: 'Model Free (Max)' }), 'Model-(Max) Custom');
  assert.equal(dshModelName({ id: 'custom/model', name: 'Model-(Free)-(Max)' }), 'Model-(Max) Custom');
  assert.equal(dshModelName({ id: 'workbuddy/hy4-flash', name: 'Hy4-Flash (Free)' }), 'Hy4-Flash WorkBuddy');
  assert.equal(dshModelName({ id: 'workbuddy/hy4-flash', name: 'Hy4-Flash-(Free)' }), 'Hy4-Flash WorkBuddy');
  assert.equal(dshModelName({ id: 'my-routing-group', name: 'Model Free' }), 'Model', '无渠道前缀的路由组不追加供应商');
});

test('MiniMax 渠道裸 M 系列名称补齐 MiniMax 前缀，不进自动路由时末尾带供应商标识', () => {
  const client = clientHarness();
  for (const [row, cardName, dshName] of [
    [{ id: 'minimax-code/m3', name: 'M3' }, 'MiniMax M3 MiniMax Code', 'MiniMax-M3 MiniMax Code'],
    [{ id: 'minimax-code/m4', name: 'M4' }, 'MiniMax M4 MiniMax Code', 'MiniMax-M4 MiniMax Code'],
    [{ id: 'minimax-code/m3.1', name: 'M3.1' }, 'MiniMax M3.1 MiniMax Code', 'MiniMax-M3.1 MiniMax Code'],
    [{ id: 'minimax-code/m3.1-flash', name: 'M3.1-Flash' }, 'MiniMax M3.1-Flash MiniMax Code', 'MiniMax-M3.1-Flash MiniMax Code'],
    [{ id: 'minimax-code/m3.1-flash', name: 'm3.1-flash' }, 'MiniMax M3.1-Flash MiniMax Code', 'MiniMax-M3.1-Flash MiniMax Code'],
    [{ id: 'minimax-code/minimax-m3', name: 'MiniMax-M3' }, 'MiniMax-M3 MiniMax Code', 'MiniMax-M3 MiniMax Code'],
    [{ id: 'minimax-code/hy', name: 'hy4-flash' }, 'Hy4-Flash MiniMax Code', 'Hy4-Flash MiniMax Code'],
    [{ id: 'workbuddy/minimax-m4', name: 'M4' }, 'MiniMax M4 WorkBuddy', 'MiniMax-M4 WorkBuddy'],
    [{ id: 'new-provider/glm-5.3', name: 'GLM-5.3' }, 'GLM-5.3', 'GLM-5.3 New-Provider'],
    [{ id: 'constructor/custom', name: '未知供应商' }, '未知供应商', '未知供应商 Constructor'],
    [{ id: 'custom/m4', name: 'M4' }, 'M4', 'M4 Custom'],
  ]) {
    assert.equal(displayModelName(row), cardName);
    assert.equal(client.module.displayModelName(row, PROVIDER_NAMES), cardName);
    assert.equal(dshModelName(row), dshName);
  }
});

test('未知供应商、路由组和空白新条目不猜供应商，已含简称不会重复追加', () => {
  const client = clientHarness();
  for (const row of [
    { id: 'my-routing-group', name: '自动选路' }, { id: 'group/custom', name: '自定义' },
    { id: 'constructor/custom', name: '未知供应商' }, { id: 'toString/model', name: '未知模型' },
    { id: '', name: '' }, { id: 'workbuddy/model', name: 'WorkBuddy' },
    { id: 'workbuddy-ai/model', name: 'Some WorkBuddy GL' },
  ]) {
    assert.equal(displayModelName(row), row.name);
    assert.equal(client.module.displayModelName(row, PROVIDER_NAMES), row.name);
  }
});
