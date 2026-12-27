Adds session defaults and review policies to the built-in DSH Auto review plugin.

- **Default new sessions to Auto review** applies only to new, blank main sessions. Resumed, forked, side and subagent sessions keep their permissions.
- **Reviewer status and test** shows the current selection and last review in General. Test connectivity and JSON output here. Change the model and reasoning effort in Plugins → Auto review.
- **Review policy** lets you limit reviews to sensitive operations and request Simplified Chinese denial explanations. Model selection, preparation and streaming share a 60-second timeout per attempt and one retry by default (0–10 retries). Where DSH permits user input, you can use the native approval card to reject the call or allow it once.

[Full documentation](https://github.com/zhiqiangme/dsh-plugins/tree/main/dsh-auto-review#readme)
