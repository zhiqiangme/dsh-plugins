/**
 * 浏览器半侧：DSH「插件」页里的「自动审查增强」图形化设置卡片。
 *
 * 采用与本仓库其他插件一致的无构建链手写 bundle 方案：
 *   - 挂载到 `plugins.bundle.config`（key = 包名）与 `plugins.row.config`（key = 包名#行 id）；
 *   - 只写入本插件的权限和审查策略。订阅 DSH 的模型设置仅用于展示。
 *   - 宿主状态与一键模型协议测试走同源 `ctx.webServer` 路由。
 */

window.__ModuleLoader__.load({
  id: '@zhiqiangme/dsh-auto-review',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;

    const React = require('react');
    const h = React.createElement;
    const {
      useCallback, useEffect, useState, useSyncExternalStore,
    } = React;

    const name = 'dsh-auto-review-client';
    const inject = ['slots', 'locale', 'configForms'];
    const namespace = 'settings.dsh-auto-review';

    const PACKAGE_NAME = '@zhiqiangme/dsh-auto-review';
    const ENTRY_ID = 'dsh-auto-review';
    const REVIEW_MODEL_ID = 'auxiliary-model-auto-review';
    const STATUS_PATH = '/plugins/dsh-auto-review/status';
    const TEST_PATH = '/plugins/dsh-auto-review/test';

    const TABS = [
      ['general', 'tabGeneral'],
      ['policy', 'tabPolicy'],
    ];

    const MAX_RETRIES = 10;

    const DEFAULTS = Object.freeze({
      defaultAutoReview: true,
      scope: 'all',
      reviewInternet: true,
      reviewMcp: true,
      chineseReason: true,
      onBlock: 'deny',
      reviewTimeoutMs: 60_000,
      reviewRetries: 1,
    });

    const openedPages = new WeakSet();
    function showPanelFromTop(element) {
      const page = element?.closest('[data-plugin-config]');
      if (!page || openedPages.has(page)) return;
      openedPages.add(page);
      for (let node = page.parentElement; node; node = node.parentElement) node.scrollTop = 0;
    }

    const CSS = `
.dsm-ar-review-toggle{align-self:flex-start;display:inline-flex;align-items:center;gap:6px;margin:6px 24px 0;padding:4px 0;background:transparent;color:var(--dsw-alias-state-business-primary,#5686fe);font:inherit;font-size:13px;line-height:20px;border:0;cursor:pointer}
.dsm-ar-review-toggle::before{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);margin:0 3px}
.dsm-ar-review-toggle[aria-expanded="true"]::before{transform:rotate(45deg) translateY(-2px)}
.dsm-ar-review-toggle[aria-expanded="false"] + [data-dsm-ar-detail]{display:none}
.dsm-ar-review-toggle:hover{text-decoration:underline}
[data-question-scroll] > div:has(+ .dsm-ar-review-toggle) > h2{font-size:14px;font-weight:400;color:var(--dsw-alias-label-secondary,inherit)}
[data-question-scroll] > div:has(+ .dsm-ar-review-toggle) > h2::first-line{font-size:16px;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}
[data-plugin-detail="@zhiqiangme/dsh-auto-review"] section[data-plugin-config]{order:-1}
.dsm-ar-card{--dsm-ar-accent:var(--dsw-alias-state-business-primary,#5686fe);--dsm-ar-text:var(--dsw-alias-label-primary,#e6e6e6);--dsm-ar-muted:var(--dsw-alias-label-secondary,#c6c9d0);--dsm-ar-faint:var(--dsw-alias-label-tertiary,#999);--dsm-ar-line:var(--dsw-alias-border-l2,#36373b);--dsm-ar-line-soft:var(--dsw-alias-border-l1,#ffffff0f);--dsm-ar-line-strong:var(--dsw-alias-border-l3,#4b4d54);--dsm-ar-surface:var(--dsw-alias-bg-layer-2,#25262b);--dsm-ar-base:var(--dsw-alias-bg-base,#1b1c20);--dsm-ar-raised:var(--dsw-alias-button-elevated-fill,var(--dsw-alias-bg-layer-3,#34363e));--dsm-ar-fill:var(--dsw-alias-interactive-bg-hover,#ffffff12);--dsm-ar-hover:var(--dsw-alias-interactive-bg-hover,#ffffff14);--dsm-ar-hover-strong:var(--dsw-alias-interactive-bg-active,#ffffff1f);--dsm-ar-ok:var(--dsw-alias-state-success-primary,#3fb950);--dsm-ar-warn:var(--dsw-alias-state-warn-primary,#f59e0b);--dsm-ar-error:var(--dsw-alias-state-error-primary,#d92d20);--dsm-ar-ease:cubic-bezier(.2,.8,.2,1);--dsm-ar-spring:cubic-bezier(.34,1.56,.64,1);box-sizing:border-box;color:var(--dsm-ar-text);font-size:13px;line-height:1.55}
.dsm-ar-card{container:dsm-ar / inline-size;min-width:0;border:1px solid var(--dsm-ar-line);border-radius:12px;background:var(--dsm-ar-surface)}
.dsm-ar-card *{box-sizing:border-box}
.dsm-ar-desc{margin:4px 0 0;color:var(--dsm-ar-muted);font-size:12px;line-height:1.5}
.dsm-ar-nav{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 20px 0 10px;box-shadow:inset 0 -1px 0 var(--dsm-ar-line)}
.dsm-ar-ready{display:inline-flex;align-items:center;gap:7px;font-size:12px;white-space:nowrap;color:var(--dsm-ar-muted)}
.dsm-ar-ready::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--dsm-ar-ok)}
.dsm-ar-ready[data-tone=warn]::before{background:var(--dsm-ar-warn)}
.dsm-ar-tabs{display:flex;gap:6px;min-width:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
.dsm-ar-tab{appearance:none;position:relative;flex:none;display:inline-flex;align-items:center;gap:6px;padding:14px 10px;border:0;background:transparent;color:var(--dsm-ar-muted);font:inherit;font-weight:500;white-space:nowrap;cursor:pointer;transition:color .15s ease}
.dsm-ar-tab:hover,.dsm-ar-tab[aria-selected=true]{color:var(--dsm-ar-text)}
.dsm-ar-tab[aria-selected=true]::after{content:"";position:absolute;left:10px;right:10px;bottom:0;height:2px;border-radius:2px;background:var(--dsm-ar-text)}
.dsm-ar-tab:focus-visible{outline:2px solid var(--dsm-ar-accent);outline-offset:-2px}
.dsm-ar-btn:focus-visible,.dsm-ar-switch:focus-visible{outline:2px solid var(--dsm-ar-accent);outline-offset:2px}
.dsm-ar-panel{min-width:0;padding:16px 20px 20px}
.dsm-ar-section+.dsm-ar-section{margin-top:18px;border-top:1px solid var(--dsm-ar-line);padding-top:16px}
.dsm-ar-section-title{color:var(--dsm-ar-text);font-size:14px;font-weight:600;line-height:1.5}
.dsm-ar-general{padding-block:20px}
.dsm-ar-general .dsm-ar-setting-hint{margin:4px 0 0;overflow-wrap:anywhere}
.dsm-ar-model-status{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px 16px}
.dsm-ar-model-status .dsm-ar-line{overflow-wrap:anywhere;margin:4px 0 0}
.dsm-ar-default{display:flex;align-items:center;justify-content:space-between;gap:16px;cursor:pointer}
.dsm-ar-default .dsm-ar-setting-copy{min-width:0}
.dsm-ar-recent{display:flex;align-items:baseline;gap:6px 18px;flex-wrap:wrap}
.dsm-ar-recent .dsm-ar-line{margin:0;overflow-wrap:anywhere;word-break:normal}
.dsm-ar-recent .dsm-ar-section-title{font-size:13px}
.dsm-ar-outcome{font-weight:500;color:var(--dsm-ar-muted)}
.dsm-ar-outcome[data-result=allow]{color:var(--dsm-ar-ok)}
.dsm-ar-outcome:is([data-result=error],[data-result=invalid],[data-result=timeout],[data-result=deny]){color:var(--dsm-ar-warn)}
.dsm-ar-setting-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid var(--dsm-ar-line-soft)}
.dsm-ar-setting-row:first-of-type{padding-top:8px}
.dsm-ar-setting-row:last-child{border-bottom:0;padding-bottom:0}
.dsm-ar-setting-row.is-toggle{cursor:pointer}
.dsm-ar-setting-row.is-disabled{opacity:.55;cursor:not-allowed}
.dsm-ar-setting-copy{display:flex;flex-direction:column;gap:2px;flex:1;min-width:200px}
.dsm-ar-setting-title{color:var(--dsm-ar-text);font-size:13px;font-weight:500;line-height:1.45}
.dsm-ar-setting-hint{color:var(--dsm-ar-faint);font-size:12px;line-height:1.55}
.dsm-ar-setting-control{flex:none;display:flex;align-items:center}
.dsm-ar-policy .dsm-ar-setting-copy{min-width:0;gap:4px}
.dsm-ar-policy .dsm-ar-setting-hint{color:var(--dsm-ar-muted);overflow-wrap:anywhere}
.dsm-ar-choices,.dsm-ar-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:10px}
.dsm-ar-choice{display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border:1px solid var(--dsm-ar-line-strong);border-radius:10px;cursor:pointer;transition:background .15s,border-color .15s}
.dsm-ar-choice:hover{background:var(--dsm-ar-fill)}
.dsm-ar-choice:has(:checked){background:color-mix(in srgb,var(--dsm-ar-accent) 8%,transparent);border-color:var(--dsm-ar-accent)}
.dsm-ar-choice:has(:disabled){cursor:not-allowed;opacity:.65}
.dsm-ar-choice input{appearance:none;flex:none;width:15px;height:15px;margin:2px 0 0;border-radius:50%;border:1px solid var(--dsm-ar-faint);cursor:inherit}
.dsm-ar-choice input:checked{border:4px solid var(--dsm-ar-accent);background:var(--dsm-ar-surface)}
.dsm-ar-choice input:focus-visible{outline:2px solid var(--dsm-ar-accent);outline-offset:2px}
.dsm-ar-policy .dsm-ar-setting-row{padding:0;border:0}
.dsm-ar-policy .dsm-ar-section-title+.dsm-ar-setting-row{margin-top:10px}
.dsm-ar-policy .dsm-ar-section>.dsm-ar-setting-row+.dsm-ar-setting-row{margin-top:12px;padding-top:12px;border-top:1px solid var(--dsm-ar-line-soft)}
.dsm-ar-policy .is-toggle{flex-wrap:nowrap;margin-top:14px}
.dsm-ar-filters .is-toggle{margin:0;padding:10px 14px;border-radius:8px;background:color-mix(in srgb,var(--dsm-ar-base) 45%,transparent)}
.dsm-ar-policy .dsm-ar-setting-control{gap:12px}
.dsm-ar-policy .dsm-ar-num-wrap:has([aria-invalid=true]){border-color:var(--dsm-ar-error)}
@container dsm-ar (max-width:600px){
  .dsm-ar-choices,.dsm-ar-filters{grid-template-columns:1fr;gap:8px}
  .dsm-ar-policy .dsm-ar-setting-row:not(.is-toggle){flex-direction:column;align-items:flex-start;gap:10px}
  .dsm-ar-policy .dsm-ar-setting-control{flex-wrap:wrap;gap:8px}
}
.dsm-ar-num-wrap{display:inline-flex;align-items:center;gap:4px;min-height:34px;padding:0 10px;border-radius:8px;border:1px solid var(--dsm-ar-line);background:var(--dsm-ar-base);transition:border-color .15s,box-shadow .15s}
.dsm-ar-num-wrap:hover:not([data-disabled=true]){border-color:var(--dsm-ar-line-strong)}
.dsm-ar-num-wrap:focus-within{border-color:var(--dsm-ar-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsm-ar-accent) 22%,transparent)}
.dsm-ar-num-wrap[data-disabled=true]{opacity:.55;cursor:not-allowed}
.dsm-ar-num-input{width:96px;border:0;background:transparent;color:var(--dsm-ar-text);font:inherit;font-size:13px;text-align:right;font-variant-numeric:tabular-nums;padding:5px 0;outline:none;appearance:textfield;-moz-appearance:textfield}
.dsm-ar-num-input::-webkit-inner-spin-button,.dsm-ar-num-input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.dsm-ar-num-input:disabled{cursor:not-allowed}
.dsm-ar-num-unit{color:var(--dsm-ar-faint);font-size:12px;user-select:none}
.dsm-ar-model-status .dsm-ar-btn{display:inline-flex;align-items:center;gap:6px}
.dsm-ar-switch{appearance:none;-webkit-appearance:none;flex:none;position:relative;width:36px;height:20px;margin:0;border-radius:999px;background:var(--dsw-alias-border-l4,var(--dsm-ar-line-strong));cursor:pointer;transition:background .18s ease}
.dsm-ar-switch::before{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px #0004;transition:transform .26s var(--dsm-ar-spring),width .15s ease}
.dsm-ar-switch:checked{background:var(--dsm-ar-accent)}
.dsm-ar-switch:checked::before{transform:translateX(16px)}
.dsm-ar-switch:active:not(:disabled)::before{width:20px}
.dsm-ar-switch:checked:active:not(:disabled)::before{transform:translateX(12px)}
.dsm-ar-switch:disabled{opacity:.45;cursor:not-allowed}
.dsm-ar-hint{margin:6px 0 0;color:var(--dsm-ar-faint);font-size:12px;line-height:1.6}
.dsm-ar-line{margin:6px 0 0;color:var(--dsm-ar-faint);font-size:12px;line-height:1.6;word-break:break-all}
.dsm-ar-line strong{color:var(--dsm-ar-muted);font-weight:500}
.dsm-ar-btn{appearance:none;font:inherit;cursor:pointer;border:1px solid var(--dsm-ar-line);border-radius:8px;padding:5px 14px;font-size:13px;line-height:1.5;background:transparent;color:var(--dsm-ar-muted);white-space:nowrap;transition:background-color .15s,border-color .15s,color .15s,transform .12s}
.dsm-ar-btn:hover:not(:disabled){border-color:var(--dsm-ar-line-strong);color:var(--dsm-ar-text);background:var(--dsm-ar-hover)}
.dsm-ar-btn:active:not(:disabled){transform:scale(.98)}
.dsm-ar-btn:disabled{cursor:not-allowed;opacity:.55}
.dsm-ar-btn-small{padding:3px 10px;font-size:12px}
.dsm-ar-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill,#e6e6e6);color:var(--dsw-alias-label-primary-foreground,#202126)}
.dsm-ar-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#c6c9d0);color:var(--dsw-alias-label-primary-foreground,#202126)}
.dsm-ar-btn-primary:disabled{opacity:1;background:var(--dsm-ar-hover);color:var(--dsm-ar-faint)}
.dsm-ar-notice{margin:10px 0 0;font-size:12px;line-height:1.6;word-break:break-word;padding:8px 10px;border-radius:8px;border:1px solid var(--dsm-ar-line);background:var(--dsm-ar-base)}
.dsm-ar-notice-ok{border-color:var(--dsm-ar-ok);color:var(--dsm-ar-ok)}
.dsm-ar-notice-warn{border-color:var(--dsm-ar-warn);color:var(--dsm-ar-warn)}
.dsm-ar-notice-error{border-color:var(--dsm-ar-error);color:var(--dsm-ar-error)}
.dsm-ar-raw{margin:6px 0 0;padding:6px 8px;border-radius:6px;background:var(--dsm-ar-surface);color:var(--dsm-ar-muted);font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11.5px;white-space:pre-wrap;word-break:break-all}
.dsm-ar-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:12px 20px;border-top:1px solid var(--dsm-ar-line);border-radius:0 0 12px 12px;background:var(--dsm-ar-surface)}
.dsm-ar-status{display:flex;align-items:center;gap:8px;flex:1 1 200px;min-width:0;margin:0;color:var(--dsm-ar-muted);font-size:12px}
.dsm-ar-status::before{content:"";flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsm-ar-faint)}
.dsm-ar-status[data-tone=ok]{color:var(--dsm-ar-ok)}
.dsm-ar-status[data-tone=ok]::before{background:var(--dsm-ar-ok)}
.dsm-ar-status[data-tone=warn]{color:var(--dsm-ar-text);font-weight:500}
.dsm-ar-status[data-tone=warn]::before{background:var(--dsm-ar-warn)}
.dsm-ar-status[data-tone=error]{color:var(--dsm-ar-error)}
.dsm-ar-status[data-tone=error]::before{background:var(--dsm-ar-error)}
.dsm-ar-actions{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}
/* 宿主侧栏宽度可调，布局应随插件卡片的实际宽度切换。 */
@container dsm-ar (max-width:640px){
  .dsm-ar-panel,.dsm-ar-foot{padding-inline:14px}
  .dsm-ar-nav{padding:0 14px 0 4px}
  .dsm-ar-tabs{gap:0}
  .dsm-ar-setting-row{flex-wrap:wrap}
  .dsm-ar-setting-control{max-width:100%}
}
@container dsm-ar (max-width:520px){
  .dsm-ar-ready{display:none}
  .dsm-ar-foot{gap:8px}
  .dsm-ar-status[data-tone=idle]{flex-basis:auto}
  .dsm-ar-actions{gap:6px}
  .dsm-ar-tab{font-size:12px}
  .dsm-ar-recent{flex-direction:column}
}
@container dsm-ar (max-width:400px){
  .dsm-ar-tabs{width:100%}
  .dsm-ar-tab{flex:1 1 auto;justify-content:center;padding:12px 5px;white-space:normal;overflow-wrap:anywhere}
}
@keyframes dsm-ar-rise{from{opacity:0;transform:translateY(6px)}}
.dsm-ar-panel>*{animation:dsm-ar-rise .28s var(--dsm-ar-ease) backwards}
@supports (anchor-name:--a) and (anchor-scope:--a){
.dsm-ar-tabs{position:relative;anchor-scope:--dsm-ar-tab}
.dsm-ar-tabs::before{content:"";position:absolute;position-anchor:--dsm-ar-tab;left:calc(anchor(left) + 10px);right:calc(anchor(right) + 10px);bottom:anchor(bottom);height:2px;border-radius:2px;background:var(--dsm-ar-text);transition:left .28s var(--dsm-ar-ease),right .28s var(--dsm-ar-ease)}
.dsm-ar-tab[aria-selected=true]{anchor-name:--dsm-ar-tab}
.dsm-ar-tab[aria-selected=true]::after{content:none}
}
@media (prefers-reduced-motion:reduce){.dsm-ar-card,.dsm-ar-card *,.dsm-ar-card *::before,.dsm-ar-card *::after{animation:none!important;transition:none!important}}
`;

    // 所有字典值必须是字符串（DSH 的 t(key, params) 仅支持 `{name}` 占位符插值）。
    const zh = {
      showReviewDetails: '查看指令和参数',
      hideReviewDetails: '收起指令和参数',
      title: '自动审查增强',
      summary: '新会话默认开启自动审查，并可测试 DSH 当前的审查模型。',
      tabGeneral: '常规设置',
      tabPolicy: '审查策略与拦截',
      chipAutoReady: '内置审查已就绪',
      chipAutoMissing: '内置审查未启用',
      defaultSwitchLabel: '新会话默认开启自动审查',
      defaultSwitchHint: '仅影响新建的空白主会话。',
      defaultAutoMissingHint: '内置自动审查未启用，新会话将使用 {fallback}。',
      defaultFallbackNote: '关闭后使用 DSH 默认权限（{fallback}）。',
      modelLabel: '当前审查模型',
      followMain: '跟随会话主模型',
      followAuxiliary: '跟随默认辅助模型',
      automatic: '自动选择',
      modelUnavailable: '无法读取 DSH 的审查模型设置',
      modelHint: '在「插件 → 自动授权审查」中更改模型和思考强度。',
      mainTestHint: '测试使用 DSH 默认主模型。',
      effortLabel: '思考强度',
      testBtn: '测试模型',
      testingBtn: '测试中…',
      testHint: '向 DSH 当前审查模型发送一次模拟审查请求。',
      testOk: '测试通过：{provider} / {model}（{ms} ms）→ {decision}',
      testFailed: '测试失败（{provider} / {model}，{ms} ms）：{reason}',
      testFailedNoRoute: '测试失败：{reason}',
      lastReviewTitle: '最近审查',
      lastReviewLine: '{time}  ·  {route}  ·  {ms} ms',
      lastReviewNone: '本次运行暂无审查记录',
      outcomeAllow: '放行',
      outcomeDeny: '拒绝',
      outcomeSkipped: '范围过滤直接放行',
      outcomeTimeout: '超时',
      outcomeError: '出错',
      outcomeAborted: '已中止',
      outcomeInvalid: '输出未通过协议校验',
      scopeSectionTitle: '审查范围',
      scopeAll: '所有工具调用',
      scopeAllHint: '每次调用都送审，包括项目内的普通文件读写。',
      scopeSensitive: '仅敏感操作',
      scopeSensitiveHint: '跳过项目内普通读写和部分查询。联网与 MCP 可单独设置。',
      scopeHint: '命令执行、项目外访问、配置写入、补丁、工作流、代理控制和未知工具仍需审查。',
      reviewInternet: '审查联网访问',
      reviewInternetHint: '网页搜索、抓取、研究和插件市场',
      reviewMcp: '审查 MCP 调用',
      reviewMcpHint: '外部工具调用和资源读取',
      onBlockLabel: '模型拒绝或审查失败时',
      onBlockAsk: '询问我',
      onBlockAskHint: '查看原因和操作详情，再选择维持拒绝或放行一次。未确认时维持拒绝。',
      onBlockDeny: '沿用 DSH 默认处理',
      onBlockDenyHint: '由 DSH 按当前权限设置处理，插件不再弹出选择卡片。',
      chineseReason: '用简体中文说明拒绝原因',
      chineseReasonHint: '要求模型说明操作的影响和拒绝理由。',
      timeoutSectionTitle: '超时与重试',
      timeoutLabel: '单次审查超时',
      timeoutUnit: '秒',
      timeoutHint: '每次审查默认等待 60 秒，设为 0 不限时。',
      timeoutReset: '恢复 60 秒',
      timeoutInvalid: '请输入 0 至 2147483.647 秒，最多保留三位小数。',
      retriesLabel: '失败后自动重试',
      retriesUnit: '次',
      retriesUnitSingular: '次',
      retriesHint: '仅在超时、请求出错或结果无效时重试；设为 0 不重试，默认 1 次。',
      retriesReset: '恢复 1 次',
      retriesInvalid: '自动重试次数请输入 0 至 10 之间的整数。',
      statusClean: '已保存',
      statusDirty: '有未保存的更改',
      statusReadOnly: '当前配置为只读，无法保存。',
      statusLoading: '正在读取插件配置…',
      statusLoadError: '读取插件配置失败，请重新打开插件页。',
      savedOk: '已保存，设置已生效',
      saveConflict: '未保存：配置可能已在其他页面更新，请先「重新载入」后再修改。',
      saveFailed: '保存失败：{reason}',
      resetDefaults: '恢复默认',
      resetPending: '已填入默认配置，点击「保存设置」后生效。',
      reload: '重新载入',
      save: '保存设置',
      saving: '保存中…',
    };

    const en = {
      showReviewDetails: 'Show command and arguments',
      hideReviewDetails: 'Hide command and arguments',
      title: 'Auto Review Enhanced',
      summary: 'Use Auto review for new sessions and test the current DSH reviewer.',
      tabGeneral: 'General',
      tabPolicy: 'Policy & blocking',
      chipAutoReady: 'Auto review ready',
      chipAutoMissing: 'Auto review disabled',
      defaultSwitchLabel: 'Use Auto review for new sessions',
      defaultSwitchHint: 'Applies only to new, blank main sessions.',
      defaultAutoMissingHint: 'Built-in Auto review is disabled. New sessions will use {fallback}.',
      defaultFallbackNote: ' When off, DSH uses its default permissions ({fallback}).',
      modelLabel: 'Current reviewer',
      followMain: 'Session model',
      followAuxiliary: 'Default auxiliary model',
      automatic: 'Automatic',
      modelUnavailable: 'DSH reviewer settings unavailable',
      modelHint: 'Change the model and reasoning effort in Plugins → Auto review.',
      mainTestHint: 'Tests use the default DSH main model.',
      effortLabel: 'Reasoning effort',
      testBtn: 'Test model',
      testingBtn: 'Testing…',
      testHint: 'Send a sample review to the current DSH reviewer.',
      testOk: 'Test passed: {provider} / {model} ({ms} ms) → {decision}',
      testFailed: 'Test failed ({provider} / {model}, {ms} ms): {reason}',
      testFailedNoRoute: 'Test failed: {reason}',
      lastReviewTitle: 'Last review',
      lastReviewLine: '{time}  ·  {route}  ·  {ms} ms',
      lastReviewNone: 'No reviews since startup',
      outcomeAllow: 'allow',
      outcomeDeny: 'deny',
      outcomeSkipped: 'skipped by scope',
      outcomeTimeout: 'timed out',
      outcomeError: 'error',
      outcomeAborted: 'aborted',
      outcomeInvalid: 'invalid protocol output',
      scopeSectionTitle: 'Review scope',
      scopeAll: 'All tool calls',
      scopeAllHint: 'Review every call, including ordinary file reads and writes in the project.',
      scopeSensitive: 'Sensitive operations only',
      scopeSensitiveHint: 'Skip routine project file access and some read-only queries. Choose whether to review web and MCP calls.',
      scopeHint: 'Commands, external paths, config writes, patches, workflows, agent controls and unknown tools still require review.',
      reviewInternet: 'Review web access',
      reviewInternetHint: 'Search, fetch, research and plugin marketplace',
      reviewMcp: 'Review MCP calls',
      reviewMcpHint: 'External tools and resource reads',
      onBlockLabel: 'When the reviewer denies a call or fails',
      onBlockAsk: 'Ask me',
      onBlockAskHint: 'Check the reason and details, then keep the denial or allow once. Unanswered requests stay denied.',
      onBlockDeny: 'Use DSH defaults',
      onBlockDenyHint: 'Follow the current DSH permissions without an extra prompt from the plugin.',
      chineseReason: 'Explain denials in Simplified Chinese',
      chineseReasonHint: 'Ask the reviewer to explain what the call does and why it was denied.',
      timeoutSectionTitle: 'Timeout & retries',
      timeoutLabel: 'Per-attempt timeout',
      timeoutUnit: 's',
      timeoutHint: 'Each attempt gets 60 seconds by default. Set 0 for no limit.',
      timeoutReset: 'Reset to 60 s',
      timeoutInvalid: 'Enter 0 to 2147483.647 seconds with up to three decimal places.',
      retriesLabel: 'Automatic retries on failure',
      retriesUnit: 'retries',
      retriesUnitSingular: 'retry',
      retriesHint: 'Only timeouts, errors and invalid results trigger a retry. Set 0 to disable (default: 1).',
      retriesReset: 'Reset to 1',
      retriesInvalid: 'Enter a whole number from 0 to 10 for automatic retries.',
      statusClean: 'Saved',
      statusDirty: 'Unsaved changes',
      statusReadOnly: 'Settings are read-only in this deployment.',
      statusLoading: 'Loading plugin settings…',
      statusLoadError: 'Could not read plugin settings. Reopen the plugin page.',
      savedOk: 'Saved and applied',
      saveConflict: 'Not saved: settings changed elsewhere. Reload and try again.',
      saveFailed: 'Save failed: {reason}',
      resetDefaults: 'Reset defaults',
      resetPending: 'Default values loaded. Click Save settings to apply.',
      reload: 'Reload',
      save: 'Save settings',
      saving: 'Saving…',
    };

    // DSH 0.3 的提问面板没有 detail 插槽，Markdown 也不渲染 HTML 折叠标签。
    // 只增强本插件的单选卡片，保留宿主管理的 Markdown、复制按钮和决策控件。
    function installReviewDetails(t) {
      if (typeof MutationObserver === 'undefined' || !document.body) return () => {};
      const selector = '[data-question-scroll]';
      const attach = (body) => {
        const header = body.previousElementSibling;
        if (header?.tagName !== 'HEADER' || !header.textContent.trim().startsWith('Auto review · ')) return;
        const title = body.querySelector(':scope > div > h2[id]');
        const detail = title?.parentElement.nextElementSibling;
        const options = detail?.nextElementSibling;
        if (!options?.matches('[role="radiogroup"]') || options.querySelectorAll('[data-option-row]').length !== 2) return;
        if (detail.id || detail.hasAttribute('data-dsm-ar-detail')) return;

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'dsm-ar-review-toggle';
        detail.id = `${title.id}-review-details`;
        detail.setAttribute('data-dsm-ar-detail', '');
        button.setAttribute('aria-controls', detail.id);
        const setExpanded = (open) => {
          button.setAttribute('aria-expanded', String(open));
          button.textContent = t(open ? 'hideReviewDetails' : 'showReviewDetails');
        };
        setExpanded(false);
        button.addEventListener('click', () => setExpanded(button.getAttribute('aria-expanded') !== 'true'));
        detail.before(button);
      };
      // 提问可以在切换会话、最小化后重新挂载。只检查新插入的子树，避免每次流式输出都扫描整页。
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.matches(selector)) attach(node);
            else node.querySelectorAll(selector).forEach(attach);
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      document.querySelectorAll(selector).forEach(attach);
      return () => {
        observer.disconnect();
        document.querySelectorAll('.dsm-ar-review-toggle').forEach((button) => button.remove());
        document.querySelectorAll('[data-dsm-ar-detail]').forEach((detail) => {
          detail.removeAttribute('data-dsm-ar-detail');
          detail.removeAttribute('id');
        });
      };
    }

    function ensureStyle() {
      if (typeof document === 'undefined') return;
      const id = `${name}/client.css`;
      if (document.querySelector(`style[data-plugin-css="${id}"]`)) return;
      const tag = document.createElement('style');
      tag.dataset.plugin = name;
      tag.dataset.pluginCss = id;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    function errorText(error) {
      return error instanceof Error ? error.message : String(error);
    }

    async function requestJson(path, method = 'GET', body) {
      const response = await fetch(path, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      let payload;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      if (!payload) throw new Error(`HTTP ${response.status}`);
      if (!response.ok) throw new Error(payload.reason ?? `HTTP ${response.status}`);
      return payload;
    }

    function normalizeRetries(value) {
      if (typeof value !== 'number' && typeof value !== 'string') return DEFAULTS.reviewRetries;
      if (typeof value === 'string' && value.trim() === '') return DEFAULTS.reviewRetries;
      const raw = Number(value);
      if (!Number.isFinite(raw) || raw < 0) return DEFAULTS.reviewRetries;
      return Math.min(Math.floor(raw), MAX_RETRIES);
    }

    /** 把原始配置快照归一化成稳定结构，便于脏态比较与保存。 */
    function normalizeDraft(value) {
      const source = value && typeof value === 'object' ? value : {};
      const rawScope = String(source.scope ?? DEFAULTS.scope).trim().toLowerCase();
      const rawOnBlock = String(source.onBlock ?? DEFAULTS.onBlock).trim().toLowerCase();
      const rawTimeout = Number(source.reviewTimeoutMs ?? DEFAULTS.reviewTimeoutMs);
      return {
        defaultAutoReview: source.defaultAutoReview !== false,
        scope: rawScope === 'sensitive' ? 'sensitive' : 'all',
        reviewInternet: source.reviewInternet !== false,
        reviewMcp: source.reviewMcp !== false,
        chineseReason: source.chineseReason !== false,
        onBlock: rawOnBlock === 'ask' ? 'ask' : 'deny',
        reviewTimeoutMs: Number.isFinite(rawTimeout) && rawTimeout >= 0 ? Math.floor(rawTimeout) : DEFAULTS.reviewTimeoutMs,
        reviewRetries: normalizeRetries(source.reviewRetries),
      };
    }

    function defaultDraft(base) {
      return normalizeDraft({ ...DEFAULTS, ...(base && typeof base === 'object' ? base : {}) });
    }

    function buildSaveOps(draft) {
      const normalized = normalizeDraft(draft);
      return Object.keys(DEFAULTS).map((field) => ({
        op: 'set',
        path: [field],
        value: normalized[field],
      }));
    }

    // 主模型随会话变化。这里只展示跟随关系，最近审查记录才代表实际发出的请求。
    function reviewerLabel(task, shared, t) {
      if (task.status !== 'ready') return t(task.status === 'loading' ? 'statusLoading' : 'modelUnavailable');
      const source = task.value.model ?? 'primary';
      const usesShared = source === 'auxiliary';
      const defaults = shared.status === 'ready' ? shared.value : undefined;
      const route = usesShared ? defaults?.model ?? 'automatic' : source;
      const effort = task.value.reasoningEffort ?? (usesShared ? defaults?.reasoningEffort : undefined);
      return [
        usesShared && t('followAuxiliary'),
        usesShared && !defaults ? t('modelUnavailable')
          : route === 'primary' ? t('followMain')
            : route === 'automatic' ? t('automatic') : route.provider + ' / ' + route.model,
        effort && t('effortLabel') + ' ' + effort,
      ].filter(Boolean).join(' · ');
    }

    function sameDraft(left, right) {
      return JSON.stringify(normalizeDraft(left)) === JSON.stringify(normalizeDraft(right));
    }

    function formatOutcome(outcome, t) {
      const map = {
        allow: 'outcomeAllow',
        deny: 'outcomeDeny',
        skipped: 'outcomeSkipped',
        timeout: 'outcomeTimeout',
        error: 'outcomeError',
        aborted: 'outcomeAborted',
        invalid: 'outcomeInvalid',
      };
      return map[outcome] ? t(map[outcome]) : String(outcome ?? '');
    }

    function PolicyChoices({ id, title, options, value, onChange, disabled }) {
      const name = React.useId();
      return h('div', { id, role: 'radiogroup', 'aria-label': title },
        h('div', { className: 'dsm-ar-section-title' }, title),
        h('div', { className: 'dsm-ar-choices' },
          ...options.map(([key, label, hint]) => h('label', { key, className: 'dsm-ar-choice' },
            h('input', {
              type: 'radio', name, value: key, disabled, checked: key === value,
              onChange: () => onChange(key),
            }),
            h('span', { className: 'dsm-ar-setting-copy' },
              h('span', { className: 'dsm-ar-setting-title' }, label),
              h('span', { className: 'dsm-ar-setting-hint' }, hint))))));
    }

    // 保留原生配置的毫秒精度。Node 定时器超过有符号 32 位上限会退化到 1 毫秒。
    function parseTimeoutSeconds(value) {
      if (!/^(?:\d+\.?\d{0,3}|\.\d{1,3})$/.test(value)) return null;
      const ms = Math.round(Number(value) * 1000);
      return ms <= 2_147_483_647 ? ms : null;
    }

    function parseRetries(value) {
      if (!/^\d+$/.test(value)) return null;
      const count = Number(value);
      return Number.isSafeInteger(count) && count <= MAX_RETRIES ? count : null;
    }

    function useSnapshot(store) {
      return useSyncExternalStore(
        (listener) => store.subscribe(listener),
        () => store.getSnapshot(),
      );
    }

    function AutoReviewCard({ t, api, view }) {
      const formSnapshot = useSnapshot(api.form);
      const modelSnapshot = useSnapshot(api.modelForm);
      const shared = useSnapshot(api.sharedForm);

      const [tab, setTab] = useState('general');
      const [draft, setDraft] = useState(null);
      const [dirty, setDirty] = useState(false);
      const [revision, setRevision] = useState();
      const [saving, setSaving] = useState(false);
      const [saveNotice, setSaveNotice] = useState(null);
      const [hostStatus, setHostStatus] = useState(null);
      const [testing, setTesting] = useState(false);
      const [lastTest, setLastTest] = useState(null);
      // 内置插件切换模型后，不把旧模型的测试结果显示在新配置下。
      const testKey = JSON.stringify([modelSnapshot.status, modelSnapshot.value,
        modelSnapshot.value?.model === 'auxiliary' ? shared.value : null]);
      const testResult = lastTest?.key === testKey ? lastTest.result : null;
      const loadHostStatus = useCallback(async () => {
        try {
          const data = await requestJson(STATUS_PATH, 'GET');
          setHostStatus(data);
        } catch {
          /* 宿主路由暂不可用时静默降级 */
        }
      }, []);

      useEffect(() => {
        if (!dirty && formSnapshot.value) {
          setDraft(normalizeDraft(formSnapshot.value));
          setRevision(formSnapshot.revision);
        }
      }, [formSnapshot.value, formSnapshot.revision, dirty]);

      useEffect(() => {
        void loadHostStatus();
        const onFocus = () => { void loadHostStatus(); };
        const onVisibility = () => {
          if (document.visibilityState === 'visible') onFocus();
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
          window.removeEventListener('focus', onFocus);
          document.removeEventListener('visibilitychange', onVisibility);
        };
      }, [loadHostStatus]);

      if (view === 'summary') return h('p', { className: 'dsm-ar-desc' }, t('summary'));
      if (!draft) {
        return h('p', { className: 'dsm-ar-line', role: 'status' },
          formSnapshot.status === 'error' ? t('statusLoadError') : t('statusLoading'));
      }

      const writable = formSnapshot.writable !== false;
      const disabled = saving || !writable;

      const edit = (patch) => {
        setDraft((prev) => ({ ...prev, ...patch }));
        setDirty(true);
        setSaveNotice(null);
      };

      const reload = () => {
        setDraft(normalizeDraft(formSnapshot.value));
        setRevision(formSnapshot.revision);
        setDirty(false);
        setSaveNotice(null);
      };

      const reset = () => {
        setDraft(defaultDraft(formSnapshot.base));
        setDirty(true);
        setSaveNotice({ tone: 'warn', text: t('resetPending') });
      };

      const save = async () => {
        setSaving(true);
        setSaveNotice(null);
        try {
          if (!await api.form.mutate(buildSaveOps(draft), revision)) {
            setSaveNotice({ tone: 'error', text: t('saveConflict') });
            return;
          }
          setDirty(false);
          setSaveNotice({ tone: 'ok', text: t('savedOk') });
          void loadHostStatus();
        } catch (error) {
          const reason = errorText(error);
          setSaveNotice({ tone: 'error', text: t('saveFailed', { reason }) });
        } finally {
          setSaving(false);
        }
      };

      const runTest = async () => {
        setTesting(true);
        setLastTest(null);
        try {
          const normalized = normalizeDraft(draft);
          const result = await requestJson(TEST_PATH, 'POST', {
            chineseReason: normalized.chineseReason,
            timeoutMs: normalized.reviewTimeoutMs,
          });
          setLastTest({ key: testKey, result });
        } catch (error) {
          setLastTest({ key: testKey, result: { ok: false, reason: errorText(error) } });
        } finally {
          setTesting(false);
        }
      };

      const timeoutInvalid = draft.reviewTimeoutMs === null;
      const retriesInvalid = draft.reviewRetries === null;
      const hasInvalid = timeoutInvalid || retriesInvalid;

      const autoAvailable = hostStatus?.autoAvailable;
      const fallbackPreset = hostStatus?.hostDefaultPreset;
      const lastReview = hostStatus?.lastReview;
      const isModified = hasInvalid || !sameDraft(draft, formSnapshot.value);
      const isDefault = !hasInvalid && sameDraft(draft, defaultDraft(formSnapshot.base));
      const footerStatus = timeoutInvalid ? { tone: 'error', text: t('timeoutInvalid') }
        : retriesInvalid ? { tone: 'error', text: t('retriesInvalid') }
          : saveNotice ?? (!writable ? { tone: 'error', text: t('statusReadOnly') }
            : isModified ? { tone: 'warn', text: t('statusDirty') }
              : { tone: 'idle', text: t('statusClean') });

      const generalPanel = h('div', {
        key: 'panel-general', className: 'dsm-ar-panel dsm-ar-general', role: 'tabpanel', hidden: tab !== 'general',
      },
      h('div', { className: 'dsm-ar-section' },
        h('label', { className: 'dsm-ar-default' },
          h('span', { className: 'dsm-ar-setting-copy' },
            h('span', { className: 'dsm-ar-section-title' }, t('defaultSwitchLabel')),
            h('span', { className: 'dsm-ar-setting-hint' },
              t('defaultSwitchHint'),
              fallbackPreset && autoAvailable !== false ? t('defaultFallbackNote', { fallback: fallbackPreset }) : null)),
          h('input', {
            id: 'dsm-ar-default-auto', type: 'checkbox', role: 'switch', className: 'dsm-ar-switch',
            'aria-label': t('defaultSwitchLabel'), checked: draft.defaultAutoReview, disabled,
            onChange: (event) => edit({ defaultAutoReview: event.target.checked }),
          })),
        autoAvailable === false
          ? h('p', { className: 'dsm-ar-notice dsm-ar-notice-warn', role: 'status' },
            fallbackPreset ? t('defaultAutoMissingHint', { fallback: fallbackPreset }) : t('chipAutoMissing'))
          : null),

      h('div', { className: 'dsm-ar-section' },
        h('div', { className: 'dsm-ar-model-status' },
          h('div', { className: 'dsm-ar-setting-copy' },
            h('span', { className: 'dsm-ar-section-title' }, t('modelLabel')),
            h('span', { className: 'dsm-ar-line' }, reviewerLabel(modelSnapshot, shared, t)),
            h('span', { className: 'dsm-ar-setting-hint' }, t('modelHint'),
              modelSnapshot.status === 'ready' && (modelSnapshot.value.model ?? 'primary') === 'primary'
                ? ' ' + t('mainTestHint') : null)),
          h('button', {
            type: 'button', className: 'dsm-ar-btn', title: t('testHint'),
            disabled: testing || timeoutInvalid || autoAvailable === false || modelSnapshot.status !== 'ready',
            onClick: runTest,
          }, testing ? t('testingBtn') : t('testBtn'))),
        testResult
          ? h('div', {
            className: `dsm-ar-notice ${testResult.ok ? 'dsm-ar-notice-ok' : 'dsm-ar-notice-error'}`,
            role: 'status',
          },
          h('div', null, testResult.ok
            ? t('testOk', {
              provider: testResult.provider, model: testResult.model, ms: testResult.elapsedMs,
              decision: JSON.stringify(testResult.decision),
            })
            : testResult.provider && testResult.model
              ? t('testFailed', {
                provider: testResult.provider, model: testResult.model,
                ms: testResult.elapsedMs ?? 0, reason: testResult.reason || '',
              })
              : t('testFailedNoRoute', { reason: testResult.reason || '' })),
          testResult.protocolError && testResult.rawText
            ? h('pre', { className: 'dsm-ar-raw' }, testResult.rawText)
            : null)
          : null),

      h('div', { className: 'dsm-ar-section dsm-ar-recent' },
        h('span', { className: 'dsm-ar-section-title' }, t('lastReviewTitle')),
        lastReview ? h('span', { className: 'dsm-ar-outcome', 'data-result': lastReview.outcome },
          formatOutcome(lastReview.outcome, t)) : null,
        h('span', { className: 'dsm-ar-line' }, lastReview
          ? t('lastReviewLine', {
            time: new Date(lastReview.at).toLocaleTimeString(),
            route: `${lastReview.provider} / ${lastReview.model}${lastReview.reasoningEffort ? ` (${lastReview.reasoningEffort})` : ''}`,
            ms: lastReview.elapsedMs ?? 0,
          })
          : t('lastReviewNone'))));

      const policySwitch = (field, id) => h('label', {
        className: `dsm-ar-setting-row is-toggle${disabled ? ' is-disabled' : ''}`,
      },
      h('span', { className: 'dsm-ar-setting-copy' },
        h('span', { className: 'dsm-ar-setting-title' }, t(field)),
        h('span', { className: 'dsm-ar-setting-hint' }, t(`${field}Hint`))),
      h('input', {
        id, type: 'checkbox', role: 'switch', className: 'dsm-ar-switch',
        checked: draft[field], disabled, onChange: (event) => edit({ [field]: event.target.checked }),
      }));

      const policyPanel = h('div', {
        key: 'panel-policy', className: 'dsm-ar-panel dsm-ar-policy', role: 'tabpanel', hidden: tab !== 'policy',
      },
      h('div', { className: 'dsm-ar-section' },
        h(PolicyChoices, {
          id: 'dsm-ar-scope', title: t('scopeSectionTitle'), value: draft.scope, disabled,
          options: [
            ['all', t('scopeAll'), t('scopeAllHint')],
            ['sensitive', t('scopeSensitive'), t('scopeSensitiveHint')],
          ],
          onChange: (scope) => edit({ scope }),
        }),
        draft.scope === 'sensitive' && h('div', { className: 'dsm-ar-filters' },
          policySwitch('reviewInternet', 'dsm-ar-internet'),
          policySwitch('reviewMcp', 'dsm-ar-mcp')),
        draft.scope === 'sensitive' && h('p', { className: 'dsm-ar-hint' }, t('scopeHint'))),
      h('div', { className: 'dsm-ar-section' },
        h('div', { className: 'dsm-ar-section-title' }, t('timeoutSectionTitle')),
        h('div', { className: 'dsm-ar-setting-row' },
          h('div', { className: 'dsm-ar-setting-copy' },
            h('label', { className: 'dsm-ar-setting-title', htmlFor: 'dsm-ar-timeout' }, t('timeoutLabel')),
            h('span', { className: 'dsm-ar-setting-hint', id: 'dsm-ar-timeout-hint' }, t('timeoutHint'))),
          h('div', { className: 'dsm-ar-setting-control' },
            draft.reviewTimeoutMs !== DEFAULTS.reviewTimeoutMs && h('button', {
              type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled,
              onClick: () => edit({ reviewTimeoutMs: DEFAULTS.reviewTimeoutMs, timeoutInput: undefined }),
            }, t('timeoutReset')),
            h('div', { className: 'dsm-ar-num-wrap', 'data-disabled': disabled },
              h('input', {
                id: 'dsm-ar-timeout', className: 'dsm-ar-num-input', type: 'number', inputMode: 'decimal',
                min: 0, step: 0.001, disabled, 'aria-invalid': timeoutInvalid,
                'aria-describedby': 'dsm-ar-timeout-unit dsm-ar-timeout-hint',
                value: draft.timeoutInput ?? String(draft.reviewTimeoutMs / 1000),
                onChange: (event) => {
                  const timeoutInput = event.target.value;
                  edit({ timeoutInput, reviewTimeoutMs: parseTimeoutSeconds(timeoutInput) });
                },
              }),
              h('span', { className: 'dsm-ar-num-unit', id: 'dsm-ar-timeout-unit' }, t('timeoutUnit'))))),
        h('div', { className: 'dsm-ar-setting-row' },
          h('div', { className: 'dsm-ar-setting-copy' },
            h('label', { className: 'dsm-ar-setting-title', htmlFor: 'dsm-ar-retries' }, t('retriesLabel')),
            h('span', { className: 'dsm-ar-setting-hint', id: 'dsm-ar-retries-hint' }, t('retriesHint'))),
          h('div', { className: 'dsm-ar-setting-control' },
            draft.reviewRetries !== DEFAULTS.reviewRetries && h('button', {
              type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled,
              onClick: () => edit({ reviewRetries: DEFAULTS.reviewRetries, retriesInput: undefined }),
            }, t('retriesReset')),
            h('div', { className: 'dsm-ar-num-wrap', 'data-disabled': disabled },
              h('input', {
                id: 'dsm-ar-retries', className: 'dsm-ar-num-input', type: 'number', inputMode: 'numeric',
                min: 0, max: MAX_RETRIES, step: 1, disabled, 'aria-invalid': retriesInvalid,
                'aria-describedby': 'dsm-ar-retries-unit dsm-ar-retries-hint',
                value: draft.retriesInput ?? String(draft.reviewRetries),
                onChange: (event) => {
                  const retriesInput = event.target.value;
                  edit({ retriesInput, reviewRetries: parseRetries(retriesInput) });
                },
              }),
              h('span', { className: 'dsm-ar-num-unit', id: 'dsm-ar-retries-unit' },
                t(draft.reviewRetries === 1 ? 'retriesUnitSingular' : 'retriesUnit')))))),
      h('div', { className: 'dsm-ar-section' },
        h(PolicyChoices, {
          id: 'dsm-ar-on-block', title: t('onBlockLabel'), value: draft.onBlock, disabled,
          options: [
            ['ask', t('onBlockAsk'), t('onBlockAskHint')],
            ['deny', t('onBlockDeny'), t('onBlockDenyHint')],
          ],
          onChange: (onBlock) => edit({ onBlock }),
        }),
        policySwitch('chineseReason', 'dsm-ar-zh-reason')));

      return h('section', { className: 'dsm-ar-card', ref: showPanelFromTop },
        h('div', { className: 'dsm-ar-nav' },
          h('div', { className: 'dsm-ar-tabs', role: 'tablist', 'aria-label': t('title') },
            ...TABS.map(([id, labelKey]) =>
              h('button', {
                key: id, type: 'button', role: 'tab', className: 'dsm-ar-tab',
                'aria-selected': tab === id, onClick: () => setTab(id),
              }, t(labelKey)))),
          autoAvailable !== undefined
            ? h('span', { className: 'dsm-ar-ready', 'data-tone': autoAvailable ? 'ok' : 'warn' },
              autoAvailable ? t('chipAutoReady') : t('chipAutoMissing'))
            : null),

        generalPanel,
        policyPanel,

        h('div', { className: 'dsm-ar-foot' },
          h('p', { className: 'dsm-ar-status', role: 'status', 'aria-live': 'polite', 'data-tone': footerStatus.tone }, footerStatus.text),
          h('div', { className: 'dsm-ar-actions' },
            h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: disabled || isDefault, onClick: reset }, t('resetDefaults')),
            isModified ? h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: saving, onClick: reload }, t('reload')) : null,
            h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small dsm-ar-btn-primary', disabled: disabled || hasInvalid || !isModified, onClick: save }, saving ? t('saving') : t('save')))));
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(namespace, { zh, en }), `${name}: locale`);
      const t = ctx.locale.bind(namespace);
      ensureStyle();
      ctx.effect(() => installReviewDetails(t), `${name}: review details`);

      const form = ctx.configForms.get(ENTRY_ID);

      const api = {
        form,
        modelForm: ctx.configForms.get(REVIEW_MODEL_ID),
        sharedForm: ctx.configForms.get('auxiliary-model'),
      };

      const registerCard = (slotName, key) => {
        try {
          ctx.slots.inject(slotName, () =>
            ctx.slots.register(
              {
                name: slotName,
                key,
                priority: 30,
                locale: namespace,
                inject: () => ({ t, api }),
              },
              AutoReviewCard,
            ));
        } catch (error) {
          console.error(`[${name}] 卡片注册失败（slot ${slotName}）：`, error);
        }
      };

      registerCard('plugins.bundle.config', PACKAGE_NAME);
      registerCard('plugins.row.config', `${PACKAGE_NAME}#${ENTRY_ID}`);
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.name = name;
    // 供单元测试验证设置卡片和配置读写范围。
    exports.AutoReviewCard = AutoReviewCard;
    exports.normalizeDraft = normalizeDraft;
    exports.defaultDraft = defaultDraft;
    exports.buildSaveOps = buildSaveOps;
    exports.reviewerLabel = reviewerLabel;
    exports.sameDraft = sameDraft;
    return module.exports;
  },
});
