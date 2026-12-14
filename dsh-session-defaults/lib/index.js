import z from '@deepseek-ai/schemastery';
import { installEffort } from './effort.js';
import { installTeams } from './teams.js';

export const name = 'dsh-session-defaults';
export const inject = [];
export const Config = z.object({
  newEffort: z.string().default('max').volatile(),
  onSwitch: z.boolean().default(true).volatile(),
  switchEffort: z.string().default('max').volatile(),
  highestFallback: z.boolean().default(true).volatile(),
  allowManual: z.boolean().default(true).volatile(),
});

export function apply(ctx, config) {
  ctx.inject(['settings'], child => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'session defaults form');
  });
  installTeams(ctx);
  ctx.inject(['agents', 'llm'], child => installEffort(child, config));
}
