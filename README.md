# dsh-plugins

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件合集，每个插件均为独立的 npm 包：

| 插件 | npm 包 | 说明 |
| --- | --- | --- |
| [dsh-tavily-search](dsh-tavily-search/) | `@zhiqiangme/dsh-tavily-search` | 接入 Tavily 作为 DSH 网页搜索提供方，支持多 Key 轮换与额度查看 |
| [dsh-auto-review](dsh-auto-review/) | `@zhiqiangme/dsh-auto-review` | 新会话默认开启自动审查，支持审查模型测试、敏感范围过滤、中文拒绝原因、超时重试与拒绝询问 |
| [dsh-session-defaults](dsh-session-defaults/) | `@zhiqiangme/dsh-session-defaults` | 图形化配置新会话智能体团队协作开关，以及新建会话和切换模型时的推理等级 |

各插件的详细说明与配置见对应目录下的 README。

## 版本规则

各插件独立发布。2026 年内按发布日期编号，例如 2026 年 12 月 27 日对应 `26.12.27`。从 2027 年起，各插件的首个新版均从 `27.0.1` 开始，后续版本号不再按发布日期生成。

## 插件预览

### [Tavily 联网搜索](dsh-tavily-search/)

![Tavily 联网搜索](docs/images/dsh-tavily-search.png)

### [自动审查增强](dsh-auto-review/)

在「常规设置」中调整新会话默认权限、测试当前审查模型和查看最近审查记录。模型与思考强度由 DSH 内置「自动授权审查」管理。

![自动审查增强 - 审查策略与拦截](docs/images/dsh-auto-review-policy.png)

### [会话默认设置](dsh-session-defaults/)

![会话默认设置](docs/images/dsh-session-defaults.png)

## 安装

先完全退出 DSH 桌面版（含系统托盘），在终端执行：

```powershell
dsh plugin --profile desktop add @zhiqiangme/dsh-tavily-search
dsh plugin --profile desktop add @zhiqiangme/dsh-auto-review
dsh plugin --profile desktop add @zhiqiangme/dsh-session-defaults
```

重新打开 DSH 即可在「插件」页看到对应插件。安装到 Web / CLI 时将 `desktop` 改为 `web` 或 `headless`。

更新与卸载：

```powershell
dsh plugin --profile desktop update --latest @zhiqiangme/dsh-tavily-search
dsh plugin --profile desktop update --latest @zhiqiangme/dsh-auto-review
dsh plugin --profile desktop update --latest @zhiqiangme/dsh-session-defaults

dsh plugin --profile desktop remove @zhiqiangme/dsh-tavily-search
dsh plugin --profile desktop remove @zhiqiangme/dsh-auto-review
dsh plugin --profile desktop remove @zhiqiangme/dsh-session-defaults
```

Windows 下也可克隆仓库后直接双击根目录的 `install-plugins.cmd` 从源码安装或更新。

## 许可

[MIT](LICENSE)
