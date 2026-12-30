window.__ModuleLoader__.load({
  id: '@zhiqiangme/dsh-session-defaults',
  factory(require) {
    const { createElement: h, useState, useSyncExternalStore } = require('react');
    const id = 'dsh-session-defaults';
    const pkg = '@zhiqiangme/' + id;
    const ns = 'settings.' + id;
    const zh = {
      team: '新会话开启智能体团队协作', teamHint: '保存到 DSH 原生设置，卸载插件后仍会保留。当前会话不变。',
      inherited: '当前使用插件默认值（开启）', pin: '写入原生设置', effort: '推理等级',
      new: '新会话（含子代理）', change: '切换模型时自动设置', target: '切换后的等级',
      fallback: '不支持目标等级时', highest: '最高可用等级', original: '保留 DSH 的选择',
      manual: '允许手动调整', manualHint: '关闭后，手动调档也会恢复到切换后的目标等级。',
      loading: '正在读取设置…', failed: '操作失败，请重试。', conflict: '设置已更改，请核对当前值后重试。',
      teamMissing: '当前 DSH 未提供团队默认设置。', saved: '已保存', saving: '正在保存…', auto: '修改后自动保存',
    };
    const en = {
      team: 'Enable Agent Teams for new sessions', teamHint: 'Saved in DSH, even after uninstall. Current sessions stay unchanged.',
      inherited: 'Using plugin default (on)', pin: 'Save in DSH', effort: 'Reasoning effort',
      new: 'New sessions (including subagents)', change: 'Set effort on model switch', target: 'After switching',
      fallback: 'If unavailable', highest: 'Highest available', original: 'Keep DSH selection',
      manual: 'Allow manual changes', manualHint: 'When off, manual changes also revert to the model switch target.',
      loading: 'Loading…', failed: 'Could not read or save settings. Try again.', conflict: 'Settings changed. Check the current value and try again.',
      teamMissing: 'Team defaults are unavailable in this version of DSH.', saved: 'Saved', saving: 'Saving…', auto: 'Changes save automatically',
    };
    const css = `
      .dsd-card{max-width:720px;margin:auto;font-size:14px;line-height:1.5}
      .dsd-card section{border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:14px;padding:6px 18px;margin:12px 0}
      .dsd-card .dsd-row,.dsd-card footer{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 0;flex-wrap:wrap}
      .dsd-card .dsd-row+.dsd-row{border-top:1px solid color-mix(in srgb,currentColor 9%,transparent)}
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

    function useForm(form) {
      return useSyncExternalStore(fn => form.subscribe(fn), () => form.getSnapshot());
    }

    function Card({ form, teamForm, t }) {
      const snap = useForm(form);
      const team = useForm(teamForm);
      const [busy, setBusy] = useState(false);
      const [notice, setNotice] = useState('auto');
      const disabled = busy || !snap.writable;
      const teamDisabled = busy || !team.writable;
      // value 包含 DSH 的 schema 默认值 false。只有用户显式保存过 false 才关闭插件的默认开启行为。
      const hasTeamChoice = typeof team.user?.defaultEnabled === 'boolean';
      const teamEnabled = hasTeamChoice ? team.user.defaultEnabled : true;

      async function change(key, value, target = form, revision = snap.revision) {
        setBusy(true);
        try {
          const ok = await target.mutate([{ op: 'set', path: [key], value }], revision);
          setNotice(ok ? 'saved' : 'conflict');
        } catch { setNotice('failed'); }
        finally { setBusy(false); }
      }
      const saveTeam = value => change('defaultEnabled', value, teamForm, team.revision);
      // label 会把整行点击转发给开关，改用普通容器并单独提供无障碍名称和说明。
      const toggleRow = (title, checked, save, hint, locked = disabled) => h('div', { className: 'dsd-row' },
        h('span', null, t(title), hint && h('small', null, t(hint))),
        h('input', { type: 'checkbox', role: 'switch', checked, disabled: locked,
          'aria-label': t(title), 'aria-description': hint && t(hint),
          onChange: event => save(event.target.checked) }));
      const values = snap.value;
      const selectRow = (title, key, options, parse = String) => h('label', { className: 'dsd-row' },
        h('span', null, t(title)),
        h('select', {
          value: String(values[key]), disabled, onChange: event => change(key, parse(event.target.value)),
        }, options.map(([value, label]) => h('option', { key: value, value }, label))));
      const levels = [['max', 'Max'], ['xhigh', 'XHigh'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['minimal', 'Minimal']];
      return h('div', { className: 'dsd-card' }, h('style', null, css),
        h('section', null,
          team.status !== 'ready' ? h('p', null, t(team.status === 'loading' ? 'loading' : 'teamMissing'))
            : toggleRow('team', teamEnabled, saveTeam, 'teamHint', teamDisabled),
          team.status === 'ready' && !hasTeamChoice && h('footer', null, t('inherited'),
            h('button', { type: 'button', disabled: teamDisabled, onClick: () => saveTeam(true) }, t('pin')))),
        h('strong', null, t('effort')),
        snap.status !== 'ready' ? h('p', null, t(['error', 'unavailable'].includes(snap.status) ? 'failed' : 'loading'))
          : h('section', null,
            selectRow('new', 'newEffort', [...levels, ['default', t('original')]]),
            toggleRow('change', values.onSwitch, value => change('onSwitch', value)),
            values.onSwitch && selectRow('target', 'switchEffort', levels),
            values.onSwitch && toggleRow('manual', values.allowManual, value => change('allowManual', value), 'manualHint'),
            selectRow('fallback', 'highestFallback', [['true', t('highest')], ['false', t('original')]], v => v === 'true')),
        h('footer', { role: ['failed', 'conflict'].includes(notice) ? 'alert' : 'status' }, t(busy ? 'saving' : notice)));
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(ns, { zh, en }), 'session defaults locale');
      const form = ctx.configForms.get(id);
      const teamForm = ctx.configForms.get('agent-team');
      const t = ctx.locale.bind(ns);
      for (const [name, key] of [['plugins.bundle.config', pkg], ['plugins.row.config', pkg + '#' + id]]) {
        ctx.slots.inject(name, () => ctx.slots.register({
          name, key, locale: ns, priority: 30, inject: () => ({ form, teamForm, t }),
        }, Card));
      }
    }
    return { name: id + '-client', inject: ['slots', 'locale', 'configForms'], apply };
  },
});
