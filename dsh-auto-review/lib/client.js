/**
 * 浏览器半侧：DSH「插件」页里的「自动审查增强」图形化设置卡片。
 *
 * 采用与本仓库其他插件一致的无构建链手写 bundle 方案：
 *   - 挂载到 `plugins.bundle.config`（key = 包名）与 `plugins.row.config`（key = 包名#行 id）；
 *   - 审查策略和 DSH 的自动审查辅助模型分属不同配置行，分别订阅、按各自的版本保存；
 *   - 模型列表与自动选择预览来自 remote.models.catalog()；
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
    const REVIEW_MODEL_ID = 'auxiliary-model-auto-review';
    const STATUS_PATH = '/plugins/dsh-auto-review/status';
    const TEST_PATH = '/plugins/dsh-auto-review/test';

    const TABS = [
      ['model', 'tabModel'],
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
.dsm-ar-panel{min-width:0;padding:16px 20px 20px}
.dsm-ar-section+.dsm-ar-section{margin-top:18px;border-top:1px solid var(--dsm-ar-line);padding-top:16px}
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
      summary: '设置 DSH 自动审查的辅助模型和新会话默认权限。',
      tabModel: '模型与默认模式',
      tabPolicy: '审查策略与拦截',
      chipAutoReady: '内置审查已就绪',
      chipAutoMissing: '内置审查未启用',
      defaultSwitchLabel: '新会话默认开启自动审查',
      defaultSwitchHint: '仅影响新建的空白主会话。',
      defaultAutoMissingHint: '内置自动审查未启用，新会话将使用 {fallback}。',
      defaultFallbackNote: '关闭后使用 DSH 默认权限（{fallback}）。',
      modelLabel: '审查模型',
      followMain: '跟随当前会话主模型（默认）',
      followMainShort: '跟随当前会话主模型',
      followMainCaption: '默认主模型：{model}',
      followMainWithDefault: '跟随当前会话主模型（默认；当前主模型：{model}）',
      badgeDefault: '默认',
      badgeUnlisted: '不在当前列表',
      modelSearchPlaceholder: '搜索模型名称、ID 或提供商…',
      modelSearchClear: '清除搜索',
      modelSearchEmpty: '未找到匹配的模型',
      providerAccount: 'DeepSeek 账号',
      unlistedModel: '{provider} / {model}（不在当前模型列表）',
      modelHint: '与 DSH 内置自动审查共用此设置。审查时会向所选模型发送会话内容和工具参数。其他辅助任务不受影响。',
      followAuxiliary: '跟随默认辅助模型',
      auxiliaryUnknown: '暂时无法确定默认辅助模型，请刷新模型列表后再测试。',
      modelUnavailable: '当前 DSH 未提供自动审查的辅助模型设置。仍可设置新会话默认权限和审查策略。',
      modelSavedOnly: '审查模型已保存，插件设置未保存。{reason}',
      inheritedEffort: '继承辅助模型',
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
    };

    const en = {
      showReviewDetails: 'Show command and arguments',
      hideReviewDetails: 'Hide command and arguments',
      title: 'Auto Review Enhanced',
      summary: 'Configure the DSH Auto review model and default permissions for new sessions.',
      tabModel: 'Model & defaults',
      tabPolicy: 'Policy & blocking',
      chipAutoReady: 'Auto review ready',
      chipAutoMissing: 'Auto review disabled',
      defaultSwitchLabel: 'Use Auto review for new sessions',
      defaultSwitchHint: 'Applies only to new, blank main sessions.',
      defaultAutoMissingHint: 'Built-in Auto review is disabled. New sessions will use {fallback}.',
      defaultFallbackNote: ' When off, DSH uses its default permissions ({fallback}).',
      modelLabel: 'Reviewer model',
      followMain: 'Follow current session main model (default)',
      followMainShort: 'Follow session main model',
      followMainCaption: 'Default main model: {model}',
      followMainWithDefault: 'Follow session main model (default; current: {model})',
      badgeDefault: 'Default',
      badgeUnlisted: 'Not in catalog',
      modelSearchPlaceholder: 'Search models, IDs, or providers…',
      modelSearchClear: 'Clear search',
      modelSearchEmpty: 'No matching models',
      providerAccount: 'DeepSeek account',
      unlistedModel: '{provider} / {model} (not in current catalog)',
      modelHint: 'Shared with DSH Auto review. The selected model receives session content and tool arguments. Other auxiliary tasks are unaffected.',
      followAuxiliary: 'Use default auxiliary model',
      auxiliaryUnknown: 'Cannot resolve the auxiliary model. Refresh the model list before testing.',
      modelUnavailable: 'DSH does not expose Auto review model settings. Session defaults and review policy are still available.',
      modelSavedOnly: 'Reviewer model saved. Plugin settings were not saved. {reason}',
      inheritedEffort: 'Inherit auxiliary effort',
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

    // 自动审查在 DSH 中默认使用 primary。省略思考强度才会继承原生策略，空字符串不是有效等级。
    function reviewPreference(value) {
      const model = value?.model;
      return {
        model: model?.provider && model?.model
          ? { provider: model.provider, model: model.model }
          : model === 'auxiliary' ? 'auxiliary' : 'primary',
        reasoningEffort: value?.reasoningEffort || '',
      };
    }

    function buildModelOps({ model, reasoningEffort }) {
      return [
        { op: 'set', path: ['model'], value: model },
        reasoningEffort
          ? { op: 'set', path: ['reasoningEffort'], value: reasoningEffort }
          : { op: 'unset', path: ['reasoningEffort'] },
      ];
    }

    // 仅用于预览和未保存的模型测试。实际会话由 DSH 自行解析，自动选择失败时不能把测试发给其他模型。
    function previewAuxiliary(shared, catalog, primary) {
      if (!shared) return null;
      const selected = shared.model ?? 'automatic';
      const target = selected === 'automatic' ? catalog.auxiliaryAutomatic : selected;
      return target === 'primary' ? primary : target ?? null;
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

    function buildPickerItems({ groups, query, followKeywords, auxiliaryKeywords, unlisted }) {
      const items = [];
      const normalizedQuery = String(query ?? '').trim();
      const showFollow = !normalizedQuery || matchesSearchTokens(normalizedQuery, followKeywords ?? []);
      if (showFollow) {
        items.push({ kind: 'follow', key: '__follow__', value: '' });
      }
      const showAuxiliary = !normalizedQuery || matchesSearchTokens(normalizedQuery, auxiliaryKeywords ?? []);
      if (showAuxiliary) items.push({ kind: 'auxiliary', key: '__auxiliary__', value: 'auxiliary' });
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
      return { showFollow, showAuxiliary, filteredGroups, showUnlisted, items };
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
            auxiliaryAutomatic: catalog?.auxiliaryAutomatic ?? null,
            error: null,
          });
        } catch (error) {
          if (disposed || request !== generation) return snapshot;
          publish({ status: 'error', auxiliaryAutomatic: null, error: errorText(error) });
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
      // 0.4 通过 remote:models 发布就绪信号，调用仍走 remote.models。
      const bindModels = (scoped) => {
        const service = scoped.remote.models;
        catalog.connectModels(service);
        scoped.effect(() => () => catalog.connectModels(undefined));
      };
      ctx.inject(['remote:models'], bindModels);
      ctx.inject(['remote.models'], bindModels);
      ctx.inject(['remote.session'], (scoped) => {
        const service = scoped.remote.session;
        catalog.connectSession(service);
        scoped.effect(() => () => catalog.connectSession(undefined));
      });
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
      defaultModelLabel, auxiliaryLabel, unlisted, disabled, visible, onSelect, t,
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

      const auxiliaryKeywords = useMemo(
        () => [t('followAuxiliary'), 'auxiliary', auxiliaryLabel],
        [t, auxiliaryLabel],
      );
      const {
        showFollow, showAuxiliary, filteredGroups, showUnlisted, items,
      } = useMemo(
        () => buildPickerItems({
          groups,
          query: showSearch ? query : '',
          followKeywords,
          auxiliaryKeywords,
          unlisted,
        }),
        [groups, showSearch, query, followKeywords, auxiliaryKeywords, unlisted],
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
        const initial = buildPickerItems({ groups, query: '', followKeywords, auxiliaryKeywords, unlisted }).items;
        const selectedIdx = initial.findIndex((item) => item.value === selectedRouteKey);
        setActiveIndex(selectedIdx >= 0 ? selectedIdx : 0);
        updatePosition();
        setOpen(true);
      }, [disabled, groups, followKeywords, auxiliaryKeywords, unlisted, selectedRouteKey, updatePosition]);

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
      } else if (selectedRouteKey === 'auxiliary') {
        triggerContent = h('span', { className: 'dsm-ar-picker-value' },
          h('span', { className: 'dsm-ar-picker-primary' }, t('followAuxiliary')),
          auxiliaryLabel ? h('span', { className: 'dsm-ar-picker-sub' }, auxiliaryLabel) : null);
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

      if (showAuxiliary) {
        listChildren.push(renderOptionRow({
          key: '__auxiliary__',
          value: 'auxiliary',
          title: t('followAuxiliary'),
          meta: auxiliaryLabel,
        }));
      }

      if ((showFollow || showAuxiliary) && (filteredGroups.length > 0 || showUnlisted)) {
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
          title: selectedRouteKey === 'auxiliary' ? auxiliaryLabel || t('followAuxiliary')
            : selectedRouteKey ? `${route.provider} / ${route.model}` : defaultModelLabel || t('followMainShort'),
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
      const catalog = useSnapshot(api.catalog);

      const [tab, setTab] = useState('model');
      const [draft, setDraft] = useState(null);
      const [modelDraft, setModelDraft] = useState(null);
      const [dirty, setDirty] = useState(false);
      const [revision, setRevision] = useState();
      const [saving, setSaving] = useState(false);
      const [saveNotice, setSaveNotice] = useState(null);
      const [hostStatus, setHostStatus] = useState(null);
      const [testing, setTesting] = useState(false);
      const [testResult, setTestResult] = useState(null);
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
      const modelReady = modelSnapshot.status === 'ready';
      const modelDisabled = saving || !modelReady || !modelSnapshot.writable;
      const savedModel = reviewPreference(modelSnapshot.value);
      const preference = modelDraft?.value ?? savedModel;
      const modelChanged = JSON.stringify(preference) !== JSON.stringify(savedModel);
      const { model, reasoningEffort } = preference;
      const defaultModel = catalog.defaultModel ?? hostStatus?.defaultModel;
      const auxiliary = previewAuxiliary(shared.status === 'ready' ? shared.value : null, catalog, defaultModel);
      const target = model === 'auxiliary' ? auxiliary : model === 'primary' ? defaultModel : model;
      const selectedRouteKey = model === 'auxiliary' ? model : routeKeyOf(model.provider, model.model);
      const group = normalizedGroups.find((item) => item.id === target?.provider);
      const selectedModelMeta = group?.models.find((item) => item.id === target?.model);
      const unlisted = typeof model === 'object' && !selectedModelMeta ? model : null;
      const efforts = selectedModelMeta?.reasoning?.efforts ?? [];
      const inherited = model === 'auxiliary' ? shared.value?.reasoningEffort : undefined;
      const auxiliaryUnknown = model === 'auxiliary' && !auxiliary;

      const editModel = (value) => {
        setTestResult(null);
        setSaveNotice(null);
        // 从首次编辑起保留原版本，另一页面的即时保存不能被旧草稿覆盖。
        setModelDraft(JSON.stringify(value) === JSON.stringify(savedModel)
          ? null
          : { revision: modelDraft?.revision ?? modelSnapshot.revision, value });
      };

      const onModelSelect = (value) => {
        if (value === selectedRouteKey) return;
        editModel({
          model: !value ? 'primary' : value === 'auxiliary' ? value : parseRouteKey(value),
          reasoningEffort: '',
        });
      };

      const reload = () => {
        setModelDraft(null);
        setTestResult(null);
        setDraft(normalizeDraft(formSnapshot.value));
        setRevision(formSnapshot.revision);
        setDirty(false);
        setSaveNotice(null);
      };

      const reset = () => {
        if (!modelDisabled) editModel(reviewPreference(modelSnapshot.base));
        setDraft(defaultDraft(formSnapshot.base));
        setDirty(true);
        setSaveNotice({ tone: 'warn', text: t('resetPending') });
      };

      const save = async () => {
        setSaving(true);
        setSaveNotice(null);
        let modelSaved = false;
        try {
          if (modelChanged) {
            if (!await api.modelForm.mutate(buildModelOps(preference), modelDraft.revision)) {
              setSaveNotice({ tone: 'error', text: t('saveConflict') });
              return;
            }
            modelSaved = true;
          }
          setModelDraft(null);
          if (policyChanged && !await api.form.mutate(buildSaveOps(draft), revision)) {
            const reason = t('saveConflict');
            setSaveNotice({ tone: 'error', text: modelSaved ? t('modelSavedOnly', { reason }) : reason });
            return;
          }
          setDirty(false);
          setSaveNotice({ tone: 'ok', text: t('savedOk') });
          void loadHostStatus();
        } catch (error) {
          const reason = errorText(error);
          setSaveNotice({ tone: 'error', text: t(modelSaved ? 'modelSavedOnly' : 'saveFailed', { reason }) });
        } finally {
          setSaving(false);
        }
      };

      const runTest = async () => {
        if (auxiliaryUnknown) return;
        setTesting(true);
        setTestResult(null);
        try {
          const normalized = normalizeDraft(draft);
          const result = await requestJson(TEST_PATH, 'POST', {
            provider: target?.provider ?? '',
            model: target?.model ?? '',
            reasoningEffort: reasoningEffort || inherited || '',
            inherited: !reasoningEffort && Boolean(inherited),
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

      const auxiliaryLabel = auxiliary ? `${auxiliary.provider} / ${auxiliary.model}` : '';
      const defaultModelLabel = defaultModel?.provider && defaultModel?.model
        ? `${defaultModel.provider} / ${defaultModel.model}`
        : '';

      const effortOptions = [
        { value: '', label: t(inherited ? 'inheritedEffort' : 'effortDefaultShort') },
        ...(reasoningEffort && !efforts.some((item) => item.id === reasoningEffort)
          ? [{ value: reasoningEffort, label: reasoningEffort }] : []),
        ...efforts.map((effort) => ({ value: effort.id, label: effort.name || effort.id })),
      ];
      const timeoutInvalid = draft.reviewTimeoutMs === null;
      const retriesInvalid = draft.reviewRetries === null;
      const hasInvalid = timeoutInvalid || retriesInvalid;

      const autoAvailable = hostStatus?.autoAvailable;
      const fallbackPreset = hostStatus?.hostDefaultPreset;
      const lastReview = hostStatus?.lastReview;
      const policyChanged = hasInvalid || !sameDraft(draft, formSnapshot.value);
      const isModified = policyChanged || modelChanged;
      const isDefault = !hasInvalid && sameDraft(draft, defaultDraft(formSnapshot.base))
        && (modelDisabled || JSON.stringify(preference) === JSON.stringify(reviewPreference(modelSnapshot.base)));
      const footerStatus = timeoutInvalid ? { tone: 'error', text: t('timeoutInvalid') }
        : retriesInvalid ? { tone: 'error', text: t('retriesInvalid') }
          : saveNotice ?? (!writable ? { tone: 'error', text: t('statusReadOnly') }
            : isModified ? { tone: 'warn', text: t('statusDirty') }
              : { tone: 'idle', text: t('statusClean') });

      const modelPanel = h('div', {
        key: 'panel-model', className: 'dsm-ar-panel dsm-ar-model-panel', role: 'tabpanel', hidden: tab !== 'model',
      },
      !modelReady ? h('p', { className: 'dsm-ar-line', role: 'status' },
        t(modelSnapshot.status === 'loading' ? 'statusLoading' : 'modelUnavailable'))
        : h('div', { className: 'dsm-ar-section' },
        h('label', { className: 'dsm-ar-section-title', htmlFor: 'dsm-ar-model' }, t('modelLabel')),
        h('p', { className: 'dsm-ar-setting-hint' }, t('modelHint')),
        h('div', { className: 'dsm-ar-select-row' },
          h(ModelPicker, {
            id: 'dsm-ar-model',
            label: t('modelLabel'),
            groups: normalizedGroups,
            selectedRouteKey,
            selectedModelMeta,
            selectedGroupName: group?.name,
            defaultModelLabel,
            auxiliaryLabel,
            unlisted,
            disabled: modelDisabled,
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
            disabled: testing || timeoutInvalid || auxiliaryUnknown, onClick: runTest,
          },
          h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': true },
            h('path', { d: 'M4 2.5 13 8l-9 5.5Z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' })),
          testing ? t('testingBtn') : t('testBtn'))),

        auxiliaryUnknown ? h('p', { className: 'dsm-ar-line' }, t('auxiliaryUnknown')) : null,
        efforts.length > 0 || reasoningEffort
          ? h('div', { className: 'dsm-ar-setting-row' },
            h('div', { className: 'dsm-ar-setting-copy' },
              h('span', { className: 'dsm-ar-setting-title' }, t('effortLabel')),
              h('span', { className: 'dsm-ar-setting-hint' }, t('effortHint'))),
            h('div', { className: 'dsm-ar-setting-control' },
              h(SegmentedChoice, {
                id: 'dsm-ar-effort',
                label: t('effortLabel'),
                value: reasoningEffort,
                options: effortOptions,
                disabled: modelDisabled,
                onChange: (nextEffort) => editModel({ model, reasoningEffort: nextEffort }),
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

      return h('section', { className: 'dsm-ar-card', ref: attachCard },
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

        modelPanel,
        policyPanel,

        h('div', { className: 'dsm-ar-foot' },
          h('p', { className: 'dsm-ar-status', role: 'status', 'aria-live': 'polite', 'data-tone': footerStatus.tone }, footerStatus.text),
          h('div', { className: 'dsm-ar-actions' },
            h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: disabled || isDefault, onClick: reset }, t('resetDefaults')),
            isModified ? h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: saving, onClick: reload }, t('reload')) : null,
            h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small dsm-ar-btn-primary', disabled: disabled || hasInvalid || !isModified || (modelChanged && modelDisabled), onClick: save }, saving ? t('saving') : t('save')))));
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
        'auxiliary-model/changed',
        'llm/adapters-updated',
        'llm/models-updated',
        'settings/document-updated',
        'credentials/record-updated',
        'credentials/reference-updated',
      ]) {
        listenSafely(ctx, eventName, () => { void catalog.load(); });
      }

      const api = {
        form, catalog,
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
    // 供单元测试直接验证内部纯函数与动态 inject 契约。
    exports.AutoReviewCard = AutoReviewCard;
    exports.createModelCatalog = createModelCatalog;
    exports.connectModelCatalog = connectModelCatalog;
    exports.normalizeDraft = normalizeDraft;
    exports.defaultDraft = defaultDraft;
    exports.routeKeyOf = routeKeyOf;
    exports.parseRouteKey = parseRouteKey;
    exports.buildSaveOps = buildSaveOps;
    exports.reviewPreference = reviewPreference;
    exports.buildModelOps = buildModelOps;
    exports.previewAuxiliary = previewAuxiliary;
    exports.sameDraft = sameDraft;
    exports.normalizeModelGroups = normalizeModelGroups;
    exports.filterModelGroups = filterModelGroups;
    exports.buildPickerItems = buildPickerItems;
    return module.exports;
  },
});
