Enhances DSH built-in Auto review with native auxiliary model settings and session defaults.

- **Auto review model** shares the built-in DSH task setting. Follow the session model (default), use the shared auxiliary model, or choose a provider and model. You can set reasoning effort and test before saving. Legacy plugin settings never override the DSH selection.
- **Default new sessions to Auto review**: Automatically sets newly created main sessions to `auto` when the built-in Auto review plugin is active, without touching resumed, forked, side, or subagent sessions.
- **Review policy** lets you limit reviews to sensitive operations and request Simplified Chinese denial explanations. Each attempt has a 60-second timeout by default, and failed reviews automatically retry once by default (configurable from 0 to 10 retries). By default, a denial or failed review follows DSH defaults; you can also switch to a prompt asking whether to keep the denial or allow the call once.

[Full documentation](https://github.com/zhiqiangme/dsh-plugins/tree/main/dsh-auto-review#readme)
