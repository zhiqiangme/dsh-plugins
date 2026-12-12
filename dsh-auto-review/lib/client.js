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

    const DEFAULTS = Object.freeze({
      defaultAutoReview: true,
      provider: '',
      model: '',
      reasoningEffort: '',
      scope: 'all',
      reviewInternet: true,
      reviewMcp: true,
      chineseReason: true,
      onBlock: 'ask',
      reviewTimeoutMs: 10_000,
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
.dsm-ar-card{min-width:0;border:1px solid var(--dsm-ar-line);border-radius:12px;background:var(--dsm-ar-surface)}
.dsm-ar-card *,.dsm-ar-picker-menu *{box-sizing:border-box}
.dsm-ar-head{padding:18px 20px 14px}
.dsm-ar-title{color:var(--dsm-ar-text);font-size:16px;font-weight:600;line-height:1.4}
.dsm-ar-desc{margin:4px 0 0;color:var(--dsm-ar-muted);font-size:12px;line-height:1.5}
.dsm-ar-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.dsm-ar-chip{appearance:none;display:inline-flex;align-items:center;gap:6px;padding:1px 9px;border:0;border-radius:999px;background:var(--dsm-ar-hover);color:var(--dsm-ar-muted);font:inherit;font-size:12px;line-height:20px;cursor:pointer;transition:color .15s ease,background-color .15s ease}
.dsm-ar-chip:hover{color:var(--dsm-ar-text);background:var(--dsm-ar-hover-strong)}
.dsm-ar-chip b{color:var(--dsm-ar-text);font-weight:500}
.dsm-ar-chip-dot{flex:none;width:6px;height:6px;border-radius:50%;color:var(--dsm-ar-faint);background:currentColor}
.dsm-ar-chip[data-tone=ok] .dsm-ar-chip-dot{color:var(--dsm-ar-ok)}
.dsm-ar-chip[data-tone=warn] .dsm-ar-chip-dot{color:var(--dsm-ar-warn)}
.dsm-ar-chip[data-tone=error] .dsm-ar-chip-dot{color:var(--dsm-ar-error)}
.dsm-ar-new{color:var(--dsm-ar-accent)}
.dsm-ar-tabs{display:flex;gap:2px;padding:0 10px;box-shadow:inset 0 -1px 0 var(--dsm-ar-line);overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
.dsm-ar-tab{appearance:none;position:relative;flex:none;display:inline-flex;align-items:center;gap:6px;padding:8px 10px 9px;border:0;background:transparent;color:var(--dsm-ar-muted);font:inherit;font-weight:500;white-space:nowrap;cursor:pointer;transition:color .15s ease}
.dsm-ar-tab:hover,.dsm-ar-tab[aria-selected=true]{color:var(--dsm-ar-text)}
.dsm-ar-tab[aria-selected=true]::after{content:"";position:absolute;left:10px;right:10px;bottom:0;height:2px;border-radius:2px;background:var(--dsm-ar-text)}
.dsm-ar-tab:focus-visible{outline:2px solid var(--dsm-ar-accent);outline-offset:-2px}
.dsm-ar-chip:focus-visible,.dsm-ar-btn:focus-visible,.dsm-ar-switch:focus-visible,.dsm-ar-seg-btn:focus-visible,.dsm-ar-picker-trigger:focus-visible{outline:2px solid var(--dsm-ar-accent);outline-offset:2px}
.dsm-ar-mark{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsm-ar-warn)}
.dsm-ar-mark[data-tone=accent]{background:var(--dsm-ar-accent)}
.dsm-ar-panel{min-width:0;padding:16px 20px 20px}
.dsm-ar-section+.dsm-ar-section{margin-top:18px;border-top:1px solid var(--dsm-ar-line);padding-top:16px}
.dsm-ar-section-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.dsm-ar-section-title{color:var(--dsm-ar-text);font-size:14px;font-weight:600;line-height:1.5}
.dsm-ar-row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
.dsm-ar-row-text{flex:1;min-width:200px}
.dsm-ar-setting-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid var(--dsm-ar-line-soft)}
.dsm-ar-setting-row:first-of-type{padding-top:8px}
.dsm-ar-setting-row:last-child{border-bottom:0;padding-bottom:0}
.dsm-ar-setting-row.is-toggle{cursor:pointer}
.dsm-ar-setting-row.is-disabled{opacity:.55;cursor:not-allowed}
.dsm-ar-setting-copy{display:flex;flex-direction:column;gap:2px;flex:1;min-width:200px}
.dsm-ar-setting-title{color:var(--dsm-ar-text);font-size:13px;font-weight:500;line-height:1.45}
.dsm-ar-setting-hint{color:var(--dsm-ar-faint);font-size:12px;line-height:1.55}
.dsm-ar-setting-control{flex:none;display:flex;align-items:center}
.dsm-ar-subrows{margin:10px 0 0;padding:2px 12px;border-radius:10px;border:1px solid var(--dsm-ar-line-soft);background:color-mix(in srgb,var(--dsm-ar-base) 55%,transparent);transition:opacity .15s ease}
.dsm-ar-subrows[data-disabled=true]{opacity:.52}
.dsm-ar-subrows .dsm-ar-setting-row{padding:10px 0}
.dsm-ar-subrows .dsm-ar-setting-row:last-child{padding-bottom:10px}
.dsm-ar-field{display:grid;gap:6px;margin-top:12px}
.dsm-ar-label{color:var(--dsm-ar-text);font-size:13px;font-weight:500}
.dsm-ar-input{width:100%;max-width:520px;font:inherit;font-size:13px;border-radius:8px;border:1px solid var(--dsm-ar-line);background:var(--dsm-ar-base);color:var(--dsm-ar-text);padding:7px 11px;min-height:36px;transition:border-color .15s,box-shadow .15s}
.dsm-ar-input:hover:not(:disabled){border-color:var(--dsm-ar-line-strong)}
.dsm-ar-input:focus{outline:none;border-color:var(--dsm-ar-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsm-ar-accent) 22%,transparent)}
.dsm-ar-input:disabled{opacity:.55;cursor:not-allowed}
.dsm-ar-num-wrap{display:inline-flex;align-items:center;gap:4px;min-height:34px;padding:0 10px;border-radius:8px;border:1px solid var(--dsm-ar-line);background:var(--dsm-ar-base);transition:border-color .15s,box-shadow .15s}
.dsm-ar-num-wrap:hover:not([data-disabled=true]){border-color:var(--dsm-ar-line-strong)}
.dsm-ar-num-wrap:focus-within{border-color:var(--dsm-ar-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsm-ar-accent) 22%,transparent)}
.dsm-ar-num-wrap[data-disabled=true]{opacity:.55;cursor:not-allowed}
.dsm-ar-num-input{width:84px;border:0;background:transparent;color:var(--dsm-ar-text);font:inherit;font-size:13px;text-align:right;font-variant-numeric:tabular-nums;padding:5px 0;outline:none;appearance:textfield;-moz-appearance:textfield}
.dsm-ar-num-input::-webkit-inner-spin-button,.dsm-ar-num-input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.dsm-ar-num-input:disabled{cursor:not-allowed}
.dsm-ar-num-unit{color:var(--dsm-ar-faint);font-size:12px;user-select:none}
.dsm-ar-select-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dsm-ar-select-row .dsm-ar-picker{flex:1;min-width:240px;max-width:520px}
.dsm-ar-select-row .dsm-ar-btn-refresh{min-height:36px;padding:0 12px}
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
.dsm-ar-check{display:flex;align-items:center;gap:8px;color:var(--dsm-ar-text);font-size:13px;cursor:pointer}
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
@media(max-width:640px){.dsm-ar-head,.dsm-ar-panel,.dsm-ar-foot{padding-left:14px;padding-right:14px}.dsm-ar-setting-row{flex-wrap:wrap}}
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
      description: '为 DSH 内置「自动审查」图形化切换审查模型、设为新会话默认模式，并支持敏感过滤与拒绝询问。',
      summary: '图形化配置自动审查模型，并将新会话默认模式设为自动审查。',
      tabModel: '模型与默认模式',
      tabPolicy: '审查策略与拦截',
      tabPlugin: '插件更新',
      chipAutoReady: '内置自动审查已就绪',
      chipAutoMissing: '内置自动审查未启用',
      chipDefaultOn: '新会话默认：自动审查',
      chipDefaultOff: '新会话默认：沿用 DSH 设置',
      chipModelFollow: '审查模型：跟随主模型',
      chipModelCustom: '审查模型：{model}',
      defaultSectionTitle: '新会话默认权限模式',
      defaultSwitchLabel: '新建主会话默认使用「自动审查」',
      defaultSwitchHint: '开启后，新建的空白主会话会自动切为自动审查（auto）；不影响恢复的历史会话、Fork 会话、侧边对话或子代理。',
      defaultAutoMissingHint: '未检测到内置「自动审查」（@deepseek-ai/dsh-experimental-auto-review）处于启用状态；启用前新建会话将安全回退到 DSH 原默认模式（{fallback}）。',
      defaultFallbackNote: '宿主原默认权限：{fallback}（仅在关闭本开关或内置自动审查停用时生效）。',
      modelSectionTitle: '自动审查模型',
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
      modelHint: '默认跟随当前会话正在使用的主模型；指定后仅影响自动审查请求，不影响主对话与子代理。不内置也不下载本地小模型。',
      effortLabel: '思考强度（可选）',
      effortDefault: '跟随目标模型默认',
      effortDefaultShort: '模型默认',
      effortHint: '对支持思考强度的审查模型，可调低思考档位以加快审查速度、节省费用。',
      refreshModels: '刷新列表',
      refreshingModels: '刷新中…',
      modelsLoading: '正在加载 DSH 模型目录…',
      modelsError: '无法读取可用模型列表：{reason}',
      modelsPartial: '部分提供商暂不可用，模型列表可能不完整。',
      modelsEmpty: '当前没有可用的已配置模型，请先在「设置 → 模型」中配置提供商。',
      testBtn: '测试审查模型',
      testingBtn: '测试中…',
      testHint: '使用当前页面所选模型（无需先保存）发送一次最小无害测试，验证连通性、耗时与 DSH 严格 JSON 协议兼容性。',
      testOk: '测试通过：{provider} / {model}（{ms} ms）→ {decision}',
      testFailed: '测试失败（{provider} / {model}，{ms} ms）：{reason}',
      testFailedNoRoute: '测试失败：{reason}',
      lastReviewTitle: '最近一次自动审查',
      lastReviewLine: '{time} · {route} · {outcome} · {ms} ms',
      lastReviewNone: '本次运行尚未记录到自动审查调用。',
      outcomeAllow: '放行',
      outcomeDeny: '拒绝',
      outcomeSkipped: '范围过滤直接放行',
      outcomeTimeout: '超时',
      outcomeError: '出错',
      outcomeAborted: '已中止',
      outcomeInvalid: '输出未通过协议校验',
      scopeSectionTitle: '审查范围',
      scopeLabel: '需要送往审查模型的工具调用',
      scopeAll: '所有工具调用（DSH 原生默认）',
      scopeAllShort: '所有工具调用',
      scopeSensitive: '仅敏感操作（跳过项目内普通读写）',
      scopeSensitiveShort: '仅敏感操作',
      scopeHint: '「仅敏感操作」跳过项目内普通文件读写和部分只读查询。命令执行、项目外访问、配置文件写入、工作流、代理控制和未知工具仍会送审。联网与 MCP 调用由下方开关控制。',
      reviewInternet: '审查联网访问（web_search / web_fetch / research）',
      reviewInternetHint: '在「仅敏感操作」模式下，控制联网搜索与网页抓取工具是否送审。',
      reviewMcp: '审查 MCP 工具调用与资源读取（mcp__*）',
      reviewMcpHint: '在「仅敏感操作」模式下，控制外部 MCP 工具与资源读取是否送审。',
      reasonSectionTitle: '拒绝原因与拦截交互',
      chineseReason: '要求拒绝原因使用简体中文说明',
      chineseReasonHint: '在自动审查策略后追加简短中文要求：每次拒绝都须说明本次操作会做什么以及为何拒绝。',
      onBlockLabel: '审查拒绝或失败时的处理',
      onBlockAsk: '弹出选择卡片：维持拒绝（推荐）或放行一次（默认）',
      onBlockAskShort: '弹出选择卡片',
      onBlockDeny: '沿用 DSH 原有行为',
      onBlockDenyShort: '沿用 DSH 原有',
      onBlockHint: '审查模型拒绝、报错或超时时，在卡片里展示工具名、完整命令、参数与原因由你决定；跳过、取消或无交互通道时一律维持拒绝。',
      timeoutLabel: '审查超时保护',
      timeoutUnit: 'ms',
      timeoutHint: '默认等待 10 秒（10000 毫秒）。超时后自动中止审查请求。设为 0 表示不限时。',
      statusClean: '设置与已保存内容一致（保存后即时生效，无需重启 DSH）',
      statusDirty: '有未保存的更改',
      statusReadOnly: '当前配置为只读，无法保存。',
      statusLoading: '正在读取插件配置…',
      statusLoadError: '读取插件配置失败，请重新打开插件页。',
      savedOk: '已保存，修改已立即生效。',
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
      description: 'Configure a dedicated Auto review model in GUI, default new sessions to Auto review, and customize scope and block prompts.',
      summary: 'Pick a dedicated Auto review model and set Auto review as the default mode for new sessions.',
      tabModel: 'Model & default',
      tabPolicy: 'Policy & blocking',
      tabPlugin: 'Plugin update',
      chipAutoReady: 'Built-in Auto review active',
      chipAutoMissing: 'Built-in Auto review disabled',
      chipDefaultOn: 'New sessions: Auto review',
      chipDefaultOff: 'New sessions: DSH default',
      chipModelFollow: 'Reviewer: Follow main model',
      chipModelCustom: 'Reviewer: {model}',
      defaultSectionTitle: 'Default permission mode for new sessions',
      defaultSwitchLabel: 'Default newly created main sessions to Auto review',
      defaultSwitchHint: 'Automatically switches fresh blank main sessions to Auto review (auto). Resumed, forked, side, and subagent sessions are untouched.',
      defaultAutoMissingHint: 'Built-in Auto review (@deepseek-ai/dsh-experimental-auto-review) is not active; new sessions safely fall back to DSH default ({fallback}).',
      defaultFallbackNote: 'Host fallback default preset: {fallback}.',
      modelSectionTitle: 'Auto review model',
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
      modelHint: 'Follows the active main model by default. Selecting a model only affects Auto review requests; no local model is bundled or downloaded.',
      effortLabel: 'Reasoning effort (optional)',
      effortDefault: 'Model default',
      effortDefaultShort: 'Default',
      effortHint: 'Lower the reasoning effort on reasoning-capable models for faster, cheaper reviews.',
      refreshModels: 'Refresh list',
      refreshingModels: 'Refreshing…',
      modelsLoading: 'Loading DSH model catalog…',
      modelsError: 'Could not load available models: {reason}',
      modelsPartial: 'Some providers are unavailable; the list may be incomplete.',
      modelsEmpty: 'No configured models are available. Configure a provider in Settings → Models first.',
      testBtn: 'Test reviewer model',
      testingBtn: 'Testing…',
      testHint: 'Runs a minimal benign dry-run review with the currently selected model (even before saving) to verify connectivity, latency, and strict DSH JSON protocol compliance.',
      testOk: 'Test passed: {provider} / {model} ({ms} ms) → {decision}',
      testFailed: 'Test failed ({provider} / {model}, {ms} ms): {reason}',
      testFailedNoRoute: 'Test failed: {reason}',
      lastReviewTitle: 'Latest Auto review',
      lastReviewLine: '{time} · {route} · {outcome} · {ms} ms',
      lastReviewNone: 'No Auto review calls recorded in this session yet.',
      outcomeAllow: 'allow',
      outcomeDeny: 'deny',
      outcomeSkipped: 'skipped by scope',
      outcomeTimeout: 'timed out',
      outcomeError: 'error',
      outcomeAborted: 'aborted',
      outcomeInvalid: 'invalid protocol output',
      scopeSectionTitle: 'Review scope',
      scopeLabel: 'Which tool calls are sent to the reviewer',
      scopeAll: 'All tool calls (DSH default)',
      scopeAllShort: 'All tool calls',
      scopeSensitive: 'Sensitive operations only (skip ordinary in-project reads/writes)',
      scopeSensitiveShort: 'Sensitive only',
      scopeHint: '"Sensitive operations only" skips ordinary in-project file operations and some read-only queries. Commands, external paths, configuration writes, workflows, agent controls and unknown tools still require review. The switches below control Internet and MCP calls.',
      reviewInternet: 'Review Internet access (web_search / web_fetch / research)',
      reviewInternetHint: 'Applies in Sensitive-only mode: controls whether web search and fetch calls are reviewed.',
      reviewMcp: 'Review MCP tool calls and resource reads (mcp__*)',
      reviewMcpHint: 'Applies in Sensitive-only mode: controls whether external MCP tools and resources are reviewed.',
      reasonSectionTitle: 'Denial reason & blocking',
      chineseReason: 'Require Simplified Chinese denial reasons',
      chineseReasonHint: 'Appends a concise Chinese instruction to the review policy so every denial explains what the call does and why it was blocked.',
      onBlockLabel: 'When review denies or fails',
      onBlockAsk: 'Ask me: keep denied (recommended) or allow once (default)',
      onBlockAskShort: 'Ask in card',
      onBlockDeny: 'Keep original DSH behaviour',
      onBlockDenyShort: 'DSH default',
      onBlockHint: 'Shows tool, full command, arguments, and reason so you can decide. Skipping, cancelling, or non-interactive runs always keep the denial.',
      timeoutLabel: 'Review timeout',
      timeoutUnit: 'ms',
      timeoutHint: 'Review requests time out after 10 seconds (10000 ms) by default. Set to 0 to disable the timeout.',
      statusClean: 'Settings match saved values (changes apply immediately)',
      statusDirty: 'Unsaved changes',
      statusReadOnly: 'Settings are read-only in this deployment.',
      statusLoading: 'Loading plugin settings…',
      statusLoadError: 'Could not read plugin settings. Reopen the plugin page.',
      savedOk: 'Saved. Changes apply immediately.',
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
        onBlock: rawOnBlock === 'deny' ? 'deny' : 'ask',
        reviewTimeoutMs: Number.isFinite(rawTimeout) && rawTimeout >= 0 ? Math.floor(rawTimeout) : DEFAULTS.reviewTimeoutMs,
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
          disabled,
          onClick: () => (open ? close(false) : openMenu()),
          onKeyDown: onTriggerKeyDown,
        },
        triggerContent,
        h('span', { className: 'dsm-ar-picker-chevron' }, h(ChevronIcon))),
        menuNode ? (usePortal ? ReactDOM.createPortal(menuNode, document.body) : menuNode) : null);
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
      const scopeOptions = [
        { value: 'all', label: t('scopeAllShort') },
        { value: 'sensitive', label: t('scopeSensitiveShort') },
      ];
      const onBlockOptions = [
        { value: 'ask', label: t('onBlockAskShort') },
        { value: 'deny', label: t('onBlockDenyShort') },
      ];

      const updateReady = update.version?.phase === 'ready'
        && update.version.updateAvailable
        && update.operation?.state !== 'succeeded';
      const autoAvailable = hostStatus?.autoAvailable;
      const fallbackPreset = hostStatus?.hostDefaultPreset || 'workspace-write';
      const lastReview = hostStatus?.lastReview;
      const footerVisible = tab !== 'plugin' || dirty;
      const isModified = !sameDraft(draft, formSnapshot.value);
      const isDefault = sameDraft(draft, defaultDraft(formSnapshot.base));
      const footerStatus = saveNotice
        ?? (!writable ? { tone: 'error', text: t('statusReadOnly') }
          : isModified ? { tone: 'warn', text: t('statusDirty') }
            : { tone: 'idle', text: t('statusClean') });

      const modelPanel = h('div', {
        key: 'panel-model', className: 'dsm-ar-panel', role: 'tabpanel', hidden: tab !== 'model',
      },
      h('div', { className: 'dsm-ar-section' },
        h('div', { className: 'dsm-ar-row' },
          h('div', { className: 'dsm-ar-row-text' },
            h('div', { className: 'dsm-ar-section-title' }, t('defaultSectionTitle')),
            h('p', { className: 'dsm-ar-hint' }, t('defaultSwitchHint'))),
          h('label', { className: 'dsm-ar-check', htmlFor: 'dsm-ar-default-auto' },
            h('input', {
              id: 'dsm-ar-default-auto', type: 'checkbox', role: 'switch', className: 'dsm-ar-switch',
              checked: draft.defaultAutoReview, disabled,
              onChange: (event) => edit({ defaultAutoReview: event.target.checked }),
            }),
            h('span', null, t('defaultSwitchLabel')))),
        autoAvailable === false
          ? h('p', { className: 'dsm-ar-notice dsm-ar-notice-warn', role: 'status' }, t('defaultAutoMissingHint', { fallback: fallbackPreset }))
          : h('p', { className: 'dsm-ar-line' }, t('defaultFallbackNote', { fallback: fallbackPreset }))),

      h('div', { className: 'dsm-ar-section' },
        h('div', { className: 'dsm-ar-section-title' }, t('modelSectionTitle')),
        h('div', { className: 'dsm-ar-field' },
          h('label', { className: 'dsm-ar-label', htmlFor: 'dsm-ar-model' }, t('modelLabel')),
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
              type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small dsm-ar-btn-refresh',
              disabled: catalog.status === 'loading' || saving,
              onClick: () => { void api.catalog.load(); },
            }, catalog.status === 'loading' ? t('refreshingModels') : t('refreshModels'))),
          h('p', { className: 'dsm-ar-hint' }, t('modelHint'))),

        selectedRouteKey && efforts.length > 0
          ? h('div', { className: 'dsm-ar-setting-row', style: { marginTop: '8px', borderTop: '1px solid var(--dsm-ar-line-soft)', borderBottom: 0 } },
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

        catalog.status === 'loading' ? h('p', { className: 'dsm-ar-line', role: 'status' }, t('modelsLoading')) : null,
        catalog.status === 'error' ? h('p', { className: 'dsm-ar-notice dsm-ar-notice-error', role: 'alert' }, t('modelsError', { reason: catalog.error || '' })) : null,
        catalog.failures.length > 0 ? h('p', { className: 'dsm-ar-line' }, t('modelsPartial')) : null,
        catalog.status === 'ready' && catalog.groups.length === 0 ? h('p', { className: 'dsm-ar-line' }, t('modelsEmpty')) : null,

        h('div', { className: 'dsm-ar-toolbar' },
          h('button', {
            type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small',
            disabled: testing, onClick: runTest,
          }, testing ? t('testingBtn') : t('testBtn'))),
        h('p', { className: 'dsm-ar-hint' }, t('testHint')),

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
        h('div', { className: 'dsm-ar-section-title' }, t('lastReviewTitle')),
        lastReview
          ? h('p', { className: 'dsm-ar-line' },
            t('lastReviewLine', {
              time: new Date(lastReview.at).toLocaleTimeString(),
              route: `${lastReview.provider} / ${lastReview.model}${lastReview.reasoningEffort ? ` (${lastReview.reasoningEffort})` : ''}`,
              outcome: formatOutcome(lastReview.outcome, t),
              ms: lastReview.elapsedMs ?? 0,
            }))
          : h('p', { className: 'dsm-ar-line' }, t('lastReviewNone'))));

      const policyPanel = h('div', {
        key: 'panel-policy', className: 'dsm-ar-panel', role: 'tabpanel', hidden: tab !== 'policy',
      },
      h('div', { className: 'dsm-ar-section' },
        h('div', { className: 'dsm-ar-section-title' }, t('scopeSectionTitle')),
        h('div', { className: 'dsm-ar-setting-row', style: { borderBottom: 0 } },
          h('div', { className: 'dsm-ar-setting-copy' },
            h('span', { className: 'dsm-ar-setting-title' }, t('scopeLabel')),
            h('span', { className: 'dsm-ar-setting-hint' }, t('scopeHint'))),
          h('div', { className: 'dsm-ar-setting-control' },
            h(SegmentedChoice, {
              id: 'dsm-ar-scope',
              label: t('scopeLabel'),
              value: draft.scope,
              options: scopeOptions,
              disabled,
              onChange: (nextScope) => edit({ scope: nextScope }),
            }))),

        h('div', { className: 'dsm-ar-subrows', 'data-disabled': draft.scope !== 'sensitive' ? 'true' : undefined },
          h('label', {
            className: `dsm-ar-setting-row is-toggle${disabled || draft.scope !== 'sensitive' ? ' is-disabled' : ''}`,
            htmlFor: 'dsm-ar-internet',
          },
          h('span', { className: 'dsm-ar-setting-copy' },
            h('span', { className: 'dsm-ar-setting-title' }, t('reviewInternet')),
            h('span', { className: 'dsm-ar-setting-hint' }, t('reviewInternetHint'))),
          h('span', { className: 'dsm-ar-setting-control' },
            h('input', {
              id: 'dsm-ar-internet', type: 'checkbox', role: 'switch', className: 'dsm-ar-switch',
              checked: draft.reviewInternet, disabled: disabled || draft.scope !== 'sensitive',
              onChange: (event) => edit({ reviewInternet: event.target.checked }),
            }))),

          h('label', {
            className: `dsm-ar-setting-row is-toggle${disabled || draft.scope !== 'sensitive' ? ' is-disabled' : ''}`,
            htmlFor: 'dsm-ar-mcp',
          },
          h('span', { className: 'dsm-ar-setting-copy' },
            h('span', { className: 'dsm-ar-setting-title' }, t('reviewMcp')),
            h('span', { className: 'dsm-ar-setting-hint' }, t('reviewMcpHint'))),
          h('span', { className: 'dsm-ar-setting-control' },
            h('input', {
              id: 'dsm-ar-mcp', type: 'checkbox', role: 'switch', className: 'dsm-ar-switch',
              checked: draft.reviewMcp, disabled: disabled || draft.scope !== 'sensitive',
              onChange: (event) => edit({ reviewMcp: event.target.checked }),
            }))))),

      h('div', { className: 'dsm-ar-section' },
        h('div', { className: 'dsm-ar-section-title' }, t('reasonSectionTitle')),
        h('label', { className: `dsm-ar-setting-row is-toggle${disabled ? ' is-disabled' : ''}`, htmlFor: 'dsm-ar-zh-reason' },
          h('span', { className: 'dsm-ar-setting-copy' },
            h('span', { className: 'dsm-ar-setting-title' }, t('chineseReason')),
            h('span', { className: 'dsm-ar-setting-hint' }, t('chineseReasonHint'))),
          h('span', { className: 'dsm-ar-setting-control' },
            h('input', {
              id: 'dsm-ar-zh-reason', type: 'checkbox', role: 'switch', className: 'dsm-ar-switch',
              checked: draft.chineseReason, disabled,
              onChange: (event) => edit({ chineseReason: event.target.checked }),
            }))),

        h('div', { className: 'dsm-ar-setting-row' },
          h('div', { className: 'dsm-ar-setting-copy' },
            h('span', { className: 'dsm-ar-setting-title' }, t('onBlockLabel')),
            h('span', { className: 'dsm-ar-setting-hint' }, t('onBlockHint'))),
          h('div', { className: 'dsm-ar-setting-control' },
            h(SegmentedChoice, {
              id: 'dsm-ar-on-block',
              label: t('onBlockLabel'),
              value: draft.onBlock,
              options: onBlockOptions,
              disabled,
              onChange: (nextOnBlock) => edit({ onBlock: nextOnBlock }),
            }))),

        h('div', { className: 'dsm-ar-setting-row' },
          h('label', { className: 'dsm-ar-setting-copy', htmlFor: 'dsm-ar-timeout' },
            h('span', { className: 'dsm-ar-setting-title' }, t('timeoutLabel')),
            h('span', { className: 'dsm-ar-setting-hint' }, t('timeoutHint'))),
          h('div', { className: 'dsm-ar-setting-control' },
            h('div', { className: 'dsm-ar-num-wrap', 'data-disabled': disabled ? 'true' : undefined },
              h('input', {
                id: 'dsm-ar-timeout', className: 'dsm-ar-num-input', type: 'number',
                min: 0, step: 1000, value: draft.reviewTimeoutMs === '' ? '' : String(draft.reviewTimeoutMs), disabled,
                onChange: (event) => {
                  const raw = event.target.value;
                  if (raw === '') {
                    edit({ reviewTimeoutMs: '' });
                    return;
                  }
                  const parsed = Number(raw);
                  edit({ reviewTimeoutMs: Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0 });
                },
              }),
              h('span', { className: 'dsm-ar-num-unit', 'aria-hidden': true }, t('timeoutUnit')))))));

      const pluginPanel = h('div', {
        key: 'panel-plugin', className: 'dsm-ar-panel', role: 'tabpanel', hidden: tab !== 'plugin',
      }, ...renderUpdatePanel(update, updateNotice, updateActions, t));

      const modelChipText = draft.provider && draft.model
        ? t('chipModelCustom', { model: `${draft.provider} / ${draft.model}` })
        : t('chipModelFollow');

      return h('section', { className: 'dsm-ar-card', ref: attachCard },
        h('header', { className: 'dsm-ar-head' },
          h('div', { className: 'dsm-ar-title' }, t('title')),
          h('p', { className: 'dsm-ar-desc' }, t('description')),
          h('div', { className: 'dsm-ar-chips' },
            autoAvailable !== undefined
              ? h('button', {
                type: 'button', className: 'dsm-ar-chip',
                'data-tone': autoAvailable ? 'ok' : 'warn', onClick: () => setTab('model'),
              },
              h('span', { className: 'dsm-ar-chip-dot', 'aria-hidden': true }),
              autoAvailable ? t('chipAutoReady') : t('chipAutoMissing'))
              : null,
            h('button', {
              type: 'button', className: 'dsm-ar-chip',
              'data-tone': draft.defaultAutoReview ? 'ok' : undefined, onClick: () => setTab('model'),
            },
            h('span', { className: 'dsm-ar-chip-dot', 'aria-hidden': true }),
            draft.defaultAutoReview ? t('chipDefaultOn') : t('chipDefaultOff')),
            h('button', {
              type: 'button', className: 'dsm-ar-chip',
              'data-tone': draft.provider && draft.model ? 'ok' : undefined, onClick: () => setTab('model'),
            },
            h('span', { className: 'dsm-ar-chip-dot', 'aria-hidden': true }),
            modelChipText),
            h('button', { type: 'button', className: 'dsm-ar-chip', onClick: () => setTab('plugin') },
              update.version?.currentVersion ? `v${update.version.currentVersion}` : t('tabPlugin'),
              updateReady ? h('span', { className: 'dsm-ar-new' }, ` · ${t('updateAvailable')}`) : null))),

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

        modelPanel,
        policyPanel,
        pluginPanel,

        footerVisible
          ? h('div', { className: 'dsm-ar-foot' },
            h('p', { className: 'dsm-ar-status', role: 'status', 'aria-live': 'polite', 'data-tone': footerStatus.tone }, footerStatus.text),
            h('div', { className: 'dsm-ar-actions' },
              h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: disabled || isDefault, onClick: reset }, t('resetDefaults')),
              h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small', disabled: saving || !isModified, onClick: reload }, t('reload')),
              h('button', { type: 'button', className: 'dsm-ar-btn dsm-ar-btn-small dsm-ar-btn-primary', disabled: disabled || !isModified, onClick: save }, saving ? t('saving') : t('save'))))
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
