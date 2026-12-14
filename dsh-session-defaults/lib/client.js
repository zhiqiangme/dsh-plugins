window.__ModuleLoader__.load({
  id: '@zhiqiangme/dsh-session-defaults',
  factory(require) {
    const { createElement: h, useState, useEffect, useSyncExternalStore } = require('react');
    const id = 'dsh-session-defaults';
    const pkg = '@zhiqiangme/' + id;
    const ns = 'settings.' + id;
    const zh = {
      team: '新会话开启智能体团队协作', teamHint: '保存到 DSH 原生设置，卸载插件后仍会保留。当前会话不变。',
      inherited: '当前使用插件默认值（开启）', pin: '写入原生设置', effort: '推理等级',
      new: '新会话', change: '切换模型时自动设置', target: '切换后的等级',
      fallback: '不支持目标等级时', highest: '最高可用等级', original: '保留 DSH 的选择',
      manual: '允许手动调整', manualHint: '关闭后，手动调档也会恢复到切换后的目标等级。',
      loading: '正在读取设置…', failed: '操作失败，请重新载入后重试。', conflict: '设置已在其他页面更改，请重新载入。',
      reload: '重新载入', saved: '已保存', saving: '正在保存…', auto: '修改后自动保存',
    };
    const en = {
      team: 'Enable Agent Teams for new sessions', teamHint: 'Saved in DSH, even after uninstall. Current sessions stay unchanged.',
      inherited: 'Using plugin default (on)', pin: 'Save in DSH', effort: 'Reasoning effort',
      new: 'New sessions', change: 'Set effort on model switch', target: 'After switching',
      fallback: 'If unavailable', highest: 'Highest available', original: 'Keep DSH selection',
      manual: 'Allow manual changes', manualHint: 'When off, manual changes also revert to the model switch target.',
      loading: 'Loading…', failed: 'Could not read or save settings. Reload and try again.', conflict: 'Settings changed elsewhere. Reload to continue.',
      reload: 'Reload', saved: 'Saved', saving: 'Saving…', auto: 'Changes save automatically',
    };
    const css = `
      .dsd-card{max-width:720px;margin:auto;font-size:14px;line-height:1.5}
      .dsd-card section{border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:14px;padding:6px 18px;margin:12px 0}
      .dsd-card label,.dsd-card footer{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 0;flex-wrap:wrap}
      .dsd-card label+label{border-top:1px solid color-mix(in srgb,currentColor 9%,transparent)}
      .dsd-card small{display:block;opacity:.7;font-size:12px;margin-top:4px}
      .dsd-card select,.dsd-card button{border:1px solid color-mix(in srgb,currentColor 19%,transparent);border-radius:8px;background:transparent;color:inherit;padding:6px 10px;font:inherit;cursor:pointer}
      .dsd-card option{color:CanvasText;background:Canvas}
      .dsd-card input{appearance:none;width:36px;height:21px;background:#858590;border-radius:20px;cursor:pointer;padding:3px;margin:0}
      .dsd-card input:checked{background:#3478e6}
      .dsd-card input:before{content:'';display:block;width:15px;height:15px;background:white;border-radius:50%}
      .dsd-card input:checked:before{transform:translateX(15px)}
      .dsd-card :disabled{opacity:.55;cursor:default}
      .dsd-card footer{font-size:12px;padding:6px 0 10px}
      .dsd-card [role=alert]{color:#d97736}
    `;

    async function teamRequest(enabled, previous) {
      const response = await fetch('/plugins/dsh-session-defaults/team', enabled === undefined
        ? { cache: 'no-store' }
        : { method: 'POST', headers: {
          'X-DSH-Team-Default': String(enabled), 'X-DSH-Team-Previous': String(previous),
        } });
      if (!response.ok) throw new Error(response.status === 409 ? 'conflict' : 'failed');
      return (await response.json()).enabled;
    }

    function Card({ form, t }) {
      const snap = useSyncExternalStore(fn => form.subscribe(fn), () => form.getSnapshot());
      const [team, setTeam] = useState();
      const [teamError, setTeamError] = useState('');
      const [reload, setReload] = useState(0);
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState('auto');
      useEffect(() => {
        let active = true;
        teamRequest().then(value => { if (active) setTeam(value); })
          .catch(() => { if (active) setTeamError('failed'); });
        return () => { active = false; };
      }, [reload]);

      const disabled = busy || !snap.writable;
      async function saveTeam(value) {
        setBusy(true);
        try {
          setTeam(await teamRequest(value, team));
          setNotice('saved');
        } catch (error) {
          setTeamError(error.message === 'conflict' ? 'conflict' : 'failed');
        } finally { setBusy(false); }
      }
      async function change(key, value) {
        setBusy(true);
        try {
          const ok = await form.mutate([{ op: 'set', path: [key], value }], snap.revision);
          setNotice(ok ? 'saved' : 'conflict');
        } catch { setNotice('failed'); }
        finally { setBusy(false); }
      }
      const row = (title, control, hint) => h('label', null,
        h('span', null, t(title), hint && h('small', null, t(hint))), control);
      const toggle = (checked, save) => h('input', { type: 'checkbox', role: 'switch', checked, disabled,
        onChange: event => save(event.target.checked) });
      const values = snap.value;
      const select = (key, options, parse = String) => h('select', {
        value: String(values[key]), disabled, onChange: event => change(key, parse(event.target.value)),
      }, options.map(([value, label]) => h('option', { key: value, value }, label)));
      const levels = [['max', 'Max'], ['xhigh', 'XHigh'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['minimal', 'Minimal']];
      return h('div', { className: 'dsd-card' }, h('style', null, css),
        h('section', null,
          teamError ? h('footer', { role: 'alert' }, t(teamError), h('button', { type: 'button',
            onClick: () => { setTeamError(''); setTeam(undefined); setReload(reload + 1); } }, t('reload')))
            : team === undefined ? h('p', null, t('loading'))
              : row('team', toggle(team ?? true, saveTeam), 'teamHint'),
          !teamError && team === null && h('footer', null, t('inherited'),
            h('button', { type: 'button', disabled, onClick: () => saveTeam(true) }, t('pin')))),
        h('strong', null, t('effort')),
        snap.status !== 'ready' ? h('p', null, t(['error', 'unavailable'].includes(snap.status) ? 'failed' : 'loading'))
          : h('section', null,
            row('new', select('newEffort', [...levels, ['default', t('original')]])),
            row('change', toggle(values.onSwitch, value => change('onSwitch', value))),
            values.onSwitch && row('target', select('switchEffort', levels)),
            values.onSwitch && row('manual', toggle(values.allowManual, value => change('allowManual', value)), 'manualHint'),
            row('fallback', select('highestFallback', [['true', t('highest')], ['false', t('original')]], v => v === 'true'))),
        h('footer', { role: ['failed', 'conflict'].includes(notice) ? 'alert' : 'status' }, t(busy ? 'saving' : notice)));
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(ns, { zh, en }), 'session defaults locale');
      const form = ctx.configForms.get(id);
      const t = ctx.locale.bind(ns);
      for (const [name, key] of [['plugins.bundle.config', pkg], ['plugins.row.config', pkg + '#' + id]]) {
        ctx.slots.inject(name, () => ctx.slots.register({
          name, key, locale: ns, priority: 30, inject: () => ({ form, t }),
        }, Card));
      }
    }
    return { name: id + '-client', inject: ['slots', 'locale', 'configForms'], apply };
  },
});
