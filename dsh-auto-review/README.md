# @zhiqiangme/dsh-auto-review

为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）内置的「自动审查」（`@deepseek-ai/dsh-experimental-auto-review`）提供图形化配置面板、独立审查模型路由以及新会话默认开启自动审查。

## 功能概览

1. **图形化切换自动审查模型**
   - 默认留空：**跟随当前会话正在使用的主模型**（与 DSH 原生一致，不内置也不下载本地小模型）。
   - 在 **设置 → 插件 → 自动审查增强** 中，直接从 DSH 当前已配置的提供商和模型列表里下拉指定审查模型；若目标模型支持思考强度（`reasoningEffort`），可单独调低思考档位以提速省费。
   - 内置「测试审查模型」按钮：无需先保存，点一下即可验证连通性、耗时，以及输出是否通过 DSH 严格的 `parseDecision` JSON 协议校验。
2. **新会话默认权限模式设为自动审查**
   - 开启「新建会话默认使用自动审查」（默认开启）后，每次新建主会话都会自动切到 `auto` 模式，不再需要先手动点选并确认风险提示。
   - 仅作用于真正新建的空白主会话：不改动恢复的历史会话（`resume`）、Fork 会话、侧边对话与子代理（父会话为 `auto` 时 DSH 原生会自动将 `auto + never` 继承给子代理）。
   - 若内置「自动审查」插件未启用，会安全回退到 DSH 原默认权限模式，不会阻断新建会话。
3. **审查策略与拦截增强**
   - **审查范围（`scope`）** 默认与 DSH 一样审查所有工具调用。切换到「仅敏感操作」后，跳过项目内普通文件读取、非配置文件写入和部分只读查询（终端、后台任务、代理状态）。命令执行、项目外访问、配置文件写入、工作流、创建或控制代理、终止后台任务和未识别的工具仍会送审。联网和 MCP 调用由各自的开关控制。
   - **拒绝原因用简体中文说明（`chineseReason`）**：默认开启，在标准审查策略后幂等追加中文要求，让每次拒绝都先说清操作影响，再说明拒绝理由。
   - **审查超时保护** 每次审查默认等待 **60 秒**。面板以秒为单位，支持三位小数，设为 `0` 表示不限时。升级会保留已保存的时长。点击「恢复 60 秒」再保存即可单独重置超时。
   - **失败后自动重试（`reviewRetries`）** 默认自动重试 **1 次**，可在面板中设为 `0` 至 `10` 次（`0` 表示不重试）。请求出错、超时或返回无效结果时，插件只重新提交审查请求，每次分别计时；重试成功后采用新结果，全部失败才进入拦截处理。模型明确拒绝时直接进入拦截处理，用户取消时停止。
   - **模型拒绝或审查失败时（`onBlock`）** 默认沿用 DSH 默认处理（`deny`）。切换为「询问我（`ask`）」后，桌面卡片直接显示工具名、审查状态、原因和两个选项「维持拒绝（推荐）」「仍要执行（放行一次）」。长原因可单独展开。点击「查看指令和参数」可核对完整命令及参数。跳过、取消或无交互通道时维持原拒绝。
   - **Magpie 路由与用量页用途标记**：经由 Magpie 提供商或本机回环网关发出的自动审查请求会自动附加 `x-openai-subagent` 用途头，在 Magpie 路由页和「用途」筛选中直接显示为「自动审查」（与 DSH 界面术语一致）；直连云端厂商时不附带该头，也不覆盖已手动配置的同名请求头。

## 安装

### 从 npm 安装（推荐）

先**完全退出** DSH 桌面版（包括托盘退出），然后在终端执行：

```powershell
dsh plugin --profile desktop add @zhiqiangme/dsh-auto-review
```

重新打开 DSH 后，在 **设置 → 插件 → 自动审查增强** 即可看到图形化设置卡片。请确认内置的 **自动审查（`@deepseek-ai/dsh-experimental-auto-review`）** 处于启用状态。

### 从源码安装

运行仓库根目录的 `install-plugins.cmd`，选择「自动审查增强」或命令行安装：

```powershell
.\install-plugins.cmd --action install --plugins auto-review --profiles desktop --yes
```

## 配置项说明

所有配置都通过图形化面板直接写入 DSH 原生配置（`cordis.patch.yml`），保存后**即时生效，无需重启 DSH**：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `defaultAutoReview` | `true` | 新建主会话自动切换为「自动审查（auto）」模式 |
| `provider` / `model` | `""` | 独立审查模型的提供商与模型 ID；任一留空时跟随主模型 |
| `reasoningEffort` | `""` | 审查模型的思考强度；留空跟随目标模型默认设置 |
| `scope` | `"all"` | `all`（所有工具调用）或 `sensitive`（仅敏感操作） |
| `reviewInternet` | `true` | 仅敏感操作下是否审查联网工具（`web_search` / `web_fetch` / `research` / `plugin_market`） |
| `reviewMcp` | `true` | 仅敏感操作下是否审查 `mcp__*` 与 MCP 资源读取 |
| `chineseReason` | `true` | 要求审查模型在拒绝时提供简体中文 `reason` |
| `onBlock` | `"deny"` | `deny`（沿用 DSH 默认处理）或 `ask`（弹窗询问放行一次或维持拒绝） |
| `reviewTimeoutMs` | `60000` | 面板以秒输入，每次默认 60 秒。为兼容旧配置，底层仍保存毫秒，`0` 为不限时 |
| `reviewRetries` | `1` | 审查超时、请求出错或输出无效时的自动重试次数（`0`–`10`，`0` 表示不重试） |

## 开发与测试

```powershell
cd dsh-auto-review
npm ci --ignore-scripts --no-audit --no-fund
node --test test/*.test.mjs
```

## 许可

[MIT](LICENSE)
