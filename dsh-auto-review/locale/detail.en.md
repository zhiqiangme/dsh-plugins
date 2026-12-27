Adds session defaults and review policies to the built-in DSH Auto review plugin.

- **Default new sessions to Auto review** applies only to new, blank main sessions. Resumed, forked, side and subagent sessions keep their permissions.
- **Reviewer status and test** shows the current selection and last review in General. Test connectivity and JSON output here. Change the model and reasoning effort in Plugins → Auto review.
- **Review policy** lets you limit reviews to sensitive operations and request Simplified Chinese denial explanations. Each attempt has a 60-second timeout by default, and failed reviews automatically retry once by default (configurable from 0 to 10 retries). By default, a denial or failed review follows DSH defaults; you can also switch to a prompt asking whether to keep the denial or allow the call once.

[Full documentation](https://github.com/zhiqiangme/dsh-plugins/tree/main/dsh-auto-review#readme)
