/**
 * 浏览器半侧：DSH「插件」页里的「自动审查增强」图形化设置卡片。
 *
 * 采用与本仓库其他插件一致的无构建链手写 bundle 方案：
 *   - 挂载到 `plugins.bundle.config`（key = 包名）与 `plugins.row.config`（key = 包名#行 id）；
 *   - 配置通过 DSH 原生 `configForms.get('dsh-auto-review')` 读写并即时热更新，不另建配置文件；
 *   - 模型列表通过动态 `ctx.inject(['remote.models'])` 调用 `remote.models.catalog()` 获取，
 *     并在旧宿主自动降级兼容 `remote.session.modelCatalog()`；
 *   - 宿主状态、一键模型协议测试与 npm 版本检查走同源 `ctx.webServer` 路由，
 *     正式版插件更新交由 DSH 官方 `remote.pluginManager`（动态 inject）。
 */

window.__ModuleLoader__.load({
  id: '@zhiqiangme/dsh-auto-review',
  factory: (require) => {
    const module = { exports: {} };
    const exports = module.exports;

    const React = require('react');
    const h = React.createElement;
    const {
      useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
    } = React;
    // react-dom 在非浏览器测试桩或精简宿主中可能不存在，缺失时自动回退到行内绝对定位弹层。
    let ReactDOM;
    try {
      ReactDOM = require('react-dom');
    } catch {
      ReactDOM = undefined;
    }

    const name = 'dsh-auto-review-client';
    const inject = ['slots', 'locale', 'remote', 'configForms'];
    const namespace = 'settings.dsh-auto-review';

    const PACKAGE_NAME = '@zhiqiangme/dsh-auto-review';
    const ENTRY_ID = 'dsh-auto-review';
    const STATUS_PATH = '/plugins/dsh-auto-review/status';
    const TEST_PATH = '/plugins/dsh-auto-review/test';
    const VERSION_PATH = '/plugins/dsh-auto-review/version';

    const VERSION_LIST_TTL_MS = 10 * 60 * 1000;
    const APPLIED_STATES = new Set(['applied', 'restart-required', 'overridden']);
    const IN_USE = 'bundle-in-use';
    const UPDATE_STEPS = {
      checking: 'updateCheckingTarget',
      removing: 'updateRemoving',
      installing: 'updateInstalling',
      restoring: 'updateRestoring',
    };

    const TABS = [
      ['model', 'tabModel'],
      ['policy', 'tabPolicy'],
      ['plugin', 'tabPlugin'],
    ];

    const MAX_RETRIES = 10;

    const DEFAULTS = Object.freeze({
      defaultAutoReview: true,
      provider: '',
      model: '',
      reasoningEffort: '',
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
.dsm-ar-card,.dsm-ar-picker-menu{--dsm-ar-accent:var(--dsw-alias-state-business-primary,#5686fe);--dsm-ar-text:var(--dsw-alias-label-primary,#e6e6e6);--dsm-ar-muted:var(--dsw-alias-label-secondary,#c6c9d0);--dsm-ar-faint:var(--dsw-alias-label-tertiary,#999);--dsm-ar-line:var(--dsw-alias-border-l2,#36373b);--dsm-ar-line-soft:var(--dsw-alias-border-l1,#ffffff0f);--dsm-ar-line-strong:var(--dsw-alias-border-l3,#4b4d54);--dsm-ar-surface:var(--dsw-alias-bg-layer-2,#25262b);--dsm-ar-base:var(--dsw-alias-bg-base,#1b1c20);--dsm-ar-raised:var(--dsw-alias-button-elevated-fill,var(--dsw-alias-bg-layer-3,#34363e));--dsm-ar-fill:var(--dsw-alias-interactive-bg-hover,#ffffff12);--dsm-ar-hover:var(--dsw-alias-interactive-bg-hover,#ffffff14);--dsm-ar-hover-strong:var(--dsw-alias-interactive-bg-active,#ffffff1f);--dsm-ar-ok:var(--dsw-alias-state-success-primary,#3fb950);--dsm-ar-warn:var(--dsw-alias-state-warn-primary,#f59e0b);--dsm-ar-error:var(--dsw-alias-state-error-primary,#d92d20);--dsm-ar-ease:cubic-bezier(.2,.8,.2,1);--dsm-ar-spring:cubic-bezier(.34,1.56,.64,1);box-sizing:border-box;color:var(--dsm-ar-text);font-size:13px;line-height:1.55}
.dsm-ar-card{container:dsm-ar / inline-size;min-width:0;border:1px solid var(--dsm-ar-line);border-radius:12px;background:var(--dsm-ar-surface)}
.dsm-ar-card *,.dsm-ar-picker-menu *{box-sizing:border-box}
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
.dsm-ar-btn:focus-visible,.dsm-ar-switch:focus-visible,.dsm-ar-seg-btn:focus-visible,.dsm-ar-picker-trigger:focus-visible{outline:2px solid var(--dsm-ar-accent);outline-offset:2px}
.dsm-ar-mark{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsm-ar-warn)}
.dsm-ar-mark[data-tone=accent]{background:var(--dsm-ar-accent)}
.dsm-ar-panel{min-width:0;padding:16px 20px 20px}
.dsm-ar-section+.dsm-ar-section{margin-top:18px;border-top:1px solid var(--dsm-ar-line);padding-top:16px}
.dsm-ar-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.dsm-ar-section-title{color:var(--dsm-ar-text);font-size:14px;font-weight:600;line-height:1.5}
.dsm-ar-model-panel{padding-block:20px}
.dsm-ar-model-panel .dsm-ar-setting-hint{margin:4px 0 0;overflow-wrap:anywhere}
.dsm-ar-model-panel .dsm-ar-setting-row{flex-wrap:wrap;padding:16px 0 0;gap:10px}
.dsm-ar-model-panel .dsm-ar-setting-control{max-width:100%}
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
.dsm-ar-input{width:100%;max-width:520px;font:inherit;font-size:13px;border-radius:8px;border:1px solid var(--dsm-ar-line);background:var(--dsm-ar-base);color:var(--dsm-ar-text);padding:7px 11px;min-height:36px;transition:border-color .15s,box-shadow .15s}
.dsm-ar-input:hover:not(:disabled){border-color:var(--dsm-ar-line-strong)}
.dsm-ar-input:focus{outline:none;border-color:var(--dsm-ar-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsm-ar-accent) 22%,transparent)}
.dsm-ar-input:disabled{opacity:.55;cursor:not-allowed}
.dsm-ar-num-wrap{display:inline-flex;align-items:center;gap:4px;min-height:34px;padding:0 10px;border-radius:8px;border:1px solid var(--dsm-ar-line);background:var(--dsm-ar-base);transition:border-color .15s,box-shadow .15s}
.dsm-ar-num-wrap:hover:not([data-disabled=true]){border-color:var(--dsm-ar-line-strong)}
.dsm-ar-num-wrap:focus-within{border-color:var(--dsm-ar-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsm-ar-accent) 22%,transparent)}
.dsm-ar-num-wrap[data-disabled=true]{opacity:.55;cursor:not-allowed}
.dsm-ar-num-input{width:96px;border:0;background:transparent;color:var(--dsm-ar-text);font:inherit;font-size:13px;text-align:right;font-variant-numeric:tabular-nums;padding:5px 0;outline:none;appearance:textfield;-moz-appearance:textfield}
.dsm-ar-num-input::-webkit-inner-spin-button,.dsm-ar-num-input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.dsm-ar-num-input:disabled{cursor:not-allowed}
.dsm-ar-num-unit{color:var(--dsm-ar-faint);font-size:12px;user-select:none}
.dsm-ar-select-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:stretch;gap:8px;margin-top:12px}
.dsm-ar-select-row .dsm-ar-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 13px}
.dsm-ar-select-row .dsm-ar-btn-test{color:var(--dsm-ar-accent);background:color-mix(in srgb,var(--dsm-ar-accent) 10%,transparent);border-color:transparent}
.dsm-ar-select-row .dsm-ar-btn-test:hover:not(:disabled){color:var(--dsm-ar-accent);background:color-mix(in srgb,var(--dsm-ar-accent) 17%,transparent)}
/* 自定义模型下拉选择器：复刻 DSH 原生 ModelSelect 弹层材质与交互，彻底替代系统原生 <select>。 */
.dsm-ar-picker{position:relative;min-width:0}
.dsm-ar-picker-trigger{appearance:none;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:36px;padding:6px 10px 6px 12px;border:1px solid var(--dsm-ar-line);border-radius:8px;background:var(--dsm-ar-base);color:var(--dsm-ar-text);font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer;transition:border-color .15s ease,background-color .15s ease,box-shadow .15s ease}
.dsm-ar-picker-trigger:hover:not(:disabled){border-color:var(--dsm-ar-line-strong);background:color-mix(in srgb,var(--dsm-ar-hover) 55%,var(--dsm-ar-base))}
.dsm-ar-picker-trigger[aria-expanded=true]{border-color:var(--dsm-ar-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsm-ar-accent) 20%,transparent)}
.dsm-ar-picker-trigger:disabled{opacity:.55;cursor:not-allowed}
.dsm-ar-picker-value{display:flex;align-items:center;gap:7px;flex:1;min-width:0;overflow:hidden}
.dsm-ar-picker-primary{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:var(--dsm-ar-text)}
.dsm-ar-picker-tag{flex:none;display:inline-flex;align-items:center;padding:0 6px;border-radius:5px;background:var(--dsm-ar-hover);color:var(--dsm-ar-muted);font-size:11px;font-weight:500;line-height:18px;white-space:nowrap}
.dsm-ar-picker-tag.is-warn{color:var(--dsm-ar-warn);background:color-mix(in srgb,var(--dsm-ar-warn) 14%,transparent)}
.dsm-ar-picker-value .dsm-ar-picker-tag{max-width:45%;overflow:hidden;text-overflow:ellipsis;display:block}
.dsm-ar-picker-sub{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsm-ar-faint);font-size:12px}
.dsm-ar-picker-chevron{flex:none;display:inline-flex;align-items:center;justify-content:center;color:var(--dsm-ar-faint);transition:transform .18s var(--dsm-ar-ease),color .15s ease}
.dsm-ar-picker-trigger:hover:not(:disabled) .dsm-ar-picker-chevron,.dsm-ar-picker-trigger[aria-expanded=true] .dsm-ar-picker-chevron{color:var(--dsm-ar-muted)}
.dsm-ar-picker-trigger[aria-expanded=true] .dsm-ar-picker-chevron{transform:rotate(180deg)}
.dsm-ar-picker-menu{position:fixed;z-index:1200;display:flex;flex-direction:column;padding:5px;border:1px solid var(--dsm-ar-line);border-radius:var(--dsw-radius-lg,12px);background:var(--dsm-ar-surface);box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgb(0 0 0 / .44),0 2px 8px rgb(0 0 0 / .24));outline:none;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2,#ffffff26);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2,#ffffff40);animation:dsm-ar-pop-down .15s var(--dsm-ar-ease) backwards}
.dsm-ar-picker-menu[data-placement=top]{animation-name:dsm-ar-pop-up}
.dsm-ar-picker-menu.is-inline{position:absolute;left:0;right:0;top:calc(100% + 6px);min-width:260px}
.dsm-ar-picker-menu.is-inline[data-placement=top]{top:auto;bottom:calc(100% + 6px)}
.dsm-ar-picker-search{display:flex;align-items:center;gap:6px;flex:none;height:32px;margin:1px 1px 4px;padding:0 6px 0 9px;border-radius:8px;border:1px solid var(--dsm-ar-line-soft);background:var(--dsm-ar-base);transition:border-color .15s ease}
.dsm-ar-picker-search:focus-within{border-color:var(--dsm-ar-accent)}
.dsm-ar-picker-search-icon{flex:none;display:inline-flex;color:var(--dsm-ar-faint)}
.dsm-ar-picker-search input{flex:1;min-width:0;border:0;background:transparent;color:var(--dsm-ar-text);font:inherit;font-size:12.5px;line-height:20px;padding:0;outline:none}
.dsm-ar-picker-search input::placeholder{color:var(--dsm-ar-faint)}
.dsm-ar-picker-clear{appearance:none;flex:none;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:999px;background:transparent;color:var(--dsm-ar-faint);cursor:pointer;transition:background-color .12s ease,color .12s ease}
.dsm-ar-picker-clear:hover{background:var(--dsm-ar-hover);color:var(--dsm-ar-text)}
.dsm-ar-picker-list{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:1px;scrollbar-width:thin;scrollbar-color:var(--dsh-scrollbar-thumb) transparent}
.dsm-ar-picker-list::-webkit-scrollbar{width:6px}
.dsm-ar-picker-list::-webkit-scrollbar-track{background:transparent}
.dsm-ar-picker-list::-webkit-scrollbar-thumb{border-radius:999px;background:var(--dsh-scrollbar-thumb)}
.dsm-ar-picker-list::-webkit-scrollbar-thumb:hover{background:var(--dsh-scrollbar-thumb-hover)}
.dsm-ar-picker-sep{height:1px;margin:4px 6px;background:var(--dsm-ar-line-soft)}
.dsm-ar-picker-group-head{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px 4px;background:var(--dsm-ar-surface);color:var(--dsm-ar-faint);font-size:11px;font-weight:600;letter-spacing:.02em;line-height:16px}
.dsm-ar-picker-group-count{font-weight:400;font-variant-numeric:tabular-nums;opacity:.8}
.dsm-ar-picker-option{appearance:none;display:flex;align-items:center;gap:8px;width:100%;min-height:34px;padding:6px 9px;border:0;border-radius:8px;background:transparent;color:var(--dsm-ar-text);font:inherit;font-size:13px;line-height:18px;text-align:left;cursor:pointer;scroll-margin-top:30px;transition:background-color .1s ease}
.dsm-ar-picker-option.is-active,.dsm-ar-picker-option:focus-visible{background:var(--dsm-ar-hover);outline:none}
.dsm-ar-picker-option-copy{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
.dsm-ar-picker-option-title{display:flex;align-items:center;gap:6px;min-width:0}
.dsm-ar-picker-option-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;color:var(--dsm-ar-text)}
.dsm-ar-picker-option[aria-selected=true] .dsm-ar-picker-option-name{font-weight:500}
.dsm-ar-picker-option-meta{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsm-ar-faint);font-size:11.5px;line-height:15px}
.dsm-ar-picker-option-meta.is-mono{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);font-size:11px}
.dsm-ar-picker-check{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsm-ar-accent)}
.dsm-ar-picker-empty{padding:18px 10px;text-align:center;color:var(--dsm-ar-faint);font-size:12px}
/* 分段 pill 选择器：与本仓库 Magpie 插件保持一致的胶囊轨道 + 锚点滑动高亮。 */
.dsm-ar-segmented{display:inline-flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:9px;background:var(--dsm-ar-fill);border:1px solid var(--dsm-ar-line-soft)}
.dsm-ar-seg-btn{appearance:none;position:relative;border:0;border-radius:6px;padding:4px 11px;background:transparent;color:var(--dsm-ar-muted);font:inherit;font-size:12.5px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;transition:color .15s ease,background-color .15s ease}
.dsm-ar-seg-btn:hover:not(:disabled){color:var(--dsm-ar-text)}
.dsm-ar-seg-btn:disabled{opacity:.5;cursor:not-allowed}
.dsm-ar-seg-btn.is-active{background:var(--dsm-ar-raised);color:var(--dsm-ar-text);box-shadow:0 1px 2px rgb(0 0 0 / .22)}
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
.dsm-ar-code{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace);color:var(--dsm-ar-muted)}
.dsm-ar-badge{flex:none;border-radius:6px;padding:1px 7px;font-size:12px;border:1px solid var(--dsm-ar-line);color:var(--dsm-ar-faint)}
.dsm-ar-badge-ok{color:var(--dsm-ar-ok);border-color:currentColor}
.dsm-ar-badge-warn{color:var(--dsm-ar-warn);border-color:currentColor}
.dsm-ar-badge-error{color:var(--dsm-ar-error);border-color:currentColor}
.dsm-ar-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px}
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
.dsm-ar-install-spec{width:100%;margin-top:8px;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Consolas,monospace)}
/* 宿主侧栏宽度可调，布局应随插件卡片的实际宽度切换。 */
@container dsm-ar (max-width:640px){
  .dsm-ar-panel,.dsm-ar-foot{padding-inline:14px}
  .dsm-ar-nav{padding:0 14px 0 4px}
  .dsm-ar-tabs{gap:0}
  .dsm-ar-setting-row{flex-wrap:wrap}
  .dsm-ar-setting-control{max-width:100%}
  .dsm-ar-select-row{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dsm-ar-select-row .dsm-ar-picker{grid-column:1/-1}
  .dsm-ar-select-row .dsm-ar-btn{padding:0 6px}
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
@keyframes dsm-ar-pop-down{from{opacity:0;transform:translateY(-4px) scale(.985)}}
@keyframes dsm-ar-pop-up{from{opacity:0;transform:translateY(4px) scale(.985)}}
.dsm-ar-panel>*{animation:dsm-ar-rise .28s var(--dsm-ar-ease) backwards}
@supports (anchor-name:--a) and (anchor-scope:--a){
.dsm-ar-tabs{position:relative;anchor-scope:--dsm-ar-tab}
.dsm-ar-tabs::before{content:"";position:absolute;position-anchor:--dsm-ar-tab;left:calc(anchor(left) + 10px);right:calc(anchor(right) + 10px);bottom:anchor(bottom);height:2px;border-radius:2px;background:var(--dsm-ar-text);transition:left .28s var(--dsm-ar-ease),right .28s var(--dsm-ar-ease)}
.dsm-ar-tab[aria-selected=true]{anchor-name:--dsm-ar-tab}
.dsm-ar-tab[aria-selected=true]::after{content:none}
.dsm-ar-segmented{position:relative;anchor-scope:--dsm-ar-seg}
.dsm-ar-segmented::before{content:"";position:absolute;position-anchor:--dsm-ar-seg;inset:anchor(top) anchor(right) anchor(bottom) anchor(left);border-radius:6px;background:var(--dsm-ar-raised);box-shadow:0 1px 2px rgb(0 0 0 / .22);pointer-events:none;transition:inset .25s var(--dsm-ar-ease)}
.dsm-ar-seg-btn.is-active{anchor-name:--dsm-ar-seg;background:transparent;box-shadow:none}
}
@media (prefers-reduced-motion:reduce){.dsm-ar-card,.dsm-ar-card *,.dsm-ar-card *::before,.dsm-ar-card *::after,.dsm-ar-picker-menu,.dsm-ar-picker-menu *{animation:none!important;transition:none!important}}
`;

    // 所有字典值必须是字符串（DSH 的 t(key, params) 仅支持 `{name}` 占位符插值）。
    const zh = {
      showReviewDetails: '查看指令和参数',
      hideReviewDetails: '收起指令和参数',
      title: '自动审查增强',
      summary: '图形化配置自动审查模型，并将新会话默认模式设为自动审查。',
      tabModel: '模型与默认模式',
      tabPolicy: '审查策略与拦截',
      tabPlugin: '插件更新',
      chipAutoReady: '内置审查已就绪',
      chipAutoMissing: '内置审查未启用',
      defaultSwitchLabel: '新会话默认开启自动审查',
      defaultSwitchHint: '仅影响新建的空白主会话。',
      defaultAutoMissingHint: '内置自动审查未启用，新会话将使用 {fallback}。',
      defaultFallbackNote: '关闭后使用 DSH 默认权限（{fallback}）。',
      modelLabel: '审查模型',
      followMain: '跟随当前会话主模型（默认）',
      followMainShort: '跟随当前会话主模型',
      followMainCaption: '当前主模型：{model}',
      followMainWithDefault: '跟随当前会话主模型（默认；当前主模型：{model}）',
      badgeDefault: '默认',
      badgeUnlisted: '不在当前列表',
      modelSearchPlaceholder: '搜索模型名称、ID 或提供商…',
      modelSearchClear: '清除搜索',
      modelSearchEmpty: '未找到匹配的模型',
      providerAccount: 'DeepSeek 账号',
      unlistedModel: '{provider} / {model}（不在当前模型列表）',
      modelHint: '仅用于审查工具调用，不影响主对话和子代理。',
      effortLabel: '思考强度',
      effortDefault: '跟随目标模型默认',
      effortDefaultShort: '模型默认',
      effortHint: '调低强度可缩短审查时间。',
      refreshModels: '刷新列表',
      refreshingModels: '刷新中…',
      modelsError: '无法读取可用模型列表：{reason}',
      modelsPartial: '部分提供商暂不可用，模型列表可能不完整。',
      modelsEmpty: '当前没有可用的已配置模型，请先在「设置 → 模型」中配置提供商。',
      testBtn: '测试模型',
      testingBtn: '测试中…',
      testHint: '用当前选择发送一次测试请求，无需先保存。',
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
      updateTitle: '插件更新',
      updateChecking: '正在检查更新…',
      updateCheck: '检查更新',
      updateCheckFailed: '检查更新失败：{reason}',
      updateCurrent: '当前运行版本：',
      updateLatestVersion: 'npm 最新版本：',
      updateUpToDate: '已是最新',
      updateAvailable: '有新版本',
      updatePendingRestart: '等待重启',
      updateNow: '更新到 v{version}',
      updateUnsupported: '当前 DSH 版本缺少官方插件更新接口。请升级 DSH，或在「插件」页按下面的指定版本重新安装。',
      updateLinked: '本插件从本地目录安装，请更新源码后重新运行 install-plugins.cmd。',
      updateManaged: '此安装由 DSH 统一管理，请通过宿主更新。',
      updateRunning: '正在更新…',
      updateCheckingTarget: '正在核对目标版本…',
      updateManagerFailed: '官方插件管理器检查失败：{reason}',
      updateSucceeded: '已更新到 v{version}。',
      updateRestartHint: '重启 DSH 后生效。',
      updateRestoreFailed: '恢复旧版本失败：{reason}。请在「插件」页检查并重新安装。',
      updateFailed: '更新失败：{reason}',
      updateInUse: 'DSH 无法在本插件运行时卸下它（bundle-in-use），没有安装新版本，当前版本照常运行。请按下面的指定版本手动重新安装。',
      updateReselectFailed: 'DSH 拒绝卸载时已把本插件移出启用列表，自动补回失败：{reason}。重启 DSH 前请在「插件」页重新启用本插件。',
      updateNoCompatible: '官方插件管理器暂未提供可更新的兼容正式版。',
      updateNotUpdatable: '官方插件管理器不支持更新此安装，请在「插件」页查看安装来源。',
      updatePinnedInstall: '按指定版本安装',
      updatePinnedHint: '先复制下面的包名和版本。在「插件」页本插件详情里先关闭「自动审查增强」组件，再卸载本插件，然后在「添加插件」中粘贴安装，装好后重新打开该组件并重启 DSH。配置会原样保留。',
      updateCopySpec: '复制包名和版本',
      updateSpecCopied: '已复制 {spec}。',
      updateSpecCopyFailed: '复制失败，请选中后手动复制。',
      updateCancelled: '更新已取消。',
      updateRolledBack: '更新已回滚，插件保持在 v{version}。',
      updateUnknown: '未能确认更新结果，请检查「插件」页的实际安装版本后重试。',
      updateRemoving: '正在卸载旧版本…',
      updateInstalling: '正在安装新版本…',
      updateRestoring: '正在恢复旧版本…',
    };

    const en = {
      showReviewDetails: 'Show command and arguments',
      hideReviewDetails: 'Hide command and arguments',
      title: 'Auto Review Enhanced',
      summary: 'Pick a dedicated Auto review model and set Auto review as the default mode for new sessions.',
      tabModel: 'Model & defaults',
      tabPolicy: 'Policy & blocking',
      tabPlugin: 'Plugin update',
      chipAutoReady: 'Auto review ready',
      chipAutoMissing: 'Auto review disabled',
      defaultSwitchLabel: 'Use Auto review for new sessions',
      defaultSwitchHint: 'Applies only to new, blank main sessions.',
      defaultAutoMissingHint: 'Built-in Auto review is disabled. New sessions will use {fallback}.',
      defaultFallbackNote: ' When off, DSH uses its default permissions ({fallback}).',
      modelLabel: 'Reviewer model',
      followMain: 'Follow current session main model (default)',
      followMainShort: 'Follow session main model',
      followMainCaption: 'Current main: {model}',
      followMainWithDefault: 'Follow session main model (default; current: {model})',
      badgeDefault: 'Default',
      badgeUnlisted: 'Not in catalog',
      modelSearchPlaceholder: 'Search models, IDs, or providers…',
      modelSearchClear: 'Clear search',
      modelSearchEmpty: 'No matching models',
      providerAccount: 'DeepSeek account',
      unlistedModel: '{provider} / {model} (not in current catalog)',
      modelHint: 'Follows the main model by default. Your selection only affects reviews.',
      effortLabel: 'Reasoning effort',
      effortDefault: 'Model default',
      effortDefaultShort: 'Default',
      effortHint: 'Lower effort can speed up reviews.',
      refreshModels: 'Refresh list',
      refreshingModels: 'Refreshing…',
      modelsError: 'Could not load available models: {reason}',
      modelsPartial: 'Some providers are unavailable; the list may be incomplete.',
      modelsEmpty: 'No configured models are available. Configure a provider in Settings → Models first.',
      testBtn: 'Test model',
      testingBtn: 'Testing…',
      testHint: 'Test the selected model without saving.',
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
      updateTitle: 'Plugin update',
      updateChecking: 'Checking for updates…',
      updateCheck: 'Check for updates',
      updateCheckFailed: 'Update check failed: {reason}',
      updateCurrent: 'Running version: ',
      updateLatestVersion: 'Latest on npm: ',
      updateUpToDate: 'up to date',
      updateAvailable: 'update available',
      updatePendingRestart: 'waiting for restart',
      updateNow: 'Update to v{version}',
      updateUnsupported: 'This DSH version lacks the official plugin update API. Upgrade DSH or reinstall the exact version below.',
      updateLinked: 'Installed from a local directory. Update source and re-run install-plugins.cmd.',
      updateManaged: 'Managed by DSH. Update through the host.',
      updateRunning: 'Updating…',
      updateCheckingTarget: 'Checking target version…',
      updateManagerFailed: 'Plugin manager check failed: {reason}',
      updateSucceeded: 'Updated to v{version}.',
      updateRestartHint: 'Restart DSH to apply it.',
      updateRestoreFailed: 'Restoring previous version failed: {reason}.',
      updateFailed: 'Update failed: {reason}',
      updateInUse: 'DSH cannot remove this plugin while it runs (bundle-in-use). Reinstall the exact version below manually.',
      updateReselectFailed: 'Auto re-enabling after refusal failed: {reason}. Re-enable before restarting DSH.',
      updateNoCompatible: 'No compatible stable update offered by the plugin manager yet.',
      updateNotUpdatable: 'This installation cannot be updated by the plugin manager.',
      updatePinnedInstall: 'Install specific version',
      updatePinnedHint: 'Copy the spec below, disable the plugin component and uninstall it on the Plugins page, add this exact spec, then re-enable and restart DSH.',
      updateCopySpec: 'Copy package and version',
      updateSpecCopied: 'Copied {spec}.',
      updateSpecCopyFailed: 'Copy failed; please copy manually.',
      updateCancelled: 'Update cancelled.',
      updateRolledBack: 'Update rolled back; staying at v{version}.',
      updateUnknown: 'Update outcome could not be confirmed. Check the Plugins page.',
      updateRemoving: 'Removing previous version…',
      updateInstalling: 'Installing new version…',
      updateRestoring: 'Restoring previous version…',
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

    function unwrap(response) {
      if (response && typeof response === 'object' && 'ok' in response) {
        if (response.ok) return response.value;
        const error = response.error;
        throw new Error(error?.message ?? error?.code ?? 'remote call failed');
      }
      return response;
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
      const provider = String(source.provider ?? '').trim();
      const model = String(source.model ?? '').trim();
      const hasRoute = provider !== '' && model !== '';
      const rawScope = String(source.scope ?? DEFAULTS.scope).trim().toLowerCase();
      const rawOnBlock = String(source.onBlock ?? DEFAULTS.onBlock).trim().toLowerCase();
      const rawTimeout = Number(source.reviewTimeoutMs ?? DEFAULTS.reviewTimeoutMs);
      return {
        defaultAutoReview: source.defaultAutoReview !== false,
        provider: hasRoute ? provider : '',
        model: hasRoute ? model : '',
        reasoningEffort: hasRoute ? String(source.reasoningEffort ?? '').trim() : '',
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

    function routeKeyOf(provider, model) {
      const p = String(provider ?? '').trim();
      const m = String(model ?? '').trim();
      return p && m ? JSON.stringify([p, m]) : '';
    }

    function parseRouteKey(value) {
      if (!value) return { provider: '', model: '' };
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed) && parsed.length === 2 && typeof parsed[0] === 'string' && typeof parsed[1] === 'string') {
          return { provider: parsed[0], model: parsed[1] };
        }
      } catch {
        /* 非法值回退为空 */
      }
      return { provider: '', model: '' };
    }

    function buildSaveOps(draft) {
      const normalized = normalizeDraft(draft);
      return Object.keys(DEFAULTS).map((field) => ({
        op: 'set',
        path: [field],
        value: normalized[field],
      }));
    }

    function sameDraft(left, right) {
      return JSON.stringify(normalizeDraft(left)) === JSON.stringify(normalizeDraft(right));
    }

    function normalizeModelGroups(groups, accountProviderName) {
      if (!Array.isArray(groups)) return [];
      const result = [];
      for (const group of groups) {
        const id = String(group?.id ?? '').trim();
        if (!id) continue;
        const name = id === 'deepseek-account'
          ? (accountProviderName || group.name || id)
          : String(group?.name || id);
        const models = Array.isArray(group?.models)
          ? group.models
            .filter((item) => item && typeof item.id === 'string' && item.id.trim() !== '')
            .map((item) => ({ ...item, id: item.id.trim(), name: String(item.name || item.id).trim() }))
          : [];
        result.push({ id, name, models });
      }
      return result;
    }

    function isSubsequence(needle, haystack) {
      if (!needle) return true;
      let cursor = 0;
      for (let i = 0; i < haystack.length && cursor < needle.length; i += 1) {
        if (haystack[i] === needle[cursor]) cursor += 1;
      }
      return cursor === needle.length;
    }

    function matchesSearchTokens(query, fields) {
      const normalized = String(query ?? '').trim().toLowerCase();
      if (!normalized) return true;
      const lowered = fields.filter(Boolean).map((item) => String(item).toLowerCase());
      const joined = lowered.join(' ');
      const tokens = normalized.split(/\s+/).filter(Boolean);
      if (tokens.every((token) => joined.includes(token))) return true;
      return tokens.length === 1 && lowered.some((field) => isSubsequence(tokens[0], field));
    }

    function filterModelGroups(groups, query) {
      const normalized = String(query ?? '').trim();
      const filtered = [];
      for (const group of groups ?? []) {
        const models = (group.models ?? []).filter((item) =>
          !normalized || matchesSearchTokens(normalized, [group.name, group.id, item.name, item.id]));
        if (models.length > 0) filtered.push({ ...group, models });
      }
      return filtered;
    }

    function buildPickerItems({ groups, query, followKeywords, unlisted }) {
      const items = [];
      const normalizedQuery = String(query ?? '').trim();
      const showFollow = !normalizedQuery || matchesSearchTokens(normalizedQuery, followKeywords ?? []);
      if (showFollow) {
        items.push({ kind: 'follow', key: '__follow__', value: '' });
      }
      const filteredGroups = filterModelGroups(groups, normalizedQuery);
      for (const group of filteredGroups) {
        for (const model of group.models) {
          const value = routeKeyOf(group.id, model.id);
          items.push({
            kind: 'model',
            key: value,
            value,
            groupId: group.id,
            groupName: group.name,
            model,
          });
        }
      }
      const showUnlisted = Boolean(unlisted)
        && (!normalizedQuery || matchesSearchTokens(normalizedQuery, [unlisted.provider, unlisted.model]));
      if (showUnlisted) {
        items.push({
          kind: 'unlisted',
          key: '__unlisted__',
          value: routeKeyOf(unlisted.provider, unlisted.model),
          provider: unlisted.provider,
          modelId: unlisted.model,
        });
      }
      return { showFollow, filteredGroups, showUnlisted, items };
    }

    // ---------- 模型目录（优先 remote.models.catalog，兼容旧宿主 remote.session.modelCatalog） ----------

    function createModelCatalog() {
      let modelsService;
      let sessionService;
      let snapshot = { status: 'idle', groups: [], failures: [], defaultModel: null, error: null };
      const listeners = new Set();
      let generation = 0;
      let disposed = false;

      const publish = (patch) => {
        snapshot = { ...snapshot, ...patch };
        for (const listener of listeners) listener();
      };

      const load = async () => {
        if (disposed) return snapshot;
        const fetcher = typeof modelsService?.catalog === 'function'
          ? () => modelsService.catalog()
          : typeof sessionService?.modelCatalog === 'function'
            ? () => sessionService.modelCatalog()
            : undefined;
        if (!fetcher) {
          publish({ status: 'loading', error: null });
          return snapshot;
        }
        const request = ++generation;
        publish({ status: 'loading', error: null });
        try {
          const catalog = unwrap(await fetcher());
          if (disposed || request !== generation) return snapshot;
          const groups = Array.isArray(catalog?.groups) ? catalog.groups : [];
          const failures = Array.isArray(catalog?.failures) ? catalog.failures : [];
          publish({
            status: 'ready',
            groups,
            failures,
            defaultModel: catalog?.default ?? null,
            error: null,
          });
        } catch (error) {
          if (disposed || request !== generation) return snapshot;
          publish({ status: 'error', error: errorText(error) });
        }
        return snapshot;
      };

      return {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        load,
        connectModels: (service) => {
          modelsService = service;
          if (service && !disposed) void load();
        },
        connectSession: (service) => {
          sessionService = service;
          if (!modelsService && service && !disposed) void load();
        },
        dispose: () => {
          disposed = true;
          listeners.clear();
        },
      };
    }

    function connectModelCatalog(ctx, catalog) {
      ctx.inject(['remote.models'], (scoped) => {
        const service = scoped.remote.models;
        catalog.connectModels(service);
        scoped.effect(() => () => catalog.connectModels(undefined));
      });
      ctx.inject(['remote.session'], (scoped) => {
        const service = scoped.remote.session;
        catalog.connectSession(service);
        scoped.effect(() => () => catalog.connectSession(undefined));
      });
    }

    // ---------- 插件更新器（与仓库内其他维护中插件保持完全一致的官方更新契约） ----------

    const managementReason = (result) =>
      result?.error?.diagnostic ?? result?.error?.code ?? result?.packageResult?.kind ?? result?.application ?? 'invalid response';

    function officialOutcome(value, target) {
      const result = value?.result;
      const application = result?.application;
      if (value?.restore) {
        const restored = value.restore;
        const restoredOk = APPLIED_STATES.has(restored.application) && restored.version === value.from;
        return {
          state: restoredOk ? 'rolled-back' : 'failed',
          installedVersion: restored.version,
          failure: { message: managementReason(result) },
          restoreFailure: restoredOk ? undefined : managementReason(restored),
          outcome: { restartRequired: restored.application === 'restart-required' },
        };
      }
      if (application === 'cancelled') return { state: 'cancelled' };
      if (value?.step === 'remove' && result?.error?.code === IN_USE) {
        return { state: 'failed', inUse: true, failure: { message: managementReason(result) } };
      }
      if (value?.step === 'install' && APPLIED_STATES.has(application) && result.version === target) {
        return { state: 'succeeded', installedVersion: result.version, outcome: { restartRequired: application === 'restart-required' } };
      }
      return { state: 'failed', failure: { message: managementReason(result) }, unknown: application !== 'failed' };
    }

    function updateRequestId() {
      if (typeof window.crypto?.randomUUID === 'function') return window.crypto.randomUUID();
      const bytes = window.crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    }

    function pluginManagerOf(remote) {
      try {
        return remote?.pluginManager;
      } catch {
        return undefined;
      }
    }

    function connectPluginManager(ctx, updater) {
      ctx.inject(['remote.pluginManager'], (scoped) => {
        updater.connect(scoped.remote);
        scoped.effect(() => () => updater.connect(undefined));
      });
    }

    function versionBelow(installed, target) {
      const parse = (value) => /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(value ?? ''))?.slice(1, 4).map(Number);
      const left = parse(installed);
      const right = parse(target);
      if (!left || !right) return String(installed ?? '') !== String(target ?? '');
      for (let index = 0; index < 3; index += 1) {
        if (left[index] !== right[index]) return left[index] < right[index];
      }
      return /-/.test(String(installed).split('+')[0]) && !/-/.test(String(target).split('+')[0]);
    }

    function pinnedInstallSpec(version) {
      if (typeof version !== 'string') return undefined;
      const match = /^v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/.exec(version.trim());
      return match ? `${PACKAGE_NAME}@${match[1]}` : undefined;
    }

    function createPluginUpdater(initialRemote) {
      let remote = initialRemote;
      let snapshot = { version: { phase: 'loading' }, manager: { phase: 'loading' }, busy: false };
      const listeners = new Set();
      let checking;
      let updating;
      let versionList;
      let disposed = false;

      const patch = (value) => {
        snapshot = { ...snapshot, ...value };
        for (const listener of listeners) listener();
      };

      const loadVersion = async (force) => {
        try {
          const payload = await requestJson(force ? `${VERSION_PATH}?force=1` : VERSION_PATH, 'GET');
          patch({ version: { ...payload, phase: payload.ok ? 'ready' : 'error' } });
        } catch (error) {
          patch({ version: { ...snapshot.version, phase: 'error', reason: errorText(error) } });
        }
      };

      const readManager = async () => {
        const manager = pluginManagerOf(remote);
        const official = typeof manager?.listVersions === 'function' && typeof manager?.updateBundle === 'function';
        let bundle;
        try {
          if (typeof manager?.listBundles === 'function') {
            const bundles = unwrap(await manager.listBundles());
            if (!Array.isArray(bundles)) throw new Error('Invalid bundle list');
            bundle = bundles.find((item) => item.name === PACKAGE_NAME);
          }
        } catch (error) {
          if (official) throw error;
        }
        const state = {
          local: /^(?:file:|link:)/.test(bundle?.source ?? ''),
          managed: bundle?.official === true || bundle?.availability === 'installation',
          installedVersion: bundle?.version,
        };
        if (!official) return { ...state, phase: 'unsupported' };
        if (!bundle || bundle.updatable !== true) return { ...state, phase: 'blocked' };
        return { ...state, phase: 'ready' };
      };

      const listCandidate = async (state, force) => {
        const fresh = versionList?.installed === state.installedVersion && Date.now() - versionList.at < VERSION_LIST_TTL_MS;
        if (fresh && !force) return versionList.value;
        if (!force && snapshot.version.phase === 'ready' && !snapshot.version.updateAvailable) {
          return { candidate: undefined };
        }
        const list = unwrap(await pluginManagerOf(remote).listVersions(PACKAGE_NAME, {}));
        if (list?.status === 'refused') {
          if (list.problem === 'not-updatable') return { phase: 'blocked', reason: list.reason };
          throw new Error(list.reason ?? list.problem);
        }
        if (list?.status !== 'listed' || !Array.isArray(list.versions)) throw new Error('Invalid version list');
        const candidate = list.versions.find(
          (item) => item.bundle === true && item.prerelease === false && !item.deprecated && !item.incompatible && pinnedInstallSpec(item.version),
        );
        const value = { installedVersion: list.installed, candidate: candidate?.version, registry: list.registry };
        versionList = { installed: state.installedVersion, at: Date.now(), value };
        return value;
      };

      const run = (force, quiet) => {
        if (disposed) return Promise.resolve();
        if (updating) return updating;
        if (checking) return checking;
        if (!quiet) {
          patch({
            version: { ...snapshot.version, phase: 'loading' },
            manager: { ...snapshot.manager, phase: 'loading' },
          });
        }
        const failure = (error) => ({ phase: 'error', reason: errorText(error) });
        checking = Promise.all([loadVersion(force), readManager().catch(failure)])
          .then(async ([, state]) => {
            let manager = state;
            if (manager.phase === 'ready') {
              try {
                manager = { ...manager, ...(await listCandidate(manager, force)) };
              } catch (error) {
                manager = { ...manager, ...failure(error) };
              }
            }
            const { operation } = snapshot;
            const stale = operation?.installedVersion && manager.installedVersion && manager.installedVersion !== operation.installedVersion;
            patch({ manager, operation: stale ? undefined : operation });
          })
          .finally(() => {
            checking = undefined;
          });
        return checking;
      };

      const reselect = async (manager) => {
        try {
          const bundles = unwrap(await manager.listBundles());
          const bundle = Array.isArray(bundles) ? bundles.find((item) => item.name === PACKAGE_NAME) : undefined;
          if (!bundle || bundle.enabled !== false) return undefined;
          if (typeof manager.setBundleEnabled !== 'function') return 'setBundleEnabled unavailable';
          const result = unwrap(await manager.setBundleEnabled(PACKAGE_NAME, true));
          return APPLIED_STATES.has(result?.application) ? undefined : managementReason(result);
        } catch (error) {
          return errorText(error);
        }
      };

      const startOfficial = (target, registry) => {
        const requestId = updateRequestId();
        // 更新途中本插件可能被卸载导致动态 inject 撤下，先持有引用以便 bundle-in-use 时补回启用状态。
        const manager = pluginManagerOf(remote);
        patch({ busy: true, operation: { state: 'running', step: 'checking', requestId } });
        updating = Promise.resolve()
          .then(async () => {
            let off;
            try {
              off = remote.$on('plugin-manager/update-state', (progress) => {
                if (progress.requestId === requestId && UPDATE_STEPS[progress.step]) {
                  patch({ operation: { ...snapshot.operation, step: progress.step } });
                }
              });
              const answer = await manager.updateBundle(PACKAGE_NAME, target, { registry, requestId });
              const operation = officialOutcome(unwrap(answer), target);
              if (operation.inUse) {
                const reason = await reselect(manager);
                if (reason) operation.reselectFailure = reason;
              }
              const installedVersion = operation.installedVersion ?? snapshot.manager.installedVersion;
              patch({ operation, manager: { ...snapshot.manager, installedVersion } });
            } catch (error) {
              patch({ operation: { state: 'failed', failure: { message: errorText(error) }, unknown: true } });
            } finally {
              if (typeof off === 'function') off();
              versionList = undefined;
              patch({ busy: false, manager: { ...snapshot.manager, candidate: undefined } });
              updating = undefined;
            }
          });
        return updating;
      };

      return {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        check: (force = false) => run(force, false),
        refresh: () => run(false, true),
        connect: (scoped) => {
          remote = scoped ?? initialRemote;
          if (scoped && (checking || snapshot.manager.phase !== 'loading')) {
            Promise.resolve(checking).catch(() => {}).then(() => run(false, true));
          }
        },
        startUpdate: () => {
          if (disposed) return Promise.resolve();
          if (updating) return updating;
          const { manager } = snapshot;
          if (!checking && manager.phase === 'ready' && manager.candidate) {
            return startOfficial(manager.candidate, manager.registry);
          }
          return Promise.resolve();
        },
        dispose: () => {
          disposed = true;
          listeners.clear();
        },
      };
    }

    function updateBlockerKey(manager) {
      if (manager.local) return 'updateLinked';
      if (manager.managed) return 'updateManaged';
      if (manager.phase === 'blocked') return 'updateNotUpdatable';
      if (manager.phase === 'ready') return 'updateNoCompatible';
      if (manager.phase === 'unsupported') return 'updateUnsupported';
      return undefined;
    }

    function renderUpdatePanel(update, notice, actions, t) {
      const { version, manager, operation } = update;
      const running = update.busy === true;
      const ready = version.phase === 'ready';
      const unsupported = manager.phase === 'unsupported';
      const local = manager.local === true;
      const managed = manager.managed === true;
      const installed = operation?.state === 'succeeded' ? operation.installedVersion : manager.installedVersion;
      const latestInstalled = ready && Boolean(installed) && !versionBelow(installed, version.latestVersion);
      const outdated = ready && version.updateAvailable && !latestInstalled;

      let target;
      if (manager.phase === 'ready' && manager.candidate && (!installed || versionBelow(installed, manager.candidate))) {
        target = manager.candidate;
      }

      const head = [h('span', { key: 'title', className: 'dsm-ar-section-title' }, t('updateTitle'))];
      if (ready) {
        const pending = latestInstalled && operation?.state === 'succeeded' ? operation.outcome : undefined;
        const badge = pending?.restartRequired
          ? ['warn', t('updatePendingRestart')]
          : target || outdated ? ['warn', t('updateAvailable')] : ['ok', t('updateUpToDate')];
        head.push(h('span', { key: 'badge', className: `dsm-ar-badge dsm-ar-badge-${badge[0]}` }, badge[1]));
      }
      const checkBusy = version.phase === 'loading' || manager.phase === 'loading';
      const controls = [
        h('button', {
          key: 'check', type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small',
          disabled: checkBusy || running, onClick: actions.checkUpdate,
        }, t('updateCheck')),
      ];
      if (target) {
        controls.push(h('button', {
          key: 'update', type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small dsm-ar-btn-primary',
          disabled: running, onClick: actions.startUpdate,
        }, running ? t('updateRunning') : t('updateNow', { version: target })));
      }

      const blocks = [
        h('div', { key: 'head', className: 'dsm-ar-section-head' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } }, ...head),
          h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, ...controls)),
      ];

      if (version.phase === 'loading') blocks.push(h('p', { key: 'checking', className: 'dsm-ar-line' }, t('updateChecking')));
      else if (version.phase === 'error') {
        blocks.push(h('p', { key: 'verErr', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateCheckFailed', { reason: version.reason })));
      }
      if (version.currentVersion) {
        blocks.push(h('p', { key: 'versions', className: 'dsm-ar-line' },
          t('updateCurrent'), h('code', { className: 'dsm-ar-code' }, `v${version.currentVersion}`),
          ...(ready ? ['  ·  ', t('updateLatestVersion'), h('code', { className: 'dsm-ar-code' }, `v${version.latestVersion}`)] : [])));
      }
      if (manager.phase === 'error') {
        blocks.push(h('p', { key: 'mgrErr', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateManagerFailed', { reason: manager.reason })));
      }
      const blocker = outdated && !target && !operation ? updateBlockerKey(manager) : undefined;
      if (blocker) blocks.push(h('p', { key: 'blocker', className: 'dsm-ar-line' }, t(blocker)));

      if (operation?.state === 'running') {
        blocks.push(h('p', { key: 'progress', className: 'dsm-ar-line' }, t(UPDATE_STEPS[operation.step] ?? 'updateRunning')));
      } else if (operation?.state === 'succeeded') {
        const text = operation.outcome?.restartRequired
          ? `${t('updateSucceeded', { version: operation.installedVersion })} ${t('updateRestartHint')}`
          : t('updateSucceeded', { version: operation.installedVersion });
        blocks.push(h('p', { key: 'done', className: 'dsm-ar-notice dsm-ar-notice-ok', role: 'status' }, text));
      } else if (operation?.state === 'failed' && operation.inUse) {
        blocks.push(h('p', { key: 'inUse', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateInUse')));
        if (operation.reselectFailure) {
          blocks.push(h('p', { key: 'reselect', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateReselectFailed', { reason: operation.reselectFailure })));
        }
      } else if (operation?.state === 'failed') {
        blocks.push(h('p', { key: 'failed', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateFailed', { reason: operation.failure?.message ?? '' })));
        if (operation.restoreFailure) {
          blocks.push(h('p', { key: 'restoreErr', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateRestoreFailed', { reason: operation.restoreFailure })));
        }
        if (operation.unknown) {
          blocks.push(h('p', { key: 'unknown', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateUnknown')));
        }
      } else if (operation?.state === 'cancelled') {
        blocks.push(h('p', { key: 'cancelled', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, t('updateCancelled')));
      } else if (operation?.state === 'rolled-back') {
        const parts = [];
        if (operation.failure?.message) parts.push(t('updateFailed', { reason: operation.failure.message }));
        parts.push(t('updateRolledBack', { version: operation.installedVersion }));
        if (operation.outcome?.restartRequired) parts.push(t('updateRestartHint'));
        blocks.push(h('p', { key: 'rolledBack', className: 'dsm-ar-notice dsm-ar-notice-error', role: 'status' }, parts.join(' ')));
      }

      const spec = outdated ? pinnedInstallSpec(version.latestVersion) : undefined;
      if (spec && !running && !local && !managed && (unsupported || manager.phase === 'error' || operation?.inUse)) {
        blocks.push(h('details', { key: 'pinned', open: unsupported || operation?.inUse === true, style: { marginTop: '10px' } },
          h('summary', { className: 'dsm-ar-line', style: { cursor: 'pointer' } }, t('updatePinnedInstall')),
          h('p', { className: 'dsm-ar-hint' }, t('updatePinnedHint')),
          h('input', {
            className: 'dsm-ar-input dsm-ar-install-spec', type: 'text', readOnly: true, value: spec,
            'aria-label': t('updatePinnedInstall'), onFocus: (event) => event.currentTarget.select(),
          }),
          h('div', { className: 'dsm-ar-toolbar' },
            h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', onClick: actions.copyInstallSpec }, t('updateCopySpec')))));
      }

      if (notice) {
        blocks.push(h('p', {
          key: 'notice',
          className: `dsm-ar-notice dsm-ar-notice-${notice.tone === 'error' ? 'error' : 'ok'}`,
          role: 'status',
        }, notice.text));
      }

      return blocks;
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

    // ---------- 图标与自定义控件（替代丑陋的原生 <select>） ----------

    function ChevronIcon() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M4.25 6.25L8 10l3.75-3.75',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
      }));
    }

    function CheckIcon() {
      return h('svg', {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M3.5 8.5L6.5 11.5L12.5 4.75',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
      }));
    }

    function SearchIcon() {
      return h('svg', {
        width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      },
      h('circle', { cx: 7, cy: 7, r: 4.5, stroke: 'currentColor', strokeWidth: 1.5 }),
      h('path', { d: 'M10.5 10.5L13.5 13.5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }));
    }

    function ClearIcon() {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      },
      h('path', { d: 'M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }));
    }

    function SegmentedChoice({ id, label, value, options, disabled, onChange }) {
      return h('div', {
        id,
        className: 'dsm-ar-segmented',
        role: 'radiogroup',
        'aria-label': label,
      },
      ...options.map((option) => {
        const active = value === option.value;
        return h('button', {
          key: option.value,
          type: 'button',
          role: 'radio',
          'aria-checked': active,
          className: `dsm-ar-seg-btn${active ? ' is-active' : ''}`,
          disabled,
          onClick: () => {
            if (!active && !disabled) onChange(option.value);
          },
        }, option.label);
      }));
    }

    function ModelPicker({
      id, label, groups, selectedRouteKey, selectedModelMeta, selectedGroupName,
      defaultModelLabel, unlisted, disabled, visible, onSelect, t,
    }) {
      const [open, setOpen] = useState(false);
      const [query, setQuery] = useState('');
      const [activeIndex, setActiveIndex] = useState(0);
      const [placement, setPlacement] = useState('bottom');
      const [portalStyle, setPortalStyle] = useState(null);

      const rootRef = useRef(null);
      const triggerRef = useRef(null);
      const menuRef = useRef(null);
      const searchRef = useRef(null);
      const optionRefs = useRef([]);

      const usePortal = typeof ReactDOM?.createPortal === 'function'
        && typeof document !== 'undefined'
        && Boolean(document.body);

      const totalModels = useMemo(
        () => groups.reduce((sum, group) => sum + (group.models?.length ?? 0), 0),
        [groups],
      );
      const showSearch = totalModels > 4;

      const followKeywords = useMemo(
        () => [t('followMain'), t('followMainShort'), t('badgeDefault'), 'follow', 'default', defaultModelLabel],
        [t, defaultModelLabel],
      );

      const {
        showFollow, filteredGroups, showUnlisted, items,
      } = useMemo(
        () => buildPickerItems({
          groups,
          query: showSearch ? query : '',
          followKeywords,
          unlisted,
        }),
        [groups, showSearch, query, followKeywords, unlisted],
      );

      const safeActiveIndex = items.length > 0
        ? Math.max(0, Math.min(activeIndex, items.length - 1))
        : -1;

      const close = useCallback((restoreFocus = false) => {
        setOpen(false);
        setQuery('');
        if (restoreFocus) {
          queueMicrotask(() => { triggerRef.current?.focus(); });
        }
      }, []);

      const choose = useCallback((routeValue) => {
        onSelect(routeValue);
        close(true);
      }, [onSelect, close]);

      // 计算弹层视口位置：空间不足时自动向上翻转，并通过 body Portal 避免被卡片或滚动画布裁切。
      const updatePosition = useCallback((event) => {
        if (event?.target && menuRef.current?.contains(event.target)) return;
        const trigger = triggerRef.current;
        if (!trigger || typeof window === 'undefined') return;
        const rect = trigger.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) {
          setOpen(false);
          return;
        }
        const spaceBelow = window.innerHeight - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        const nextPlacement = spaceBelow < 250 && spaceAbove > spaceBelow ? 'top' : 'bottom';
        const available = nextPlacement === 'top' ? spaceAbove : spaceBelow;
        const maxHeight = Math.max(180, Math.min(360, available - 8));
        setPlacement(nextPlacement);
        if (usePortal) {
          const width = Math.min(Math.max(rect.width, 300), window.innerWidth - 24);
          const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
          setPortalStyle(nextPlacement === 'bottom'
            ? { position: 'fixed', top: `${Math.round(rect.bottom + 6)}px`, left: `${Math.round(left)}px`, width: `${Math.round(width)}px`, maxHeight: `${Math.round(maxHeight)}px` }
            : { position: 'fixed', bottom: `${Math.round(window.innerHeight - rect.top + 6)}px`, left: `${Math.round(left)}px`, width: `${Math.round(width)}px`, maxHeight: `${Math.round(maxHeight)}px` });
        } else {
          setPortalStyle({ maxHeight: `${Math.round(maxHeight)}px` });
        }
      }, [usePortal]);

      const openMenu = useCallback(() => {
        if (disabled) return;
        setQuery('');
        const initial = buildPickerItems({ groups, query: '', followKeywords, unlisted }).items;
        const selectedIdx = initial.findIndex((item) => item.value === selectedRouteKey);
        setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
        updatePosition();
        setOpen(true);
      }, [disabled, groups, followKeywords, unlisted, selectedRouteKey, updatePosition]);

      useEffect(() => {
        if (open && (disabled || !visible)) setOpen(false);
      }, [open, disabled, visible]);

      useLayoutEffect(() => {
        if (!open) return undefined;
        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        return () => {
          window.removeEventListener('resize', updatePosition);
          window.removeEventListener('scroll', updatePosition, true);
        };
      }, [open, updatePosition]);

      useEffect(() => {
        if (!open) return undefined;
        const handleOutside = (event) => {
          const target = event.target;
          if (rootRef.current?.contains(target)) return;
          if (menuRef.current?.contains(target)) return;
          close(false);
        };
        document.addEventListener('pointerdown', handleOutside);
        document.addEventListener('mousedown', handleOutside);
        return () => {
          document.removeEventListener('pointerdown', handleOutside);
          document.removeEventListener('mousedown', handleOutside);
        };
      }, [open, close]);

      useEffect(() => {
        if (!open) return;
        if (showSearch) searchRef.current?.focus();
        else menuRef.current?.focus();
      }, [open, showSearch]);

      useLayoutEffect(() => {
        if (!open || safeActiveIndex < 0) return;
        optionRefs.current[safeActiveIndex]?.scrollIntoView?.({ block: 'nearest' });
      }, [open, safeActiveIndex, query]);

      const onMenuKeyDown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close(true);
          return;
        }
        if (event.key === 'Tab') {
          close(false);
          return;
        }
        if (items.length === 0) return;
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          setActiveIndex((prev) => (prev + 1) % items.length);
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
        } else if (event.key === 'Home') {
          event.preventDefault();
          setActiveIndex(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          setActiveIndex(items.length - 1);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          const target = items[safeActiveIndex];
          if (target) choose(target.value);
        }
      };

      const onTriggerKeyDown = (event) => {
        if (disabled) return;
        if (open && event.key === 'Escape') {
          event.preventDefault();
          close(false);
          return;
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (open) close(false);
          else openMenu();
        }
      };

      // 触发按钮当前展示文案
      const route = parseRouteKey(selectedRouteKey);
      let triggerContent;
      if (!selectedRouteKey) {
        triggerContent = h('span', { className: 'dsm-ar-picker-value' },
          h('span', { className: 'dsm-ar-picker-primary' }, t('followMainShort')),
          h('span', { className: 'dsm-ar-picker-tag' }, t('badgeDefault')),
          defaultModelLabel ? h('span', { className: 'dsm-ar-picker-sub' }, defaultModelLabel) : null);
      } else if (unlisted) {
        triggerContent = h('span', { className: 'dsm-ar-picker-value' },
          h('span', { className: 'dsm-ar-picker-primary' }, `${unlisted.provider} / ${unlisted.model}`),
          h('span', { className: 'dsm-ar-picker-tag is-warn' }, t('badgeUnlisted')));
      } else {
        triggerContent = h('span', { className: 'dsm-ar-picker-value' },
          h('span', { className: 'dsm-ar-picker-primary' }, selectedModelMeta?.name || selectedModelMeta?.id || selectedRouteKey),
          selectedGroupName ? h('span', { className: 'dsm-ar-picker-tag' }, selectedGroupName) : null);
      }

      // 构建下拉菜单行并同步扁平索引以支持键盘上下选择
      const menuId = `${id}-listbox`;
      optionRefs.current = [];
      let cursor = 0;
      const listChildren = [];

      const renderOptionRow = ({ key, value, title, badge, badgeTone, meta, monoMeta }) => {
        const index = cursor++;
        const selected = selectedRouteKey === value;
        const active = safeActiveIndex === index;
        return h('button', {
          key,
          type: 'button',
          role: 'option',
          'aria-selected': selected,
          className: `dsm-ar-picker-option${active ? ' is-active' : ''}`,
          ref: (node) => { optionRefs.current[index] = node; },
          onMouseEnter: () => setActiveIndex(index),
          onClick: () => choose(value),
        },
        h('span', { className: 'dsm-ar-picker-option-copy' },
          h('span', { className: 'dsm-ar-picker-option-title' },
            h('span', { className: 'dsm-ar-picker-option-name' }, title),
            badge ? h('span', { className: `dsm-ar-picker-tag${badgeTone === 'warn' ? ' is-warn' : ''}` }, badge) : null),
          meta ? h('span', { className: `dsm-ar-picker-option-meta${monoMeta ? ' is-mono' : ''}` }, meta) : null),
        h('span', { className: 'dsm-ar-picker-check', 'aria-hidden': true }, selected ? h(CheckIcon) : null));
      };

      if (showFollow) {
        listChildren.push(renderOptionRow({
          key: '__follow__',
          value: '',
          title: t('followMainShort'),
          badge: t('badgeDefault'),
          meta: defaultModelLabel ? t('followMainCaption', { model: defaultModelLabel }) : undefined,
        }));
      }

      if (showFollow && (filteredGroups.length > 0 || showUnlisted)) {
        listChildren.push(h('div', { key: '__sep__', className: 'dsm-ar-picker-sep', role: 'separator' }));
      }

      for (const group of filteredGroups) {
        listChildren.push(
          h('div', { key: `g:${group.id}`, className: 'dsm-ar-picker-group-head', role: 'presentation' },
            h('span', null, group.name),
            h('span', { className: 'dsm-ar-picker-group-count' }, String(group.models.length))),
        );
        for (const item of group.models) {
          const routeValue = routeKeyOf(group.id, item.id);
          const showRawId = Boolean(item.name) && item.name !== item.id;
          listChildren.push(renderOptionRow({
            key: routeValue,
            value: routeValue,
            title: item.name || item.id,
            meta: showRawId ? item.id : undefined,
            monoMeta: true,
          }));
        }
      }

      if (showUnlisted && unlisted) {
        if (filteredGroups.length > 0) {
          listChildren.push(h('div', { key: '__sep_unlisted__', className: 'dsm-ar-picker-sep', role: 'separator' }));
        }
        listChildren.push(renderOptionRow({
          key: '__unlisted__',
          value: routeKeyOf(unlisted.provider, unlisted.model),
          title: `${unlisted.provider} / ${unlisted.model}`,
          badge: t('badgeUnlisted'),
          badgeTone: 'warn',
        }));
      }

      if (listChildren.length === 0) {
        listChildren.push(h('div', { key: '__empty__', className: 'dsm-ar-picker-empty' }, t('modelSearchEmpty')));
      }

      const menuNode = open
        ? h('div', {
          ref: menuRef,
          className: `dsm-ar-picker-menu${usePortal ? '' : ' is-inline'}`,
          'data-placement': placement,
          style: portalStyle ?? undefined,
          tabIndex: -1,
          onKeyDown: onMenuKeyDown,
        },
        showSearch
          ? h('div', { className: 'dsm-ar-picker-search' },
            h('span', { className: 'dsm-ar-picker-search-icon' }, h(SearchIcon)),
            h('input', {
              ref: searchRef,
              type: 'text',
              value: query,
              placeholder: t('modelSearchPlaceholder'),
              'aria-label': t('modelSearchPlaceholder'),
              onChange: (event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              },
            }),
            query
              ? h('button', {
                type: 'button',
                className: 'dsm-ar-picker-clear',
                'aria-label': t('modelSearchClear'),
                onClick: () => {
                  setQuery('');
                  setActiveIndex(0);
                  searchRef.current?.focus();
                },
              }, h(ClearIcon))
              : null)
          : null,
        h('div', {
          id: menuId,
          className: 'dsm-ar-picker-list',
          role: 'listbox',
          'aria-label': label,
        }, ...listChildren))
        : null;

      return h('div', { className: 'dsm-ar-picker', ref: rootRef },
        h('button', {
          id,
          ref: triggerRef,
          type: 'button',
          role: 'combobox',
          'aria-haspopup': 'listbox',
          'aria-expanded': open,
          'aria-controls': open ? menuId : undefined,
          className: 'dsm-ar-picker-trigger',
          'aria-label': label,
          title: selectedRouteKey ? `${route.provider} / ${route.model}` : defaultModelLabel || t('followMainShort'),
          disabled,
          onClick: () => (open ? close(false) : openMenu()),
          onKeyDown: onTriggerKeyDown,
        },
        triggerContent,
        h('span', { className: 'dsm-ar-picker-chevron' }, h(ChevronIcon))),
        menuNode ? (usePortal ? ReactDOM.createPortal(menuNode, document.body) : menuNode) : null);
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

    function AutoReviewCard({ t, api, view }) {
      const formSnapshot = useSyncExternalStore(
        (listener) => api.form.subscribe(listener),
        () => api.form.getSnapshot(),
      );
      const catalog = useSyncExternalStore(
        (listener) => api.catalog.subscribe(listener),
        () => api.catalog.getSnapshot(),
      );
      const update = useSyncExternalStore(
        (listener) => api.updater.subscribe(listener),
        () => api.updater.getSnapshot(),
      );

      const [tab, setTab] = useState('model');
      const [draft, setDraft] = useState(null);
      const [dirty, setDirty] = useState(false);
      const [revision, setRevision] = useState();
      const [saving, setSaving] = useState(false);
      const [saveNotice, setSaveNotice] = useState(null);
      const [hostStatus, setHostStatus] = useState(null);
      const [testing, setTesting] = useState(false);
      const [testResult, setTestResult] = useState(null);
      const [updateNotice, setUpdateNotice] = useState(null);
      const cardRef = useRef(null);

      const attachCard = useCallback((node) => {
        cardRef.current = node;
        showPanelFromTop(node);
      }, []);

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
        void api.catalog.load();
        void api.updater.check();
        void loadHostStatus();
      }, [api, loadHostStatus]);

      useEffect(() => {
        const onFocus = () => {
          void api.catalog.load();
          void loadHostStatus();
        };
        const onVisibility = () => {
          if (document.visibilityState === 'visible') onFocus();
        };
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
          window.removeEventListener('focus', onFocus);
          document.removeEventListener('visibilitychange', onVisibility);
        };
      }, [api, loadHostStatus]);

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

      const normalizedGroups = normalizeModelGroups(catalog.groups, t('providerAccount'));
      const selectedRouteKey = routeKeyOf(draft.provider, draft.model);
      let selectedModelMeta;
      let selectedGroupName = '';
      const routeSet = new Set();
      for (const group of normalizedGroups) {
        for (const item of group.models) {
          const key = routeKeyOf(group.id, item.id);
          routeSet.add(key);
          if (key === selectedRouteKey) {
            selectedModelMeta = item;
            selectedGroupName = group.name;
          }
        }
      }
      const unlisted = selectedRouteKey !== '' && !routeSet.has(selectedRouteKey)
        ? { provider: draft.provider, model: draft.model }
        : null;
      const efforts = Array.isArray(selectedModelMeta?.reasoning?.efforts)
        ? selectedModelMeta.reasoning.efforts
        : [];

      const onModelSelect = (value) => {
        setTestResult(null);
        if (!value) {
          edit({ provider: '', model: '', reasoningEffort: '' });
          return;
        }
        const { provider, model } = parseRouteKey(value);
        let nextModel;
        for (const group of normalizedGroups) {
          if (group.id !== provider) continue;
          nextModel = group.models.find((item) => item.id === model);
        }
        const supportedEfforts = nextModel?.reasoning?.efforts ?? [];
        const keepEffort = supportedEfforts.some((item) => item.id === draft.reasoningEffort)
          ? draft.reasoningEffort
          : '';
        edit({ provider, model, reasoningEffort: keepEffort });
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
          const accepted = await api.form.mutate(buildSaveOps(draft), revision);
          if (accepted) {
            setDirty(false);
            setSaveNotice({ tone: 'ok', text: t('savedOk') });
            void loadHostStatus();
          } else {
            setSaveNotice({ tone: 'error', text: t('saveConflict') });
          }
        } catch (error) {
          setSaveNotice({ tone: 'error', text: t('saveFailed', { reason: errorText(error) }) });
        } finally {
          setSaving(false);
        }
      };

      const runTest = async () => {
        setTesting(true);
        setTestResult(null);
        try {
          const normalized = normalizeDraft(draft);
          const result = await requestJson(TEST_PATH, 'POST', {
            provider: normalized.provider,
            model: normalized.model,
            reasoningEffort: normalized.reasoningEffort,
            chineseReason: normalized.chineseReason,
            timeoutMs: normalized.reviewTimeoutMs,
          });
          setTestResult(result);
        } catch (error) {
          setTestResult({ ok: false, reason: errorText(error) });
        } finally {
          setTesting(false);
        }
      };

      const updateActions = {
        checkUpdate: () => {
          setUpdateNotice(null);
          return api.updater.check(true);
        },
        startUpdate: () => {
          setUpdateNotice(null);
          return api.updater.startUpdate();
        },
        copyInstallSpec: async () => {
          const spec = pinnedInstallSpec(update.version.latestVersion);
          if (!spec) return;
          try {
            await window.navigator.clipboard.writeText(spec);
            setUpdateNotice({ tone: 'ok', text: t('updateSpecCopied', { spec }) });
          } catch {
            setUpdateNotice({ tone: 'error', text: t('updateSpecCopyFailed') });
          }
        },
      };

      const defaultModel = hostStatus?.defaultModel ?? catalog.defaultModel;
      const defaultModelLabel = defaultModel?.provider && defaultModel?.model
        ? `${defaultModel.provider} / ${defaultModel.model}`
        : '';

      const effortOptions = [
        { value: '', label: t('effortDefaultShort') },
        ...efforts.map((effort) => ({ value: effort.id, label: effort.name || effort.id })),
      ];
      const timeoutInvalid = draft.reviewTimeoutMs === null;
      const retriesInvalid = draft.reviewRetries === null;
      const hasInvalid = timeoutInvalid || retriesInvalid;

      const updateReady = update.version?.phase === 'ready'
        && update.version.updateAvailable
        && update.operation?.state !== 'succeeded';
      const autoAvailable = hostStatus?.autoAvailable;
      const fallbackPreset = hostStatus?.hostDefaultPreset;
      const lastReview = hostStatus?.lastReview;
      const footerVisible = tab !== 'plugin' || dirty;
      const isModified = hasInvalid || !sameDraft(draft, formSnapshot.value);
      const isDefault = !hasInvalid && sameDraft(draft, defaultDraft(formSnapshot.base));
      const footerStatus = timeoutInvalid ? { tone: 'error', text: t('timeoutInvalid') }
        : retriesInvalid ? { tone: 'error', text: t('retriesInvalid') }
          : saveNotice ?? (!writable ? { tone: 'error', text: t('statusReadOnly') }
            : isModified ? { tone: 'warn', text: t('statusDirty') }
              : { tone: 'idle', text: t('statusClean') });

      const modelPanel = h('div', {
        key: 'panel-model', className: 'dsm-ar-panel dsm-ar-model-panel', role: 'tabpanel', hidden: tab !== 'model',
      },
      h('div', { className: 'dsm-ar-section' },
        h('label', { className: 'dsm-ar-section-title', htmlFor: 'dsm-ar-model' }, t('modelLabel')),
        h('p', { className: 'dsm-ar-setting-hint' }, t('modelHint')),
        h('div', { className: 'dsm-ar-select-row' },
          h(ModelPicker, {
            id: 'dsm-ar-model',
            label: t('modelLabel'),
            groups: normalizedGroups,
            selectedRouteKey,
            selectedModelMeta,
            selectedGroupName,
            defaultModelLabel,
            unlisted,
            disabled,
            visible: tab === 'model',
            onSelect: onModelSelect,
            t,
          }),
          h('button', {
            type: 'button', className: 'dsm-ar-btn', disabled: catalog.status === 'loading' || saving,
            onClick: () => { void api.catalog.load(); },
          },
          h('svg', { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
            h('path', { d: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' })),
          catalog.status === 'loading' ? t('refreshingModels') : t('refreshModels')),
          h('button', {
            type: 'button', className: 'dsm-ar-btn dsm-ar-btn-test', title: t('testHint'),
            disabled: testing || timeoutInvalid, onClick: runTest,
          },
          h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true },
            h('path', { d: 'M4 2.5 13 8l-9 5.5Z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' })),
          testing ? t('testingBtn') : t('testBtn'))),

        selectedRouteKey && efforts.length > 0
          ? h('div', { className: 'dsm-ar-setting-row' },
            h('div', { className: 'dsm-ar-setting-copy' },
              h('span', { className: 'dsm-ar-setting-title' }, t('effortLabel')),
              h('span', { className: 'dsm-ar-setting-hint' }, t('effortHint'))),
            h('div', { className: 'dsm-ar-setting-control' },
              h(SegmentedChoice, {
                id: 'dsm-ar-effort',
                label: t('effortLabel'),
                value: draft.reasoningEffort,
                options: effortOptions,
                disabled,
                onChange: (nextEffort) => { setTestResult(null); edit({ reasoningEffort: nextEffort }); },
              })))
          : null,

        catalog.status === 'error' ? h('p', { className: 'dsm-ar-notice dsm-ar-notice-error', role: 'alert' }, t('modelsError', { reason: catalog.error || '' })) : null,
        catalog.failures.length > 0 ? h('p', { className: 'dsm-ar-line' }, t('modelsPartial')) : null,
        catalog.status === 'ready' && catalog.groups.length === 0 ? h('p', { className: 'dsm-ar-line' }, t('modelsEmpty')) : null,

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

      const pluginPanel = h('div', {
        key: 'panel-plugin', className: 'dsm-ar-panel', role: 'tabpanel', hidden: tab !== 'plugin',
      }, ...renderUpdatePanel(update, updateNotice, updateActions, t));

      return h('section', { className: 'dsm-ar-card', ref: attachCard },
        h('div', { className: 'dsm-ar-nav' },
          h('div', { className: 'dsm-ar-tabs', role: 'tablist', 'aria-label': t('title') },
            ...TABS.map(([id, labelKey]) =>
              h('button', {
                key: id, type: 'button', role: 'tab', className: 'dsm-ar-tab',
                'aria-selected': tab === id, onClick: () => setTab(id),
              },
              t(labelKey),
              id === 'plugin' && updateReady
                ? h('span', { className: 'dsm-ar-mark', 'data-tone': 'accent', role: 'img', 'aria-label': t('updateAvailable') })
                : null))),
          autoAvailable !== undefined
            ? h('span', { className: 'dsm-ar-ready', 'data-tone': autoAvailable ? 'ok' : 'warn' },
              autoAvailable ? t('chipAutoReady') : t('chipAutoMissing'))
            : null),

        modelPanel,
        policyPanel,
        pluginPanel,

        footerVisible
          ? h('div', { className: 'dsm-ar-foot' },
            h('p', { className: 'dsm-ar-status', role: 'status', 'aria-live': 'polite', 'data-tone': footerStatus.tone }, footerStatus.text),
            h('div', { className: 'dsm-ar-actions' },
              h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: disabled || isDefault, onClick: reset }, t('resetDefaults')),
              isModified ? h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: saving, onClick: reload }, t('reload')) : null,
              h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small dsm-ar-btn-primary', disabled: disabled || hasInvalid || !isModified, onClick: save }, saving ? t('saving') : t('save'))))
          : null);
    }

    function listenSafely(ctx, eventName, handler) {
      ctx.effect(() => {
        try {
          return ctx.remote.$on(eventName, handler);
        } catch {
          return () => {};
        }
      }, `${name}: ${eventName}`);
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(namespace, { zh, en }), `${name}: locale`);
      const t = ctx.locale.bind(namespace);
      ensureStyle();
      ctx.effect(() => installReviewDetails(t), `${name}: review details`);

      const form = ctx.configForms.get(ENTRY_ID);

      const catalog = createModelCatalog();
      ctx.effect(() => () => catalog.dispose(), `${name}: model catalog`);
      connectModelCatalog(ctx, catalog);
      for (const eventName of [
        'llm/adapters-updated',
        'llm/models-updated',
        'settings/document-updated',
        'credentials/record-updated',
        'credentials/reference-updated',
      ]) {
        listenSafely(ctx, eventName, () => { void catalog.load(); });
      }

      const updater = createPluginUpdater(ctx.remote);
      ctx.effect(() => () => updater.dispose(), `${name}: plugin updater`);
      connectPluginManager(ctx, updater);
      listenSafely(ctx, 'plugin-manager/changed', () => { void updater.refresh(); });

      const api = { form, catalog, updater };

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
    // 供单元测试直接验证内部纯函数与动态 inject 契约。
    exports.AutoReviewCard = AutoReviewCard;
    exports.createModelCatalog = createModelCatalog;
    exports.connectModelCatalog = connectModelCatalog;
    exports.createPluginUpdater = createPluginUpdater;
    exports.connectPluginManager = connectPluginManager;
    exports.pinnedInstallSpec = pinnedInstallSpec;
    exports.normalizeDraft = normalizeDraft;
    exports.defaultDraft = defaultDraft;
    exports.routeKeyOf = routeKeyOf;
    exports.parseRouteKey = parseRouteKey;
    exports.buildSaveOps = buildSaveOps;
    exports.sameDraft = sameDraft;
    exports.normalizeModelGroups = normalizeModelGroups;
    exports.filterModelGroups = filterModelGroups;
    exports.buildPickerItems = buildPickerItems;
    return module.exports;
  },
});
