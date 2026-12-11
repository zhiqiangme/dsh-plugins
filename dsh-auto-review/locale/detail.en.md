Enhances DSH built-in Auto review with GUI model routing and default-mode support.

- **Dedicated reviewer model**: Follows the session's main model by default; pick any configured provider/model (and optional reasoning effort) in the plugin card, with a one-click test button that validates both connectivity and DSH's strict JSON decision protocol.
- **Default new sessions to Auto review**: Automatically sets newly created main sessions to `auto` when the built-in Auto review plugin is active, without touching resumed, forked, side, or subagent sessions.
- **Policy controls**: Optional sensitive-operations-only scope filter, Simplified Chinese denial explanations, review timeout guard, and an interactive allow-once / keep-denied card when review blocks or fails.

[Full documentation](https://github.com/zhiqiangme/dsh-plugins/tree/main/dsh-auto-review#readme)
