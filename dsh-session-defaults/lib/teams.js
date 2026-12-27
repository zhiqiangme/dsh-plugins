const findTeam = editor => editor.entries().find(row =>
  row.options.id === 'agent-team' && row.options.name === '@deepseek-ai/dsh-agent-team');

function readDefault(entry) {
  const value = entry.options.config?.defaultEnabled;
  return typeof value === 'boolean' ? value : null;
}

export function installTeams(ctx) {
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
