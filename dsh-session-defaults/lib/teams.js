const path = '/plugins/dsh-session-defaults/team';
const findTeam = editor => editor.entries().find(row =>
  row.options.id === 'agent-team' && row.options.name === '@deepseek-ai/dsh-agent-team');

function readDefault(entry) {
  const value = entry.options.config?.defaultEnabled;
  return typeof value === 'boolean' ? value : null;
}

// 原生 defaultEnabled 不是 volatile 字段，不能用 settings.mutate 修改。
// 只提供单个布尔字段的读写，配置合并、校验、锁和回滚都交给 DSH。
export function teamHandler(editor) {
  return async (req, res, peer) => {
    const send = (code, body = {}) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (!peer || peer.signal?.aborted) return send(401);
    try {
      const entry = findTeam(editor);
      if (!entry?.fiber) return send(503);
      if (req.method === 'GET') return send(200, { enabled: readDefault(entry) });
      if (req.method !== 'POST') return send(405);
      const value = req.headers['x-dsh-team-default'];
      const expected = req.headers['x-dsh-team-previous'];
      if (!['true', 'false'].includes(value)) return send(400);
      const conflict = new Error('team default changed');
      try {
        await editor.edit(entry, current => {
          if (String(current.defaultEnabled ?? null) !== expected) throw conflict;
          return { ...current, defaultEnabled: value === 'true' };
        });
      } catch (error) {
        if (error === conflict) return send(409);
        throw error;
      }
      return send(200, { enabled: value === 'true' });
    } catch {
      return send(500);
    }
  };
}

export function installTeams(ctx) {
  ctx.inject(['configEditor', 'webServer'], child => {
    child.effect(() => child.webServer.register({
      kind: 'exact', path, auth: 'required', handler: teamHandler(child.configEditor),
    }), 'session defaults team settings');
  });

  // 首次安装不主动改写用户配置。没有显式默认值时用原生 API 开启，
  // 一旦用户保存过 true 或 false，完全交还内置团队服务处理。
  ctx.inject(['agentTeams', 'configEditor'], child => {
    child.on('agent/created', async ({ agent, source, signal }) => {
      const session = agent.session;
      if (source !== 'startup' || session.header.origin || session.header.isSeeded) return;
      try {
        const entry = findTeam(child.configEditor);
        if (!entry || readDefault(entry) !== null || child.agentTeams.isEnabled(agent)) return;
        if (session.snapshotEvents().some(event => event.type === 'team/mode')) return;
        await child.agentTeams.setEnabled(agent, true, signal);
      } catch (error) {
        if (!signal?.aborted) child.logger.warn('未能开启智能体团队协作', error);
      }
    }, { global: true });
  });
}
