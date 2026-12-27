# @zhiqiangme/dsh-auto-review

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）内置的「自动授权审查」（`@deepseek-ai/dsh-experimental-auto-review`）补充新会话默认权限、审查策略和模型测试。

## 功能概览

1. **新会话默认开启自动审查**
   - 打开 **插件 → 自动审查增强 → 常规设置**，可切换「新会话默认开启自动审查」。默认开启，新建主会话会自动切到 `auto` 模式。
   - 仅作用于真正新建的空白主会话：不改动恢复的历史会话（`resume`）、Fork 会话、侧边对话与子代理（父会话为 `auto` 时 DSH 原生会自动将 `auto + never` 继承给子代理）。
   - 内置「自动授权审查」未启用时，新会话沿用 DSH 默认权限。
2. **查看与测试当前审查模型**
   - 「常规设置」只读展示 DSH 的审查模型设置和最近一次审查记录。要更改模型或思考强度，请打开 **插件 → 自动授权审查 → 设置**。
   - 点击「测试模型」会向 DSH 选定的模型发送一次模拟审查请求，检查连通性、耗时和 JSON 格式。跟随会话主模型时，测试使用 DSH 默认主模型。跟随辅助模型时，测试使用 DSH 当前解析的辅助模型。
   - 无法读取内置任务时，插件不会改用其他模型发送测试。新会话权限和审查策略仍可单独设置。
3. **审查策略与拦截增强**
   - **审查范围（`scope`）** 默认与 DSH 一样审查所有工具调用。切换到「仅敏感操作」后，跳过项目内普通文件读取、非配置文件写入和部分只读查询（终端、后台任务、代理状态）。命令执行、项目外访问、配置文件写入、工作流、创建或控制代理、终止后台任务和未识别的工具仍会送审。联网和 MCP 调用由各自的开关控制。
   - **拒绝原因用简体中文说明（`chineseReason`）**：默认开启，在标准审查策略后幂等追加中文要求，让每次拒绝都先说清操作影响，再说明拒绝理由。
   - **审查超时保护** RC1 中，每次尝试从解析审查模型开始计时，准备请求和接收模型输出共用 **60 秒** 的默认时限。面板以秒为单位，支持三位小数，设为 `0` 表示不限时。升级会保留已保存的时长。点击「恢复 60 秒」再保存即可单独重置超时。
   - **失败后自动重试（`reviewRetries`）** 默认自动重试 **1 次**，可在面板中设为 `0` 至 `10` 次（`0` 表示不重试）。解析模型、准备请求和接收结果共用重试次数。出错、超时或返回无效结果时，从失败阶段重新尝试并重新计时，不重新执行工具。模型明确拒绝时直接进入拦截处理，用户取消时停止。
   - **模型拒绝或审查失败时（`onBlock`）** 默认沿用 DSH 默认处理（`deny`）。切换为「询问我（`ask`）」后，RC1 使用原生审批卡片显示工具、原因和操作详情。点击「查看指令和参数」展开详情，可拒绝或仅放行本次。子代理、禁止询问（`never`）和宿主已作出的终态拒绝不再弹卡片。取消或无交互通道时不会自动放行。
   - **Magpie 路由与用量页用途标记**：经由 Magpie 提供商或本机回环网关发出的自动审查请求会自动附加 `x-openai-subagent` 用途头，在 Magpie 路由页和「用途」筛选中直接显示为「自动审查」（与 DSH 界面术语一致）；直连云端厂商时不附带该头，也不覆盖已手动配置的同名请求头。

## 安装

### 从 npm 安装（推荐）

先**完全退出** DSH 桌面版（包括托盘退出），然后在终端执行：

```powershell
dsh plugin --profile desktop add @zhiqiangme/dsh-auto-review
```

重新打开 DSH 后，在 **插件 → 自动审查增强** 即可看到图形化设置卡片。请确认内置的 **自动授权审查（`@deepseek-ai/dsh-experimental-auto-review`）** 处于启用状态。

### 从源码安装

运行仓库根目录的 `install-plugins.cmd`，选择「自动审查增强」或命令行安装：

```powershell
.\install-plugins.cmd --action install --plugins auto-review --profiles desktop --yes
```

## 配置项说明

保存或恢复默认值只会更新 `dsh-auto-review` 的设置。模型和思考强度由 DSH 内置「自动授权审查」管理。

**升级提示** 旧版插件的 `provider`、`model` 和 `reasoningEffort` 不再生效。若要沿用旧模型，请在内置「自动授权审查」中选择。

下表列出插件自身的配置项。

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `defaultAutoReview` | `true` | 新建主会话自动切换为「自动审查（auto）」模式 |
| `scope` | `"all"` | `all`（所有工具调用）或 `sensitive`（仅敏感操作） |
| `reviewInternet` | `true` | 仅敏感操作下是否审查联网工具（`web_search` / `web_fetch` / `research` / `plugin_market`） |
| `reviewMcp` | `true` | 仅敏感操作下是否审查 `mcp__*` 与 MCP 资源读取 |
| `chineseReason` | `true` | 要求审查模型在拒绝时提供简体中文 `reason` |
| `onBlock` | `"deny"` | `deny`（沿用 DSH 默认处理）或 `ask`（弹窗询问放行一次或维持拒绝） |
| `reviewTimeoutMs` | `60000` | 面板以秒输入，每次默认 60 秒。为兼容旧配置，底层仍保存毫秒，`0` 为不限时 |
| `reviewRetries` | `1` | 审查超时、请求出错或输出无效时的自动重试次数（`0`–`10`，`0` 表示不重试） |

## RC1 兼容性

DSH 0.4.0-rc.1 在发出 `llm/stream` 前解析和准备审查模型，没有对应的独立事件。插件加载期间会临时包装 `auxiliaryModel.select` 和 `llm.prepareCall`，用任务、取消信号、模型与配置回调识别同一次审查。插件卸载时恢复原方法。若宿主不支持此方式，仍保留流式请求的超时和重试。

## 开发与测试

```powershell
cd dsh-auto-review
npm ci --ignore-scripts --no-audit --no-fund
node --test test/*.test.mjs
```

## 许可

[MIT](LICENSE)
