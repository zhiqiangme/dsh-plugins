/* DSH 自带 React 与模块加载器；与仓库其它插件一致，不引入单独构建链。 */
window.__ModuleLoader__.load({
  id: '@zhiqiangme/dsh-magpie',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useLayoutEffect, useRef, useCallback } = React;
    const namespace = 'settings.dsh-magpie';
    const path = '/plugins/dsh-magpie/models';
    const zh = {
      title: 'Magpie 模型管理', description: '开关和选项即时生效；连接、程序路径和模型清单改完点击「保存并同步」。',
      loading: '正在读取配置…', reload: '重新载入', discard: '放弃更改并重新载入', connection: '连接设置',
      url: 'Magpie 网关地址', protocol: 'API 协议', key: '网关 Key', keyHint: '本机可留空；远程网关需要有效 Key。已保存时留空表示沿用。',
      keySaved: '已保存 Key', keyEmpty: '使用本机标识', keyReadonly: 'Key 由环境变量提供，只读',
      check: '检查连接', connected: '已连接 Magpie {version}', catalog: '从 Magpie 同步',
      mirrored: '已按 Magpie 当前目录覆盖保存，DSH 分组现有 {count} 个模型。',
      catalogAdded: '本次导入新增 {count} 个模型。', catalogUnchanged: '本次导入没有新模型。',
      sync: '同步到 DSH', syncHint: '勾选的模型按顺序写入 DSH 的“Magpie”分组；关闭即移除该分组。',
      autoRouteMode: '自动路由模式', autoRouteOff: '不路由', autoRouteByChannel: '按渠道路由', autoRouteByModel: '按模型路由', autoRouteCustom: '自定义路由', autoRouteAll: '全部路由',
      autoRouteOffHint: '不合并同款模型，所有已勾选模型按渠道单独同步到 DSH。选项立即保存并同步。',
      autoRouteByChannelHint: '按渠道选择或排除参与同款自动路由的出口，未参与渠道的模型单拎出去单独使用。选项立即保存并同步。',
      autoRouteByModelHint: '在已勾选模型的同款分组中选择或排除参与自动路由的模型，未参与的模型按渠道单独使用。选项立即保存并同步。',
      autoRouteCustomHint: '同时设置已勾选厂商与模型的路由规则，默认均选择「路由」；多条规则冲突时，只要有任一设为「不路由」就不路由。改完立即保存并同步。',
      autoRouteAllHint: '所有已勾选的同款模型合并为自动路由条目同步到 DSH。选项立即保存并同步。',
      autoRouteChoiceRoute: '路由', autoRouteChoiceDirect: '不路由',
      autoRouteCustomChannelsTitle: '厂商（{total}）：{routed} 路由，{direct} 不路由',
      autoRouteCustomModelsTitle: '模型（{total}）：{routed} 路由，{direct} 不路由',
      autoRouteCustomRouteAll: '全部路由', autoRouteCustomDirectAll: '全部不路由',
      autoRouteCustomChannelsRouteAllAria: '厂商全部路由', autoRouteCustomChannelsDirectAllAria: '厂商全部不路由',
      autoRouteCustomModelsRouteAllAria: '模型全部路由', autoRouteCustomModelsDirectAllAria: '模型全部不路由',
      autoRouteCustomChannelAria: '厂商 {name}', autoRouteCustomModelAria: '模型 {name}',
      autoRouteCustomChannelOverriddenAll: '所含模型均设为不路由，实际不路由',
      autoRouteCustomChannelOverriddenPart: '{effective} / {total} 个模型实际路由（其余受模型规则不路由）',
      autoRouteCustomModelOverriddenAll: '所属厂商均设为不路由，实际不路由',
      autoRouteCustomModelOverriddenPart: '{effective} / {total} 个出口实际路由',
      autoRouteConfirmCancel: '取消',
      autoRouteConfirmRouteAction: '确认全部路由',
      autoRouteConfirmDirectAction: '确认全部不路由',
      autoRouteConfirmChannelsRouteTitle: '确认将所有厂商设为路由？',
      autoRouteConfirmChannelsDirectTitle: '确认将所有厂商设为不路由？',
      autoRouteConfirmChannelsBody: '将覆盖当前 {count} 个厂商的自定义路由设置并立即同步到 DSH。',
      autoRouteConfirmModelsRouteTitle: '确认将所有模型设为路由？',
      autoRouteConfirmModelsDirectTitle: '确认将所有模型设为不路由？',
      autoRouteConfirmFilteredModelsRouteTitle: '确认将筛选出的 {count} 个模型设为路由？',
      autoRouteConfirmFilteredModelsDirectTitle: '确认将筛选出的 {count} 个模型设为不路由？',
      autoRouteConfirmModelsBody: '将覆盖当前 {count} 个模型的自定义路由设置并立即同步到 DSH。',
      autoRouteRulesHint: '路由策略：优先分配其它运行中对话占用较少的渠道，同占用时按积分最近到期及失败顺序选择，每小时刷新到期优先级。一般失败后移，余额不足当天停用，可在「渠道」页恢复；主动取消不调整。北京时间每日 04:00 恢复停用。首次 60 秒无有效输出会在同渠道重试一次（120 秒），再失败则切换可重试出口。',
      autoRouteChannelFilter: '渠道筛选方式', autoRouteChannelInclude: '选择渠道', autoRouteChannelExclude: '排除渠道',
      autoRouteChannelIncludeHint: '勾选的渠道加入同款自动路由，未勾选的渠道单拎出去单独使用。改完立即保存并同步。',
      autoRouteChannelExcludeHint: '勾选的渠道单拎出去单独使用，其余未勾选的渠道加入同款自动路由。改完立即保存并同步。',
      autoRouteChannelIncludeCount: '已选择 {selected} / {total} 个渠道加入自动路由',
      autoRouteChannelExcludeCount: '已排除 {selected} / {total} 个渠道，其余 {routed} 个加入自动路由',
      autoRouteChannelsEmpty: '当前没有已勾选的渠道模型，请先在「模型」页勾选模型。',
      autoRouteModelFilter: '模型筛选方式', autoRouteModelInclude: '选择模型', autoRouteModelExclude: '排除模型',
      autoRouteModelIncludeHint: '勾选的模型加入同款自动路由，未勾选的模型按渠道单独使用。改完立即保存并同步。',
      autoRouteModelExcludeHint: '勾选的模型不加入自动路由（按渠道单独使用），其余模型加入同款自动路由。改完立即保存并同步。',
      autoRouteModelIncludeCount: '已选择 {selected} / {total} 个模型加入自动路由',
      autoRouteModelExcludeCount: '已排除 {selected} / {total} 个模型，其余 {routed} 个加入自动路由',
      autoRouteModelSearch: '搜索已勾选模型或渠道',
      autoRouteModelsEmpty: '当前没有已勾选的模型，请先在「模型」页勾选模型。',
      autoRouteModelCount: '{count} 个模型', autoRouteExitCount: '{count} 个出口',
      autoRouteNoEnabledModels: '无已勾选模型', autoRouteNotEnabled: '未在已勾选模型中',
      autoRouteBadgeRouted: '自动路由', autoRouteBadgeDirect: '单独使用',
      autoRoutePreviewSummary: 'DSH 模型分组预览：共 {total} 项（{routed} 个自动路由，{direct} 个单独使用）',
      autoRouteDraftHint: '模型清单有未保存的更改，点击底栏「保存并同步」后新勾选的模型才会写入 DSH。',
      contextWindowLimit: '模型上下文上限', contextWindowLimitHint: '统一封顶模型的最大上下文窗口，并同步到 DSH 模型目录；小于上限或未知的模型保持原值（保留原始值，调高或取消后自动恢复）。改完立即保存并同步。',
      contextLimitUnlimited: '不限制', contextLimit200K: '200K', contextLimit500K: '500K', contextLimit1M: '1M', contextLimitCustom: '自定义',
      contextLimitCustomInput: '自定义上下文上限', contextLimitCustomHint: '输入数值（单位 K），按回车或失焦保存',
      contextLimitInvalid: '请输入大于 0 的数值（单位 K，如 400）', contextCappedTitle: '生效上限 {effective}（原始 {original}）',
      hideSmallContext: '屏蔽小上下文模型', hideSmallContextHint: '只影响本卡片列表显示，不改勾选、同步与自动路由；上下文未知的模型不屏蔽。选项即时保存。',
      contextFilterOff: '不屏蔽', contextFilter200K: '低于 200K', contextFilter400K: '低于 400K', contextFilter500K: '低于 500K',
      hideNonVision: '屏蔽不支持图片的模型', hideNonVisionHint: '只显示支持图片输入的模型，可与上下文屏蔽叠加；只影响本卡片列表显示，不改勾选、同步与自动路由。开关即时保存。',
      native: '当前还有 Magpie 原生分组。这里保存到独立的“Magpie”分组（ID 为 dsh-magpie），原分组仍可使用。',
      count: '{selected} / {total} 个模型已勾选', search: '搜索名称或 ID', add: '手动添加模型',
      sortModel: '按模型排序', sortProvider: '按供应商排序',
      sortModelHint: '对当前搜索或分类结果按模型名称升序排列；对完整清单排序会恢复同步后自动排序', sortProviderHint: '对当前搜索或分类结果按供应商简称、模型名称升序排列',
      groupModel: '按模型分类', groupProvider: '按供应商分类', allModels: '全部模型', allProviders: '全部供应商', otherModel: '其他', unknownProvider: '未指定供应商',
      groupModelHint: '选择 DeepSeek、GLM 等模型系列，只显示该系列模型；选择「全部模型」取消筛选',
      groupProviderHint: '选择供应商后只显示该供应商的模型；选择「全部供应商」取消筛选',
      groupedHint: '分类只筛选当前展示，可与搜索、排序和拖放组合使用，不修改勾选或保存顺序。',
      manualOrder: '当前为手动顺序：从 Magpie 同步会保留现有顺序，新模型按名称排在末尾。未搜索且未分类筛选时点击「按模型排序」可恢复自动排序。',
      all: '全选', none: '取消全选', empty: '清单为空。添加模型，或从正在运行的 Magpie 同步。',
      noMatch: '没有匹配的模型。', id: '完整模型 ID', modelName: '显示名称', nameHint: '留空使用模型 ID',
      selected: '同步此模型', drag: '拖动或按 ↑↓ 键调整 {name} 的顺序', remove: '删除', details: '能力与参数',
      expand: '展开 {name} 的详细配置', collapse: '收起 {name} 的详细配置', newModel: '新模型',
      context: '上下文窗口', output: '最大输出 token', vision: '支持图片输入', noVision: '不支持图片', efforts: '思考档位（逗号分隔）',
      effortHint: '可用 off、minimal、low、medium、high、xhigh、max；留空表示不声明', unspecified: '不指定', save: '保存并同步', saving: '处理中…',
      saved: '已保存，DSH 分组现有 {count} 个模型。', saveFailed: '清单已保存，同步未完成：{reason}',
      readOnly: '宿主配置服务尚未就绪，暂时无法保存。', unsaved: '有未保存的更改', savedState: '已保存',
      invalidJson: '服务返回了无效响应',
      backendTitle: 'Magpie 程序', backendMissing: '尚未下载', backendUnknown: '版本未识别',
      backendPath: 'Magpie 程序路径', backendPathHint: '留空使用插件独立目录；也可填写已有 Magpie 的 exe 绝对路径。更改路径后点击保存并同步保存配置。',
      backendDefault: '留空使用插件独立目录', backendCheck: '检查更新', backendDownload: '下载 Magpie', backendUpgrade: '升级 Magpie',
      backendLatest: '最新版本：{version}', backendCurrent: '当前版本：{version}', backendUpToDate: '已是最新版本或更新',
      backendChecking: '正在检查版本…', backendDownloading: '正在下载…', backendVerifying: '正在校验程序…', backendInstalling: '正在替换程序…',
      backendInstalled: 'Magpie {version} 已下载并启动。', backendUpdated: '已升级到 Magpie {version}，并在后台启动。', backendStarting: '正在启动 Magpie…', backendStopping: '正在退出运行中的 Magpie…',
      backendAlreadyRunning: 'Magpie {version} 已就绪，程序已在运行，未重复启动。', backendLaunchFailed: 'Magpie {version} 已就绪，但启动失败：{reason}。请从程序路径手动启动。',
      backendProgress: '已下载 {received} / {total} MiB', backendFailed: '操作失败：{reason}',
      autoUpdate: '自动更新 Magpie 程序',
      autoUpdateHint: '每 5 分钟检查，正式版发布满 1 小时后下载校验；所有 DSH 对话空闲后升级，并按所选方式重启。仅更新已安装的本机程序。',
      dailyModels: '每日重新获取模型并同步',
      dailyModelsHint: '北京时间每日 04:00 后，所有对话空闲时刷新 Magpie 已开启渠道，再同步插件和 DSH。保留勾选、名称与顺序，新模型默认不勾选。仅本机，需开启 Magpie 网页访问；未运行时下次启动补做，失败每 5 分钟重试。',
      dailyModelsPending: '等待每日刷新', dailyModelsRunning: '正在刷新模型并同步…', dailyModelsWaiting: '等待所有对话空闲或状态服务就绪',
      dailyModelsDone: '今日已刷新并同步；重新载入可查看最新清单。', dailyModelsFailed: '刷新未完成，稍后自动重试；请检查 Magpie 网页访问和网关连接。',
      dailyModelsLocal: '仅支持本机 Magpie。', dailyModelsDisabled: '每日刷新已关闭。',
      backendWaitingIdle: '下载校验完成，等待所有对话空闲后升级…', backendWaitingStatus: '下载校验完成，暂时无法确认对话状态，等待后重试…',
      backendCooling: '新版本发布未满 1 小时，将在 {time} 后自动下载。', backendInvalidDate: '无法确认版本发布时间，已跳过自动升级。', backendCancelled: '自动升级已取消，现有程序保持不变。',
      autoStart: '启动 DSH 时打开 Magpie',
      autoStartHint: '仅本机地址。没有 Magpie 在运行时按所选方式在后台启动。',
      startMode: 'Magpie 启动方式', startModeWeb: '网页', startModeTray: '托盘',
      startModeHint: '网页：后台运行，通过默认浏览器管理；托盘：显示托盘图标，通过程序窗口管理。立即保存，下次启动或升级重启时生效；已有实例需退出后重启。',
      autoLightweight: '自动开启轻量模式',
      autoLightweightHint: '插件启动 Magpie 前设为开启：窗口关闭约一分钟后释放界面内存，网关照常运行。',
      keepAwake: '防止休眠', keepAwakeOff: '关闭', keepAwakeOn: '开启', keepAwakeDisplay: '屏幕也常亮',
      keepAwakeHint: 'Magpie 运行任务时让电脑保持唤醒。',
      magpieSettingsMissing: '打开一次 Magpie 后可用。',
      openWeb: '打开 Magpie 页面', openWindow: '打开 Magpie 窗口', openedWeb: '已在默认浏览器打开 Magpie 网页。', openedWindow: '已打开 Magpie 窗口。',
      openUpgrading: 'Magpie正在升级',
      backToSettings: '返回插件设置', webRefresh: '刷新', openInBrowser: '在浏览器打开',
      webLoading: '正在打开 Magpie 页面…', webRetry: '重试', webTitle: 'Magpie',
      closeOnExit: '退出 DSH 时关闭 Magpie',
      closeOnExitHint: '结束本机 Magpie；停用或更新插件不会触发。',
      sidebarLabel: 'Magpie', sidebarEntry: '侧边栏入口', sidebarAuto: '自动', sidebarAlways: '显示', sidebarNever: '隐藏',
      sidebarEntryHint: '左上角「插件」一栏的 Magpie 入口。自动：清单为空时显示，保存模型后隐藏。',
      tabModels: '模型', tabAutoRoute: '自动路由', tabChannels: '渠道', tabSwitches: '开关', tabConnection: '连接', tabWebSearch: '联网搜索', tabPreferences: '偏好', tabUpdates: '更新',
      webSearchHint: '使用「连接」中已保存的网关。轮换方式及搜索来源优先级由 Magpie 管理。',
      webSearchActive: 'DSH 正在使用 Magpie 搜索。', webSearchInactive: '可将 DSH 的网页搜索切换为 Magpie。',
      webSearchUnsupported: '当前 DSH 未提供原生搜索注册接口。', webSearchReadOnly: 'DSH 搜索设置暂不可写。',
      webSearchEnable: '使用 Magpie 搜索', webSearchRestore: '恢复默认搜索', webSearchQuery: '测试关键词', webSearchTest: '测试搜索',
      webSearchResults: '「{query}」的搜索结果', webSearchEmpty: '未找到结果。', webSearchTruncated: '结果超出条数上限，已省略其余来源。',
      tavilyKey: 'Tavily API Key', tavilyAdd: '添加 Tavily Key', tavilyAdded: '已添加到本机 Magpie。', tavilyExists: '本机 Magpie 已有这个 Tavily Key。',
      tavilyKeyHint: '保存到本机 Magpie；需要 Magpie 网页管理服务在后台运行。', tavilyRemote: '远程网关请在对应的 Magpie 实例中添加搜索密钥。',
      tavilyKeys: 'Tavily 密钥', tavilyCount: '已添加 {count} 个', tavilyRefresh: '刷新密钥和额度', tavilyLoading: '正在读取密钥和额度…',
      tavilyQuota: '剩余额度 {remaining} / {limit}', tavilyUnlimited: '额度不限', tavilyQuotaUnknown: '额度未知',
      tavilyQuotaShared: '同账号的密钥共用额度', tavilyPaygo: '按量额度剩余 {count}', tavilyKeyOff: '已停用',
      tavilyRemove: '移除', tavilyConfirmRemove: '确认移除', tavilyCancelRemove: '取消',
      tavilyRemovePrompt: '移除密钥 {key}？', tavilyRemoveLast: '移除最后一个密钥 {key} 会一并移除 Tavily 搜索来源。',
      tavilyRemoved: '已移除 Tavily 密钥 {key}。',
      channelsTitle: '余额不足的渠道', channelsHint: '这些渠道已暂停参与插件的自动路由，北京时间每日 04:00 自动恢复。充值后可手动恢复选择；再次报余额不足会重新停用。',
      channelsEmpty: '当前没有因余额不足停用的渠道。', channelBlocked: '余额不足 · 今日停用', channelDetected: '检测时间（北京时间）：{time}',
      channelRecover: '恢复选择', channelRecovered: '已恢复 {name}，后续请求可再次选择该渠道。', channelRefresh: '刷新状态', channelAccount: '{name} · 账号 {id}',
      gatewayOnline: '网关在线 {version}', gatewayOffline: '网关未连接', gatewayChecking: '正在检查网关…',
      programVersion: 'Magpie {version}', programMissing: '未下载 Magpie', programUpgrade: '可升级到 {version}',
      groupProgram: 'Magpie 程序', groupMagpieSettings: 'Magpie 设置', groupMagpieSettingsHint: '直接写入 Magpie 自己的设置，与其「设置 › 常规」中的同名选项相同。', groupDsh: 'DSH',
      connectionHint: '改完点击「保存并同步」生效。',
      updateTitle: '插件更新', updateChecking: '正在检查更新…', updateCheck: '检查更新',
      updateCheckFailed: '检查更新失败：{reason}', updateCurrent: '当前运行版本：', updateLatestVersion: 'npm 最新版本：',
      updateUpToDate: '已是最新', updateAvailable: '有新版本', updatePendingRestart: '等待重启',
      updateNow: '更新到 v{version}', updateUnsupported: '当前 DSH 版本缺少官方插件更新接口。请升级 DSH，或在「插件」页按下面的指定版本重新安装。',
      updatePinnedTitle: '按指定版本安装', updatePinnedHint: '复制以下包名与版本。在「插件」页本插件详情里先关闭「Magpie 模型管理」组件，再卸载本插件（插件仍在运行时 DSH 会拒绝卸载），然后通过「添加插件」安装，装好后重新打开该组件；无需清除插件数据。',
      updateLinked: '本插件从本地目录（file:）安装，请在源码目录更新后重新运行 install-plugins.cmd；从 npm 安装后可在此一键更新。',
      updateManaged: '本插件由 DSH 统一管理，请通过宿主管理插件版本。',
      updateNoCompatible: '官方插件管理器暂未提供可更新的兼容正式版。',
      updateNotUpdatable: '官方插件管理器不支持更新此安装，请在「插件」页查看安装来源。',
      updateManagerFailed: '官方插件管理器检查失败：{reason}',
      updateRunning: '正在更新…',
      updateCheckingTarget: '正在核对目标版本…', updateRemoving: '正在卸载旧版本…', updateInstalling: '正在安装新版本…', updateRestoring: '正在恢复旧版本…',
      updateSucceeded: '已更新到 v{version}。', updateRestartHint: '重启 DSH 后生效。',
      updateFailed: '更新失败：{reason}',
      updateRestoreFailed: '恢复旧版本失败：{reason}。请在「插件」页检查并重新安装。',
      updateUnknown: '未能确认更新结果，请检查「插件」页的实际安装版本后重试。',
      updateInUse: 'DSH 无法在本插件运行时卸下它（bundle-in-use），没有安装新版本，当前版本照常运行。请按下面的指定版本手动重新安装。',
      updateReselectFailed: 'DSH 拒绝卸载时已把本插件移出启用列表，自动补回失败：{reason}。重启 DSH 前请在「插件」页重新启用本插件。',
      updateCancelled: '更新已取消。', updateRolledBack: '更新已回滚，插件保持在 v{version}。',
      updateSaveFirst: '请先保存或放弃模型更改，再更新插件。', updateWait: '请等待当前操作完成后再更新插件。',
    };
    const en = {
      title: 'Magpie models', description: 'Switches and choices apply at once; click “Save and sync” after editing the connection, executable path or model list.',
      loading: 'Loading configuration…', reload: 'Reload', discard: 'Discard edits and reload', connection: 'Connection',
      url: 'Magpie gateway URL', protocol: 'API protocol', key: 'Gateway key', keyHint: 'Optional on this machine; required for a remote gateway. Leave blank to keep the saved key.',
      keySaved: 'Key saved', keyEmpty: 'Using local identity', keyReadonly: 'The environment supplies a read-only key',
      check: 'Check connection', connected: 'Connected to Magpie {version}', catalog: 'Sync from Magpie',
      mirrored: 'Replaced and saved the list from Magpie. The DSH group now has {count} models.',
      catalogAdded: 'This import added {count} models.', catalogUnchanged: 'No new models in this import.',
      sync: 'Sync to DSH', syncHint: 'Ticked models go into the DSH “Magpie” group in this order; turning this off removes the group.',
      autoRouteMode: 'Auto route mode', autoRouteOff: 'Off', autoRouteByChannel: 'By channel', autoRouteByModel: 'By model', autoRouteCustom: 'Custom', autoRouteAll: 'Route all',
      autoRouteOffHint: 'Does not merge identical models; every ticked model syncs to DSH individually by channel. Saves and syncs immediately.',
      autoRouteByChannelHint: 'Include or exclude channels for identical-model routing; models from other channels stay standalone. Saves and syncs immediately.',
      autoRouteByModelHint: 'Include or exclude ticked model groups for identical-model routing; excluded models stay standalone by channel. Saves and syncs immediately.',
      autoRouteCustomHint: 'Set routing rules for ticked channels and models together (all default to Route). When rules conflict, Do not route always wins. Saves and syncs immediately.',
      autoRouteAllHint: 'Merges all ticked identical models into auto-routed entries in DSH. Saves and syncs immediately.',
      autoRouteChoiceRoute: 'Route', autoRouteChoiceDirect: 'Do not route',
      autoRouteCustomChannelsTitle: 'Channels ({total}): {routed} routed, {direct} not routed',
      autoRouteCustomModelsTitle: 'Models ({total}): {routed} routed, {direct} not routed',
      autoRouteCustomRouteAll: 'Route all', autoRouteCustomDirectAll: 'Do not route any',
      autoRouteCustomChannelsRouteAllAria: 'Route all channels', autoRouteCustomChannelsDirectAllAria: 'Do not route any channel',
      autoRouteCustomModelsRouteAllAria: 'Route all models', autoRouteCustomModelsDirectAllAria: 'Do not route any model',
      autoRouteCustomChannelAria: 'Channel {name}', autoRouteCustomModelAria: 'Model {name}',
      autoRouteCustomChannelOverriddenAll: 'All models here are set to Do not route; effectively not routed',
      autoRouteCustomChannelOverriddenPart: '{effective} / {total} models effectively routed (others excluded by model rules)',
      autoRouteCustomModelOverriddenAll: 'All channels for this model are set to Do not route; effectively not routed',
      autoRouteCustomModelOverriddenPart: '{effective} / {total} routes effectively routed',
      autoRouteConfirmCancel: 'Cancel',
      autoRouteConfirmRouteAction: 'Confirm route all',
      autoRouteConfirmDirectAction: 'Confirm do not route',
      autoRouteConfirmChannelsRouteTitle: 'Route all channels?',
      autoRouteConfirmChannelsDirectTitle: 'Do not route any channel?',
      autoRouteConfirmChannelsBody: 'This will overwrite custom routing rules for {count} channels and sync to DSH immediately.',
      autoRouteConfirmModelsRouteTitle: 'Route all models?',
      autoRouteConfirmModelsDirectTitle: 'Do not route any model?',
      autoRouteConfirmFilteredModelsRouteTitle: 'Route {count} matching models?',
      autoRouteConfirmFilteredModelsDirectTitle: 'Do not route {count} matching models?',
      autoRouteConfirmModelsBody: 'This will overwrite custom routing rules for {count} models and sync to DSH immediately.',
      autoRouteRulesHint: 'Routing policy: prefer channels used by fewer other running conversations, then credit expiry and failure order, refreshing expiry hourly. General failures move a channel back; insufficient balance pauses it until 04:00 Beijing time or manual recovery in Channels. Client cancellation does not change routing. Retryable failures switch routes; if no initial output arrives within 60 seconds, the same route is retried once with a 120-second timeout before switching.',
      autoRouteChannelFilter: 'Channel rule', autoRouteChannelInclude: 'Include channels', autoRouteChannelExclude: 'Exclude channels',
      autoRouteChannelIncludeHint: 'Ticked channels join auto-routing; unticked channels stay standalone. Saves and syncs immediately.',
      autoRouteChannelExcludeHint: 'Ticked channels stay standalone; all other channels join auto-routing. Saves and syncs immediately.',
      autoRouteChannelIncludeCount: '{selected} / {total} channels selected for auto-routing',
      autoRouteChannelExcludeCount: '{selected} / {total} channels excluded; {routed} auto-routed',
      autoRouteChannelsEmpty: 'No ticked channel models yet. Select models in the Models tab first.',
      autoRouteModelFilter: 'Model rule', autoRouteModelInclude: 'Include models', autoRouteModelExclude: 'Exclude models',
      autoRouteModelIncludeHint: 'Ticked models join auto-routing; unticked models stay standalone by channel. Saves and syncs immediately.',
      autoRouteModelExcludeHint: 'Ticked models stay standalone by channel; all other ticked models join auto-routing. Saves and syncs immediately.',
      autoRouteModelIncludeCount: '{selected} / {total} models selected for auto-routing',
      autoRouteModelExcludeCount: '{selected} / {total} models excluded; {routed} auto-routed',
      autoRouteModelSearch: 'Search ticked models or channels',
      autoRouteModelsEmpty: 'No ticked models yet. Select models in the Models tab first.',
      autoRouteModelCount: '{count} models', autoRouteExitCount: '{count} routes',
      autoRouteNoEnabledModels: 'No ticked models', autoRouteNotEnabled: 'Not currently ticked',
      autoRouteBadgeRouted: 'Auto route', autoRouteBadgeDirect: 'Standalone',
      autoRoutePreviewSummary: 'DSH model group preview: {total} entries ({routed} auto-routed, {direct} standalone)',
      autoRouteDraftHint: 'You have unsaved model list edits. Click “Save and sync” below to write newly ticked models to DSH.',
      contextWindowLimit: 'Model context limit', contextWindowLimitHint: 'Caps model context windows and syncs the same limit to the DSH model catalog. Smaller or unknown values stay unchanged, and originals are preserved if raised or disabled. Saves and syncs immediately.',
      contextLimitUnlimited: 'Unlimited', contextLimit200K: '200K', contextLimit500K: '500K', contextLimit1M: '1M', contextLimitCustom: 'Custom',
      contextLimitCustomInput: 'Custom context limit', contextLimitCustomHint: 'Enter a number in K; press Enter or blur to save',
      contextLimitInvalid: 'Enter a number greater than 0 (in K, e.g. 400)', contextCappedTitle: 'Effective cap {effective} (original {original})',
      hideSmallContext: 'Hide small-context models', hideSmallContextHint: 'Only affects this card’s list; selections, sync and auto routing are unchanged. Models with unknown context stay visible. Saves immediately.',
      contextFilterOff: 'Show all', contextFilter200K: 'Under 200K', contextFilter400K: 'Under 400K', contextFilter500K: 'Under 500K',
      hideNonVision: 'Hide models without image input', hideNonVisionHint: 'Shows only models with image input and combines with the context filter. Only affects this card’s list; selections, sync and auto routing are unchanged. Saves immediately.',
      native: 'Magpie native groups are also configured. This list uses its own “Magpie” group (ID dsh-magpie); existing groups remain available.',
      count: '{selected} / {total} models selected', search: 'Search names or IDs', add: 'Add a model',
      sortModel: 'Sort by model', sortProvider: 'Sort by provider',
      sortModelHint: 'Sort matching models by name, ascending; sorting the full list restores automatic ordering after sync', sortProviderHint: 'Sort matching models by short provider name, then model name, ascending',
      groupModel: 'Filter by model', groupProvider: 'Filter by provider', allModels: 'All models', allProviders: 'All providers', otherModel: 'Other', unknownProvider: 'No provider',
      groupModelHint: 'Show only a model family such as DeepSeek or GLM; choose “All models” to clear this filter',
      groupProviderHint: 'Show only models from the selected provider; choose “All providers” to clear this filter',
      groupedHint: 'Filters only change the current view. They work with search, sorting and dragging, and do not change selections or the saved order.',
      manualOrder: 'Manual order: syncing from Magpie keeps the current order and adds new models by name at the end. Clear search and category filters, then click “Sort by model” to restore automatic ordering.',
      all: 'Select all', none: 'Deselect all', empty: 'The list is empty. Add models or sync from a running Magpie.',
      noMatch: 'No matching models.', id: 'Full model ID', modelName: 'Display name', nameHint: 'Defaults to model ID',
      selected: 'Sync this model', drag: 'Drag, or press ↑ ↓, to reorder {name}', remove: 'Delete', details: 'Capabilities and limits',
      expand: 'Expand details for {name}', collapse: 'Collapse details for {name}', newModel: 'New model',
      context: 'Context window', output: 'Max output tokens', vision: 'Image input', noVision: 'No image input', efforts: 'Reasoning levels (comma-separated)',
      effortHint: 'Use off, minimal, low, medium, high, xhigh or max; leave blank to declare none', unspecified: 'Unspecified', save: 'Save and sync', saving: 'Working…',
      saved: 'Saved. The DSH group now has {count} models.', saveFailed: 'List saved; sync incomplete: {reason}',
      readOnly: 'Host configuration services are not ready. Saving is unavailable.', unsaved: 'Unsaved edits', savedState: 'Saved',
      invalidJson: 'The server returned an invalid response',
      backendTitle: 'Magpie program', backendMissing: 'Not downloaded', backendUnknown: 'Unrecognized version',
      backendPath: 'Magpie executable path', backendPathHint: 'Leave blank for the plugin directory, or enter an existing Magpie exe absolute path. Save and sync to keep path changes.',
      backendDefault: 'Leave blank for the plugin directory', backendCheck: 'Check for updates', backendDownload: 'Download Magpie', backendUpgrade: 'Update Magpie',
      backendLatest: 'Latest: {version}', backendCurrent: 'Current: {version}', backendUpToDate: 'Up to date or newer',
      backendChecking: 'Checking version…', backendDownloading: 'Downloading…', backendVerifying: 'Verifying executable…', backendInstalling: 'Replacing executable…',
      backendInstalled: 'Magpie {version} downloaded and started.', backendUpdated: 'Updated to Magpie {version} and started it in the background.', backendStarting: 'Starting Magpie…', backendStopping: 'Quitting the running Magpie…',
      backendAlreadyRunning: 'Magpie {version} is ready and already running; not started again.', backendLaunchFailed: 'Magpie {version} is ready but could not start: {reason}. Launch it from the executable path.',
      backendProgress: 'Downloaded {received} / {total} MiB', backendFailed: 'Operation failed: {reason}',
      autoUpdate: 'Automatically update Magpie',
      autoUpdateHint: 'Checks every 5 minutes. Downloads and verifies stable releases after 1 hour, then updates and restarts in the selected mode when all DSH conversations are idle. Existing local installations only.',
      dailyModels: 'Fetch models and sync daily',
      dailyModelsHint: 'After 04:00 Beijing time, waits for all conversations to become idle, refreshes enabled Magpie providers, then syncs the plugin and DSH. Keeps selections, names and order; new models stay unticked. Local Magpie with web access only. Catches up on startup and retries failures every 5 minutes.',
      dailyModelsPending: 'Waiting for the daily refresh', dailyModelsRunning: 'Refreshing models and syncing…', dailyModelsWaiting: 'Waiting for idle conversations or the status service',
      dailyModelsDone: 'Refreshed and synced today. Reload to see the updated list.', dailyModelsFailed: 'Refresh incomplete; retries automatically. Check Magpie web access and the gateway connection.',
      dailyModelsLocal: 'Local Magpie only.', dailyModelsDisabled: 'Daily refresh is off.',
      backendWaitingIdle: 'Download verified. Waiting for all conversations to become idle…', backendWaitingStatus: 'Download verified. Conversation status is unavailable; waiting to retry…',
      backendCooling: 'Release is less than 1 hour old. Automatic download is eligible after {time}.', backendInvalidDate: 'Release publication time is unavailable; automatic update skipped.', backendCancelled: 'Automatic update cancelled. Existing executable unchanged.',
      autoStart: 'Open Magpie when DSH starts',
      autoStartHint: 'Local addresses only. Starts it in the background using the selected mode when no Magpie is running.',
      startMode: 'Magpie startup mode', startModeWeb: 'Web', startModeTray: 'Tray',
      startModeHint: 'Web: runs in the background and opens in your default browser. Tray: shows a tray icon and opens the app window. Saves immediately; applies on the next launch or update restart. Quit an existing instance before restarting it.',
      autoLightweight: 'Turn on lightweight mode',
      autoLightweightHint: 'Set before the plugin starts Magpie: about a minute after its window closes the page memory is released; the gateway keeps running.',
      keepAwake: 'Keep awake', keepAwakeOff: 'Off', keepAwakeOn: 'On', keepAwakeDisplay: 'Screen on too',
      keepAwakeHint: 'Keeps the computer awake while Magpie runs tasks.',
      magpieSettingsMissing: 'Available once Magpie has been opened.',
      openWeb: 'Open Magpie page', openWindow: 'Open Magpie window', openedWeb: 'Opened Magpie in your default browser.', openedWindow: 'Opened the Magpie window.',
      openUpgrading: 'Updating Magpie',
      backToSettings: 'Back to plugin settings', webRefresh: 'Refresh', openInBrowser: 'Open in browser',
      webLoading: 'Opening Magpie page…', webRetry: 'Retry', webTitle: 'Magpie',
      closeOnExit: 'Close Magpie when DSH exits',
      closeOnExitHint: 'Ends local Magpie; disabling or updating the plugin does not.',
      sidebarLabel: 'Magpie', sidebarEntry: 'Sidebar entry', sidebarAuto: 'Auto', sidebarAlways: 'Show', sidebarNever: 'Hide',
      sidebarEntryHint: 'The Magpie entry next to Plugins in the sidebar. Auto: shown while the list is empty, hidden once models are saved.',
      tabModels: 'Models', tabAutoRoute: 'Auto route', tabChannels: 'Channels', tabSwitches: 'Switches', tabConnection: 'Connection', tabWebSearch: 'Web search', tabPreferences: 'Preferences', tabUpdates: 'Updates',
      webSearchHint: 'Uses the saved gateway under Connection. Magpie manages rotation and search source priority.',
      webSearchActive: 'DSH uses Magpie for web search.', webSearchInactive: 'Switch DSH web search to Magpie here.',
      webSearchUnsupported: 'This DSH host has no native search provider registry.', webSearchReadOnly: 'DSH search settings are currently read-only.',
      webSearchEnable: 'Use Magpie search', webSearchRestore: 'Restore default search', webSearchQuery: 'Test query', webSearchTest: 'Test search',
      webSearchResults: 'Search results for “{query}”', webSearchEmpty: 'No results found.', webSearchTruncated: 'More sources were returned than the result limit allows.',
      tavilyKey: 'Tavily API Key', tavilyAdd: 'Add Tavily Key', tavilyAdded: 'Added to local Magpie.', tavilyExists: 'Local Magpie already has this Tavily Key.',
      tavilyKeyHint: 'Saves to local Magpie and requires its web management service to be running.', tavilyRemote: 'Add search keys in the Magpie instance that runs the remote gateway.',
      tavilyKeys: 'Tavily keys', tavilyCount: '{count} saved', tavilyRefresh: 'Refresh keys and quotas', tavilyLoading: 'Loading keys and quotas…',
      tavilyQuota: '{remaining} / {limit} credits remaining', tavilyUnlimited: 'Unlimited credits', tavilyQuotaUnknown: 'Quota unavailable',
      tavilyQuotaShared: 'Shared by keys on the same account', tavilyPaygo: '{count} pay-as-you-go credits remaining', tavilyKeyOff: 'Disabled',
      tavilyRemove: 'Remove', tavilyConfirmRemove: 'Confirm removal', tavilyCancelRemove: 'Cancel',
      tavilyRemovePrompt: 'Remove key {key}?', tavilyRemoveLast: 'Removing the last key {key} also removes Tavily as a search source.',
      tavilyRemoved: 'Removed Tavily key {key}.',
      channelsTitle: 'Channels with insufficient balance', channelsHint: 'These channels are excluded from the plugin’s automatic routing until 04:00 Beijing time each day. Restore a channel after topping up; another insufficient-balance error will pause it again.',
      channelsEmpty: 'No channels are paused for insufficient balance.', channelBlocked: 'Insufficient balance · Paused today', channelDetected: 'Detected (Beijing time): {time}',
      channelRecover: 'Restore selection', channelRecovered: '{name} is available for subsequent requests again.', channelRefresh: 'Refresh status', channelAccount: '{name} · account {id}',
      gatewayOnline: 'Gateway online {version}', gatewayOffline: 'Gateway offline', gatewayChecking: 'Checking gateway…',
      programVersion: 'Magpie {version}', programMissing: 'Magpie not downloaded', programUpgrade: 'Update to {version}',
      groupProgram: 'Magpie program', groupMagpieSettings: 'Magpie settings', groupMagpieSettingsHint: 'Written straight into Magpie’s own settings; the same options as its Settings › General.', groupDsh: 'DSH',
      connectionHint: 'Click “Save and sync” to apply changes here.',
      updateTitle: 'Plugin update', updateChecking: 'Checking for updates…', updateCheck: 'Check for updates',
      updateCheckFailed: 'Update check failed: {reason}', updateCurrent: 'Running version: ', updateLatestVersion: 'Latest on npm: ',
      updateUpToDate: 'Up to date', updateAvailable: 'Update available', updatePendingRestart: 'Restart pending',
      updateNow: 'Update to v{version}', updateUnsupported: 'This DSH version lacks the official plugin update API. Upgrade DSH or reinstall the exact version below from the Plugins page.',
      updatePinnedTitle: 'Install an exact version', updatePinnedHint: 'Copy the package and version below. On this plugin’s Plugins page, first turn off the “Magpie models” component, then uninstall the plugin (DSH refuses to uninstall it while it runs), add it again, and turn the component back on. Keep the plugin data.',
      updateLinked: 'This plugin was installed from a local directory (file:). Update its checkout and run install-plugins.cmd again, or install from npm for one-click updates.',
      updateManaged: 'DSH manages this plugin. Use the host to manage its version.',
      updateNoCompatible: 'The official plugin manager offers no compatible stable update.',
      updateNotUpdatable: 'The official plugin manager cannot update this installation. Check its source on the Plugins page.',
      updateManagerFailed: 'Official plugin manager check failed: {reason}',
      updateRunning: 'Updating…',
      updateCheckingTarget: 'Checking the target version…', updateRemoving: 'Removing the previous version…', updateInstalling: 'Installing the new version…', updateRestoring: 'Restoring the previous version…',
      updateSucceeded: 'Updated to v{version}.', updateRestartHint: 'Restart DSH to apply it.',
      updateFailed: 'Update failed: {reason}',
      updateRestoreFailed: 'Restoring the previous version failed: {reason}. Check and reinstall on the Plugins page.',
      updateUnknown: 'The update outcome could not be confirmed. Check the installed version on the Plugins page before retrying.',
      updateInUse: 'DSH cannot remove this plugin while it runs (bundle-in-use). Nothing new was installed and the current version keeps running. Reinstall the exact version below by hand.',
      updateReselectFailed: 'When DSH refused the removal it had already taken this plugin off the enabled list, and putting it back failed: {reason}. Enable the plugin again on the Plugins page before restarting DSH.',
      updateCancelled: 'Update cancelled.', updateRolledBack: 'Update rolled back; the plugin stays at v{version}.',
      updateSaveFirst: 'Save or discard model edits before updating the plugin.', updateWait: 'Wait for the current operation before updating the plugin.',
    };
    // 本插件的 npm 包名：DSH 插件管理器按它定位 profile 中的依赖。
    const PACKAGE_NAME = '@zhiqiangme/dsh-magpie';
    // 宿主半侧的版本检查路由（lib/web.js），?force=1 绕过它的 10 分钟缓存。
    const VERSION_PATH = '/plugins/dsh-magpie/version';
    // 官方 listVersions 每次要在宿主上跑 1 + 最多 20 次 `pnpm view`（versionListLimit 默认 20），
    // 所以结果按已装版本缓存，时长与 version 路由一致；「检查更新」绕过缓存。
    const VERSION_LIST_TTL_MS = 10 * 60 * 1000;
    // 官方 updateBundle 经 `plugin-manager/update-state` 报的阶段 → 文案 key。
    const UPDATE_STEPS = { checking: 'updateCheckingTarget', removing: 'updateRemoving', installing: 'updateInstalling', restoring: 'updateRestoring' };
    // 交给 updateBundle 的必须是明确的 semver，不接受标签与范围。
    const EXACT_VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
    // 宿主侧栏契约：sidebar.panellist 提供入口行，keyed main 槽位提供整页。
    const PANEL_ID = 'dsh-magpie';
    // Magpie 的入口排在宿主「插件」与「自动化任务」之间。
    const PANEL_ORDER = 2;
    const WEB_UI_ENTRY = '/plugins/dsh-magpie/ui/';
    const PAGE_VIEW_STORAGE_KEY = 'dsh-magpie:page-view';
    const SIDEBAR_MODES = { auto: 'sidebarAuto', always: 'sidebarAlways', never: 'sidebarNever' };
    // 客户端可能先于服务端路由就绪；读取已保存配置失败时短暂重试，仍失败则不显示入口。
    const CONFIG_RETRIES = 5;
    const CONFIG_RETRY_MS = 2000;
    // 标题处的网关状态定时刷新；本机请求很轻，15 秒足够反映 Magpie 被打开或关闭。
    const STATUS_POLL_MS = 15000;
    // 模型行的稳定 key：草稿里同一模型换了对象（编辑、勾选）也沿用原 key，排序动画才能认出是同一行。
    const rowKeys = new WeakMap();
    let nextRowKey = 0;
    const keyOf = (row) => { if (!rowKeys.has(row)) rowKeys.set(row, `m${++nextRowKey}`); return rowKeys.get(row); };
    const keepKey = (previous, next) => { rowKeys.set(next, keyOf(previous)); return next; };
    // 草稿随编辑变化，另存一份已保存清单用于稳定置顶。即时开关会重建已保存行，
    // 这时按 ID 接回旧 key，草稿里已取消但尚未保存的模型才不会因对象换了一批而提前下移。
    const withSavedModels = (value, previous) => {
      const oldModels = previous?.savedModels ?? previous?.config?.models ?? [];
      const oldById = new Map(oldModels.map((row) => [row.id, row]));
      for (const row of value.config.models) if (oldById.has(row.id)) keepKey(oldById.get(row.id), row);
      return { ...value, savedModels: value.config.models };
    };
    // 排序后各行滑到新位置的时长；拖动中让位的过渡写在样式里，两者保持一致。
    const REORDER_MS = 200;
    const TABS = [['models', 'tabModels'], ['autoRoute', 'tabAutoRoute'], ['channels', 'tabChannels'], ['switches', 'tabSwitches'], ['connection', 'tabConnection'], ['webSearch', 'tabWebSearch'], ['preferences', 'tabPreferences'], ['updates', 'tabUpdates']];
    // 卡片在插件设置和侧栏页面各自挂载；读取或保存后经此通知侧栏按已保存的配置重新判断入口。
    const savedConfig = { value: undefined, listeners: new Set() };
    function publishConfig(config) {
      savedConfig.value = config;
      for (const listener of savedConfig.listeners) listener();
    }
    function readPageView() {
      try { return window.localStorage?.getItem(PAGE_VIEW_STORAGE_KEY) === 'web' ? 'web' : 'settings'; }
      catch { return 'settings'; }
    }
    function writePageView(view) {
      try { window.localStorage?.setItem(PAGE_VIEW_STORAGE_KEY, view === 'web' ? 'web' : 'settings'); }
      catch { /* 忽略受限存储环境。 */ }
    }
    // 侧栏整页记住上次打开的是插件设置页还是内嵌 Magpie 网页，首次默认打开插件设置页。
    const pageViewStore = { value: undefined, listeners: new Set() };
    function getPageView() {
      if (pageViewStore.value === undefined) pageViewStore.value = readPageView();
      return pageViewStore.value;
    }
    function setPageView(next) {
      const value = next === 'web' ? 'web' : 'settings';
      pageViewStore.value = value;
      writePageView(value);
      for (const listener of pageViewStore.listeners) listener(value);
    }
    // Magpie 自动/手动升级重启完成后通知内嵌网页重新连接。
    const webReloadListeners = new Set();
    function notifyWebReload() {
      for (const listener of webReloadListeners) listener();
    }
    /** 正在查看的页面不收起入口，避免保存后侧栏没有选中项；离开后再按设置判断。配置未知时不显示。 */
    function sidebarVisible(config, active) {
      if (active) return true;
      if (!config) return false;
      const mode = config.sidebarEntry ?? 'auto';
      return mode === 'always' || (mode === 'auto' && !config.models?.length);
    }

    async function versionRequest(url) {
      const response = await fetch(url, { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.reason || `HTTP ${response.status}`);
      return payload;
    }
    // 宿主的列表页和详情页共用滚动容器且切换时不归零，从滚动过的列表点进来会停在页面中下部。
    // 面板在每个详情页首次挂载时滚回顶部；WeakSet 避免同一页内重新挂载时打断用户滚动。
    // data-plugin-config 只在配置页上（bundle 页的 section、行页的 detailSections），其他页面直接跳过。
    const openedPages = new WeakSet();
    function showPanelFromTop(element) {
      const page = element?.closest('[data-plugin-config]');
      if (!page || openedPages.has(page)) return;
      openedPages.add(page);
      // 滚动容器的类名由宿主打包生成，不依赖它：对不滚动的祖先赋值没有效果。
      for (let node = page.parentElement; node; node = node.parentElement) node.scrollTop = 0;
    }

    const CSS = `
      /* DSH 详情页把 README 排在面板上方，且不提供排序参数；order 把面板提到 README 前。宿主改 DOM 后规则不再命中，面板退回 README 下方。 */
      [data-plugin-detail="@zhiqiangme/dsh-magpie"] section[data-plugin-config]{order:-1}
      .dsm-mp{--mp-fg:var(--dsw-alias-label-primary,#0f1115);--mp-muted:var(--dsw-alias-label-secondary,#61666b);--mp-faint:var(--dsw-alias-label-tertiary,#81858c);--mp-dimmed:var(--dsw-alias-label-dimmed,#a0a5ad);
        --mp-border:var(--dsw-alias-border-l2,#0000001a);--mp-border-soft:var(--dsw-alias-border-l1,#0000000a);--mp-bg:var(--dsw-alias-bg-layer-2,#fff);--mp-raised:var(--dsw-alias-button-elevated-fill,#fff);
        --mp-fill:var(--dsw-alias-interactive-bg-hover,#2631480f);--mp-hover:var(--dsw-alias-interactive-bg-active,#2631481a);--mp-accent:var(--dsw-alias-state-business-primary,#4176e6);
        --mp-ok:var(--dsw-alias-state-success-primary,#22c55e);--mp-warn:var(--dsw-alias-state-warn-primary,#f59e0b);--mp-error:var(--dsw-alias-state-error-primary,#dc2626);
        color:var(--mp-fg);border:1px solid var(--mp-border);border-radius:12px;background:var(--mp-bg);font-size:13px;line-height:1.55;box-sizing:border-box;min-width:0}
      .dsm-mp *{box-sizing:border-box}.dsm-mp p{margin:0}.dsm-mp h3,.dsm-mp h4{margin:0}.dsm-mp .muted{color:var(--mp-muted)}.dsm-mp .error{color:var(--mp-error)}
      .dsm-mp .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.dsm-mp .spread{justify-content:space-between}
      .dsm-mp button{border:1px solid var(--mp-border);border-radius:8px;padding:5px 12px;background:transparent;color:inherit;font:inherit;line-height:20px;cursor:pointer;white-space:nowrap}
      .dsm-mp button:hover:not(:disabled){background:var(--mp-fill)}.dsm-mp button:disabled{color:var(--mp-dimmed);cursor:default}
      .dsm-mp button:focus-visible,.dsm-mp input:focus-visible,.dsm-mp select:focus-visible{outline:2px solid var(--mp-accent);outline-offset:1px}
      /* 沿用 DSH 自家主按钮的配色令牌（深色主题为浅底深字）。宿主的 brand-primary-invert 与 brand-primary 同值，不能当文字色。 */
      .dsm-mp button.primary{background:var(--dsw-alias-button-primary-fill,#0f1115);border-color:transparent;color:var(--dsw-alias-label-primary-foreground,#fff);font-weight:500}
      .dsm-mp button.primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#43454a)}.dsm-mp button.primary:disabled{background:var(--mp-fill);color:var(--mp-dimmed)}
      .dsm-mp button.ghost{border-color:transparent;padding:3px 8px;color:var(--mp-muted)}.dsm-mp button.ghost:hover:not(:disabled){color:var(--mp-fg)}.dsm-mp button.danger{color:var(--mp-error)}
      .dsm-mp input:not([type=checkbox]),.dsm-mp select{width:100%;min-width:0;padding:6px 10px;border:1px solid var(--mp-border);border-radius:8px;background:transparent;color:inherit;font:inherit;line-height:20px}
      .dsm-mp select option{background:var(--mp-bg);color:var(--mp-fg)}.dsm-mp input::placeholder{color:var(--mp-faint)}
      .dsm-mp input[type=checkbox]{accent-color:var(--mp-accent)}
      .dsm-mp .switch{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:34px;height:20px;margin:0;border-radius:999px;background:var(--dsw-alias-border-l4,#00000029);cursor:pointer;transition:background .2s}
      /* 滑块用回弹曲线；按住时横向拉长（见动效段），松手再弹到位。 */
      .dsm-mp .switch::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px #0000004d;transition:transform .28s var(--mp-spring),width .15s ease}
      .dsm-mp .switch:checked{background:var(--mp-accent)}.dsm-mp .switch:checked::after{transform:translateX(14px)}.dsm-mp .switch:disabled{opacity:.45;cursor:default}
      .dsm-mp .segmented{display:inline-flex;gap:2px;padding:2px;border-radius:8px;background:var(--mp-fill)}
      .dsm-mp .segmented button{border:0;border-radius:6px;padding:3px 10px;color:var(--mp-muted)}.dsm-mp .segmented button:hover:not(:disabled){background:transparent;color:var(--mp-fg)}
      .dsm-mp .segmented button.active{background:var(--mp-raised);color:var(--mp-fg);box-shadow:0 1px 2px #0000001f}.dsm-mp .segmented button.active:hover:not(:disabled){background:var(--mp-raised)}
      .dsm-mp .segmented .seg-custom{position:relative;display:inline-flex;align-items:center;gap:2px;border-radius:6px;padding:3px 8px;color:var(--mp-fg);line-height:20px;cursor:text}
      .dsm-mp .segmented .seg-custom.active{background:var(--mp-raised);box-shadow:0 1px 2px #0000001f}
      .dsm-mp .segmented .seg-custom.invalid{box-shadow:inset 0 0 0 1px var(--mp-error)}
      .dsm-mp .segmented .seg-custom:focus-within{outline:2px solid var(--mp-accent);outline-offset:1px}
      .dsm-mp .segmented .seg-custom.invalid:focus-within{outline-color:var(--mp-error)}
      .dsm-mp .segmented .seg-custom input{width:42px;padding:0;border:0;border-radius:0;background:transparent;color:inherit;font:inherit;line-height:20px;text-align:right;font-variant-numeric:tabular-nums}
      .dsm-mp .segmented .seg-custom input:focus-visible{outline:none}
      .dsm-mp .segmented .seg-custom input:disabled{color:var(--mp-dimmed);cursor:default}
      .dsm-mp .segmented .seg-custom:has(input:disabled){color:var(--mp-dimmed);cursor:default}
      .dsm-mp .segmented .seg-custom .seg-unit{color:var(--mp-muted);user-select:none}
      .dsm-mp .head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:18px 20px 14px}
      .dsm-mp .title{display:flex;align-items:center;gap:8px}.dsm-mp .title svg{color:var(--mp-accent)}.dsm-mp h3{font-size:16px;font-weight:600}
      .dsm-mp .head-desc{margin-top:4px;color:var(--mp-muted);font-size:12px}
      .dsm-mp .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
      .dsm-mp .chip{display:inline-flex;align-items:center;gap:6px;padding:1px 9px;border:0;border-radius:999px;background:var(--mp-fill);color:var(--mp-muted);font-size:12px;line-height:20px}
      /* 状态色写在 color 上、底色取 currentColor：动效里的扩散光圈同样取 currentColor，状态切换时颜色整体过渡。 */
      .dsm-mp .chip .dot{width:6px;height:6px;border-radius:50%;color:var(--mp-faint);background:currentColor;transition:color .3s ease}.dsm-mp .chip.ok .dot{color:var(--mp-ok)}.dsm-mp .chip.off .dot{color:var(--mp-error)}
      .dsm-mp button.chip{padding:1px 9px;border:0}.dsm-mp button.chip:hover:not(:disabled){background:var(--mp-hover);color:var(--mp-fg)}.dsm-mp .chip .new{color:var(--mp-accent)}
      /* 横向滚动会连带裁掉纵向溢出：底线不能画在边框上（bottom:-1px 会多出 1px 纵向滚动、选中线只露一半），
         改用内阴影画分隔线，选中线压在它上面；焦点框也收进按钮内，免得上下两边被裁掉。 */
      .dsm-mp .tabs{display:flex;gap:2px;padding:0 14px;box-shadow:inset 0 -1px 0 var(--mp-border);overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
      .dsm-mp .tabs button.tab{position:relative;border:0;border-radius:0;padding:8px 10px 9px;background:transparent;color:var(--mp-muted);font-weight:500}
      .dsm-mp .tabs button.tab:hover{background:transparent;color:var(--mp-fg)}.dsm-mp .tabs button.tab:focus-visible{outline-offset:-2px}
      .dsm-mp .tabs button.tab[aria-selected=true]{color:var(--mp-fg)}.dsm-mp .tabs button.tab[aria-selected=true]::after{content:"";position:absolute;left:10px;right:10px;bottom:0;height:2px;border-radius:2px;background:var(--mp-fg)}
      .dsm-mp .tab .count{display:inline-block;margin-left:6px;padding:0 6px;border-radius:999px;background:var(--mp-fill);font-size:11px;font-weight:400}
      .dsm-mp .tab .mark{display:inline-block;width:6px;height:6px;margin-left:6px;border-radius:50%;color:var(--mp-accent);background:currentColor;vertical-align:2px}
      .dsm-mp .panel{padding:16px 20px 20px;min-width:0}
      .dsm-mp .row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid var(--mp-border-soft)}
      .dsm-mp .row:last-child{border-bottom:0}.dsm-mp label.row{cursor:pointer}
      .dsm-mp .row-text{display:flex;flex-direction:column;gap:2px;min-width:0}.dsm-mp .row-title{font-weight:500}.dsm-mp .row-hint{color:var(--mp-muted);font-size:12px}.dsm-mp .row-control{flex:none}
      .dsm-mp .search-results{margin-top:16px;overflow-wrap:anywhere}.dsm-mp .search-results h4{font-weight:600}
      .dsm-mp .search-results ol{padding-inline-start:24px;margin:8px 0 0;list-style:decimal}.dsm-mp .search-results li{padding:8px 0}
      .dsm-mp .search-results a{display:block;color:var(--mp-accent);text-decoration:underline}.dsm-mp .search-result-text{white-space:pre-wrap;margin-top:4px}
      .dsm-mp .group{display:flex;flex-direction:column;gap:2px;margin:22px 0 2px;font-size:12px;font-weight:600;color:var(--mp-faint)}.dsm-mp .group:first-child{margin-top:0}
      .dsm-mp .group span{font-weight:400}
      .dsm-mp .hint{margin-top:6px;color:var(--mp-muted);font-size:12px}
      .dsm-mp .notice{margin-top:12px;padding:8px 12px;border-radius:8px;background:var(--mp-fill);overflow-wrap:anywhere}
      .dsm-mp .notice.error{color:var(--mp-error);background:color-mix(in srgb,var(--mp-error) 12%,transparent)}
      .dsm-mp .fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}
      .dsm-mp label.field{display:flex;flex-direction:column;gap:6px;min-width:0;font-weight:500}.dsm-mp label.field input,.dsm-mp label.field select{font-weight:400}
      .dsm-mp .toolbar{display:flex;align-items:center;gap:8px;margin-top:14px}.dsm-mp .toolbar .search{flex:1;min-width:160px}
      .dsm-mp .list-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:14px;padding:0 4px 6px;border-bottom:1px solid var(--mp-border-soft)}
      .dsm-mp .list-head .count{font-weight:600}.dsm-mp .list-actions{display:flex;align-items:center;gap:2px;flex-wrap:wrap}
      .dsm-mp .list-actions .category-filter{width:auto;min-width:128px;max-width:180px;padding:3px 8px;line-height:20px}
      .dsm-mp .divider{width:1px;height:14px;margin:0 6px;background:var(--mp-border)}
      .dsm-mp .empty{margin-top:12px;padding:28px 16px;border:1px dashed var(--mp-border);border-radius:10px;text-align:center;color:var(--mp-muted)}
      .dsm-mp .model-list{margin-top:6px;display:flex;flex-direction:column;gap:2px}.dsm-mp .model{border:1px solid transparent;border-radius:8px;min-width:0}
      .dsm-mp .model:hover,.dsm-mp .model.expanded{background:var(--mp-fill)}.dsm-mp .model.expanded{border-color:var(--mp-border)}
      .dsm-mp .model-header{display:flex;align-items:center;gap:6px;padding:5px 8px;min-width:0;min-height:40px}.dsm-mp .model-select{display:flex;align-items:center;gap:10px;min-width:0;cursor:pointer}
      .dsm-mp .model-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dsm-mp .model input[type=checkbox]{margin:0;flex:none}
      .dsm-mp .model-drag{padding:3px;flex:none;border-color:transparent;background:transparent;cursor:grab;line-height:1;color:var(--mp-faint)}.dsm-mp .model-drag:active{cursor:grabbing}.dsm-mp .model-drag svg{display:block;width:16px;height:20px;pointer-events:none}
      .dsm-mp .model-list{position:relative}.dsm-mp .model-list.sorting .model{transition:transform .2s cubic-bezier(.2,.8,.2,1)}
      .dsm-mp .model-list.sorting .model:hover:not(.dragging){background:transparent}
      .dsm-mp .model.dragging{position:relative;z-index:1;border-style:dashed;border-color:var(--mp-accent);background:color-mix(in srgb,var(--mp-accent) 8%,transparent)}
      .dsm-mp .model.dragging>*{opacity:.35}
      .dsm-mp .model-toggle{padding:4px 6px;line-height:1;border-color:transparent;background:transparent;flex:none;color:var(--mp-faint)}.dsm-mp .model-toggle svg{display:block;width:16px;height:16px;transition:transform .2s var(--mp-ease)}.dsm-mp .model-toggle[aria-expanded=true] svg{transform:rotate(90deg)}
      .dsm-mp .model-badges{display:flex;gap:6px;margin-left:auto;flex:none}.dsm-mp .badge{padding:0 6px;border-radius:4px;background:var(--mp-fill);color:var(--mp-muted);font-size:11px;line-height:18px;white-space:nowrap}
      .dsm-mp .model-actions{display:flex;gap:4px;flex:none;margin-left:auto}.dsm-mp .model-badges+.model-actions{margin-left:4px}.dsm-mp .model-actions button{padding:2px 8px;border-color:transparent;font-size:12px}
      .dsm-mp .model-details{padding:0 12px 12px;min-width:0}.dsm-mp .model-details[hidden]{display:none}.dsm-mp .model-details label:not(.field){display:flex;align-items:center;gap:8px;align-self:end;padding-bottom:7px}
      .dsm-mp .route-list{margin-top:6px;display:flex;flex-direction:column;gap:2px}
      .dsm-mp .route-item{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:8px;cursor:pointer;transition:background-color .15s ease}
      .dsm-mp .route-item.custom-route-item{cursor:default}
      .dsm-mp .route-item:hover{background:var(--mp-fill)}.dsm-mp .route-item input[type=checkbox]{margin:0;flex:none}
      .dsm-mp .route-item-text{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}
      .dsm-mp .route-item-title{display:flex;align-items:center;gap:6px;min-width:0;font-weight:500}
      .dsm-mp .route-item-title code{color:var(--mp-muted);font-size:11px;font-weight:400}
      .dsm-mp .route-badges{display:flex;align-items:center;gap:6px;margin-left:auto;flex:none}
      .dsm-mp .route-controls{display:flex;align-items:center;gap:8px;margin-left:auto;flex:none}
      .dsm-mp .segmented.compact button{padding:2px 8px;font-size:12px;line-height:18px}
      .dsm-mp .route-conflict{color:var(--mp-warn)}
      .dsm-mp .badge.routed{background:color-mix(in srgb,var(--mp-accent) 14%,transparent);color:var(--mp-accent)}
      .dsm-mp .route-preview{margin-top:16px;padding-top:12px;border-top:1px solid var(--mp-border-soft);interpolate-size:allow-keywords}
      .dsm-mp .route-preview summary{cursor:pointer;color:var(--mp-muted);font-size:12px;font-weight:500}.dsm-mp .route-preview summary:hover{color:var(--mp-fg)}
      .dsm-mp .route-preview::details-content{block-size:0;overflow:hidden;transition:block-size .25s var(--mp-ease),content-visibility .25s allow-discrete}
      .dsm-mp .route-preview[open]::details-content{block-size:auto}
      .dsm-mp .route-preview-list{margin-top:8px;display:flex;flex-direction:column;gap:4px}
      .dsm-mp .route-preview-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 8px;border-radius:6px;background:var(--mp-fill);font-size:12px}
      .dsm-mp .route-preview-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .dsm-mp .route-preview-meta{display:flex;align-items:center;gap:6px;flex:none;color:var(--mp-muted)}
      .dsm-mp .route-rules{margin-top:14px}
      .dsm-mp .mp-dialog-backdrop{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;padding:16px;background:rgb(0 0 0 / .45);animation:dsm-mp-fade .18s var(--mp-ease) backwards}
      .dsm-mp .mp-dialog{width:100%;max-width:380px;padding:18px 20px;border:1px solid var(--mp-border);border-radius:12px;background:var(--mp-bg);box-shadow:0 16px 40px rgb(0 0 0 / .32);animation:dsm-mp-rise .2s var(--mp-ease) backwards}
      .dsm-mp .mp-dialog h4{font-size:15px;font-weight:600}
      .dsm-mp .mp-dialog p{margin-top:8px;color:var(--mp-muted)}
      .dsm-mp .mp-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
      .dsm-mp .backend+.plugin-update{margin-top:22px;padding-top:18px;border-top:1px solid var(--mp-border)}.dsm-mp .block h4{font-size:14px;font-weight:600}
      .dsm-mp .versions{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:8px;color:var(--mp-muted)}.dsm-mp .versions strong{color:var(--mp-fg);font-weight:500}
      .dsm-mp .backend .bar{margin-top:12px}.dsm-mp .backend-path{overflow-wrap:anywhere}.dsm-mp .backend progress{display:block;width:100%;height:6px;margin-top:10px;accent-color:var(--mp-accent)}
      .dsm-mp .plugin-update p{margin-top:8px;overflow-wrap:anywhere}.dsm-mp .plugin-update-title{font-size:14px;font-weight:600;margin-right:auto}
      .dsm-mp .foot{position:relative;z-index:1;padding:12px 20px;border-top:1px solid var(--mp-border);border-radius:0 0 12px 12px;background:var(--mp-bg)}
      /* 贴底时保留底部圆角：下面延续的是卡片本身，圆角外侧要盖成页面底色（DSH 中栏为 bg-base）才看得出来。
         fixed 自成层叠上下文，::before 垫底会盖住栏的背景，所以改用外阴影：只画在边框外，下移 6px 让顶边与栏对齐，
         两侧多出的 6px 落在页面内边距上；扩展 6px 足以盖满 12px 圆角外侧（至少需 12×(√2−1)≈5px）。
         第二层是向上的柔和投影，提示栏下面还压着卡片内容；收缩 16px 让它不越过两侧，也就碰不到盖圆角的那层。 */
      .dsm-mp .foot[data-docked]{position:fixed;bottom:0;z-index:10;border:1px solid var(--mp-border);box-shadow:0 6px 0 6px var(--dsw-alias-bg-base,#fff),0 -10px 24px -16px rgb(0 0 0 / .55)}
      .dsm-mp .foot .notice{margin:0 0 10px}.dsm-mp .foot .error:not(.notice){margin:0 0 10px}
      .dsm-mp .state{display:inline-flex;align-items:center;gap:8px;color:var(--mp-muted)}.dsm-mp .state::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--mp-ok)}
      .dsm-mp .state.dirty{color:var(--mp-fg);font-weight:500}.dsm-mp .state.dirty::before{background:var(--mp-warn)}
      /* 侧栏整页：设置视图居中限宽 960px，内嵌 Magpie 页面铺满剩余视口并在顶部留出返回与操作栏。 */
      .dsm-mp-page{box-sizing:border-box;height:100%;min-height:0;display:flex;flex-direction:column}
      .dsm-mp-page-settings{box-sizing:border-box;flex:1;min-height:0;overflow-y:auto;padding:calc(28px + var(--dsh-frame-top-clearance,0px)) max(clamp(16px,4vw,48px),calc((100% - 960px) / 2)) 32px}
      .dsm-mp-page-settings[hidden],.dsm-mp-web[hidden]{display:none}
      .dsm-mp-web{box-sizing:border-box;flex:1;min-height:0;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#0f1115);font-size:13px}
      .dsm-mp-web-bar{box-sizing:border-box;flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:calc(6px + var(--dsh-frame-top-clearance,0px)) 14px 6px;border-bottom:1px solid var(--dsw-alias-border-l2,#0000001a);background:var(--dsw-alias-bg-layer-2,#fff)}
      .dsm-mp-web-bar .bar{display:flex;align-items:center;gap:8px}
      .dsm-mp-web-title{display:inline-flex;align-items:center;gap:6px;font-weight:600;color:var(--dsw-alias-label-secondary,#61666b)}
      .dsm-mp-web-title svg{color:var(--dsw-alias-state-business-primary,#4176e6)}
      .dsm-mp-web button{border:1px solid var(--dsw-alias-border-l2,#0000001a);border-radius:8px;padding:4px 10px;background:transparent;color:inherit;font:inherit;line-height:20px;cursor:pointer;white-space:nowrap}
      .dsm-mp-web button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#2631480f)}
      .dsm-mp-web button:disabled{opacity:.45;cursor:default}
      .dsm-mp-web button[aria-busy=true]{display:inline-flex;align-items:center;gap:6px}
      .dsm-mp-web button[aria-busy=true]::before,.dsm-mp-web .loading::before{content:"";flex:none;width:12px;height:12px;border:1.5px solid currentColor;border-right-color:transparent;border-radius:50%;animation:dsm-mp-spin .7s linear infinite}
      .dsm-mp-web .loading{display:flex;align-items:center;gap:8px;margin:0}
      .dsm-mp-web-body{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
      .dsm-mp-frame{flex:1;width:100%;height:100%;border:0;display:block;background:transparent}
      .dsm-mp-web-state{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;color:var(--dsw-alias-label-secondary,#61666b)}
      .dsm-mp-web-state .bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center}
      .dsm-mp-web-state .error{margin:0;color:var(--dsw-alias-state-error-primary,#dc2626);max-width:480px}
      @media(max-width:640px){.dsm-mp .head,.dsm-mp .panel,.dsm-mp .foot{padding-left:14px;padding-right:14px}.dsm-mp .fields{grid-template-columns:minmax(0,1fr)}
        .dsm-mp .row:has(.segmented){flex-wrap:wrap}.dsm-mp .custom-route-item{flex-wrap:wrap}.dsm-mp .toolbar{flex-wrap:wrap}.dsm-mp .toolbar .search{flex-basis:100%}.dsm-mp .model-badges{display:none}.dsm-mp .model-select{flex:1}}
      /* ---- 动效 ----
         只动 opacity / transform / 颜色 / 阴影 / 裁切，单段不超过 .4s。入场一律 backwards 填充：错峰延迟期间停在首帧，播完不残留样式。
         不加 hook（测试的假 React 按调用顺序分配 useState 槽位）：要重播就换元素的 key，让 React 重建节点。
         卡片本身只淡入不位移：transform 会让贴底保存栏的 position:fixed 改以卡片为参照。 */
      @keyframes dsm-mp-fade{from{opacity:0}}
      @keyframes dsm-mp-rise{from{opacity:0;transform:translateY(6px)}}
      @keyframes dsm-mp-drop{from{opacity:0;transform:translateY(-4px)}}
      @keyframes dsm-mp-pop{50%{transform:scale(1.18)}}
      @keyframes dsm-mp-spin{to{transform:rotate(1turn)}}
      @keyframes dsm-mp-breathe{50%{opacity:.35}}
      @keyframes dsm-mp-ring{from{box-shadow:0 0 0 0 color-mix(in srgb,currentColor 60%,transparent)}to{box-shadow:0 0 0 5px transparent}}
      @keyframes dsm-mp-reveal{from{clip-path:inset(0 0 100% 0)}}
      /* ease 是"快出慢停"的减速曲线，与排序 FLIP 相同；spring 末段越过终点约 10% 再回落，只给开关、勾选这类小部件用。 */
      .dsm-mp{--mp-ease:cubic-bezier(.2,.8,.2,1);--mp-spring:cubic-bezier(.34,1.56,.64,1);animation:dsm-mp-fade .3s var(--mp-ease) backwards}
      .dsm-mp button{transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease,transform .12s ease}
      .dsm-mp .model{transition:background-color .15s ease,border-color .15s ease}.dsm-mp .state::before{transition:background-color .3s ease}
      /* 网关状态点：在线慢心跳，检查中呼吸，离线保持静止，不让故障看起来像在"活动"。「更新」页签上的提醒点同样扩散。 */
      .dsm-mp .chip.ok .dot{animation:dsm-mp-ring 2.4s var(--mp-ease) infinite}
      .dsm-mp .chip:not(.ok):not(.off) .dot{animation:dsm-mp-breathe 1.2s ease-in-out infinite}
      .dsm-mp .tab .mark{animation:dsm-mp-ring 2s var(--mp-ease) infinite}
      /* 面板以页签为 key，换页签时整块重建，内容逐块浮现；最多错开 5 档（200ms），长面板也不拖沓。
         错峰用 sibling-index()（DSH 的 Chromium 已支持；不认识时整条 animation-delay 作废，退化为同时出现）。 */
      .dsm-mp .panel>*{animation:dsm-mp-rise .32s var(--mp-ease) backwards;animation-delay:calc(min(sibling-index() - 1, 5) * 40ms)}
      /* 计数的 key 跟着值走：值一变就重建，页签上的数字轻弹一下，列表头的勾选数从下方滑入。 */
      .dsm-mp .tab .count{animation:dsm-mp-pop .24s var(--mp-spring)}
      .dsm-mp .list-head .count{animation:dsm-mp-rise .24s var(--mp-ease) backwards}
      /* 展开详情自上而下揭开，时长与曲线同 FLIP（REORDER_MS）：下方各行滑下去多少，详情就正好露出多少，滑动的行不会压在新露出的输入框上。 */
      .dsm-mp .model-details{animation:dsm-mp-reveal .2s var(--mp-ease)}
      /* 每行的「删除」平时收起，悬停、键盘聚焦或展开该行时出现；触屏没有悬停，照常显示。 */
      .dsm-mp .model-actions{transition:opacity .15s ease}
      @media (hover:hover){.dsm-mp .model:not(:hover):not(:focus-within):not(.expanded) .model-actions{opacity:0}}
      /* 页签下划线与分段选择的白底改成滑块：锚定到当前选中项，换选项时滑过去。不支持锚点定位时整段不生效，保留各按钮自带的静态样式。
         anchor-scope 把锚点名限定在本控件内：插件页与侧栏页可能各有一张卡片，一张卡片里也有多组分段选择，锚点名不能串到别处。 */
      @supports (anchor-name:--a) and (anchor-scope:--a){
        .dsm-mp .tabs{position:relative;anchor-scope:--dsm-mp-tab}
        .dsm-mp .tabs::before{content:"";position:absolute;position-anchor:--dsm-mp-tab;left:calc(anchor(left) + 10px);right:calc(anchor(right) + 10px);bottom:anchor(bottom);height:2px;border-radius:2px;background:var(--mp-fg);transition:left .3s var(--mp-ease),right .3s var(--mp-ease)}
        .dsm-mp .tabs button.tab[aria-selected=true]{anchor-name:--dsm-mp-tab}.dsm-mp .tabs button.tab[aria-selected=true]::after{content:none}
        .dsm-mp .segmented{position:relative;anchor-scope:--dsm-mp-seg}
        .dsm-mp .segmented::before{content:"";position:absolute;position-anchor:--dsm-mp-seg;inset:anchor(top) anchor(right) anchor(bottom) anchor(left);border-radius:6px;background:var(--mp-raised);box-shadow:0 1px 2px #0000001f;transition:inset .25s var(--mp-ease)}
        .dsm-mp .segmented button,.dsm-mp .segmented .seg-custom{position:relative}
        .dsm-mp .segmented button.active,.dsm-mp .segmented button.active:hover:not(:disabled),.dsm-mp .segmented .seg-custom.active{anchor-name:--dsm-mp-seg;background:transparent;box-shadow:none}
        .dsm-mp .segmented .seg-custom.invalid{box-shadow:inset 0 0 0 1px var(--mp-error)}
      }
      /* 按下反馈；开关按住时滑块从 16px 拉宽到 20px，已开启时只右移 10px（34 宽 − 左右各 2 − 20），右缘仍贴边。 */
      .dsm-mp button:active:not(:disabled):not(.tab){transform:scale(.97)}
      .dsm-mp .switch:active:not(:disabled)::after{width:20px}
      .dsm-mp .switch:checked:active:not(:disabled)::after{transform:translateX(10px)}
      /* 勾选时轻弹。只认聚焦中的那个（刚点过或用键盘切换的）：保存、重新载入后整列重建时，已勾选的不会一齐弹。 */
      .dsm-mp .model input[type=checkbox]:checked:focus{animation:dsm-mp-pop .24s var(--mp-spring)}
      /* 提示从上方轻落；有未保存更改时状态点呼吸。 */
      .dsm-mp .notice{animation:dsm-mp-drop .24s var(--mp-ease) backwards}
      .dsm-mp .state.dirty::before{animation:dsm-mp-breathe 1.6s ease-in-out infinite}
      /* 进行中：被点的按钮（aria-busy）与加载中的文字前面加一个转圈。 */
      .dsm-mp button[aria-busy=true]{display:inline-flex;align-items:center;gap:6px}.dsm-mp .loading{display:flex;align-items:center;gap:8px}
      .dsm-mp button[aria-busy=true]::before,.dsm-mp .loading::before{content:"";flex:none;width:12px;height:12px;border:1.5px solid currentColor;border-right-color:transparent;border-radius:50%;animation:dsm-mp-spin .7s linear infinite}
      /* 「插件更新」里的折叠区：展开 / 收起时高度过渡（interpolate-size 允许在 0 与 auto 之间插值）。 */
      .dsm-mp .plugin-update details{interpolate-size:allow-keywords}
      .dsm-mp .plugin-update details::details-content{block-size:0;overflow:hidden;transition:block-size .25s var(--mp-ease),content-visibility .25s allow-discrete}
      .dsm-mp .plugin-update details[open]::details-content{block-size:auto}
      /* 系统开了"减少动态效果"：动画与过渡全部关掉，状态仍靠颜色与文字表达；排序的 FLIP 在脚本里读同一个媒体查询。 */
      @media (prefers-reduced-motion:reduce){.dsm-mp,.dsm-mp *,.dsm-mp *::before,.dsm-mp *::after,.dsm-mp details::details-content,.dsm-mp .route-preview::details-content{animation:none!important;transition:none!important}}
    `;

    async function request(body) {
      const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
      // 路由未注册时宿主返回 HTML；交给调用处换成可读的文案，而不是显示 JSON 解析错误。
      const value = await res.json().catch(() => { throw Object.assign(new Error(`HTTP ${res.status}`), { code: 'INVALID_JSON' }); });
      if (!res.ok || !value.ok) throw new Error(value.reason || `HTTP ${res.status}`);
      return value;
    }
    function moveModel(rows, index, target) {
      const next = [...rows];
      if (index >= 0 && index < next.length && target >= 0 && target < next.length) next.splice(target, 0, ...next.splice(index, 1));
      return next;
    }
    const CONTEXT_LIMIT_PRESETS = [0, 200_000, 500_000, 1_000_000];
    // 自定义输入框固定以 K（千 token，与屏蔽阈值及 DSH 一致）为单位；接受正数及可选 K 后缀，换算为正整数 token。
    function parseContextLimit(raw) {
      const text = String(raw ?? '').trim().replace(/[,\s_]+/g, '');
      if (!text) return null;
      const match = /^(\d+(?:\.\d+)?)k?$/i.exec(text);
      if (!match) return null;
      const value = Math.round(Number(match[1]) * 1_000);
      return Number.isSafeInteger(value) && value >= 1 ? value : null;
    }
    function formatCustomContextK(value) {
      return value > 0 ? String(value / 1_000) : '';
    }
    // 封顶后若为用户自定义的非整百 K 档位（如 350K / 1.5M），徽标如实显示该封顶值，不按百 K 向下归档。
    function formatCappedTokens(value) {
      if (!value) return '';
      if (value >= 1_000_000 && value % 100_000 === 0) return `${value / 1_000_000}M`;
      if (value >= 1_000 && value % 1_000 === 0) return `${value / 1_000}K`;
      return formatTokens(value);
    }
    // 百 K 以上按百 K 向下归档，9xxK 统一显示 1M；仅改徽标，不改保存、过滤或写入 DSH 的精确值。
    function formatTokens(value) {
      if (!value) return '';
      if (value < 1000) return String(value);
      if (value >= 100_000 && value < 1_000_000) return value >= 900_000 ? '1M' : `${Math.floor(value / 100_000) * 100}K`;
      if (value % 1000 === 0) return value >= 1_000_000 ? `${Math.round(value / 1_000_000)}M` : `${value / 1000}K`;
      if (value % 1024 === 0 && value < 1_000_000) return `${value / 1024}K`;
      const rounded = value >= 100_000 ? Math.round(value / 100_000) * 100_000 : Math.round(value / 1000) * 1000;
      return rounded >= 1_000_000 ? `${Math.round(rounded / 1_000_000)}M` : `${rounded / 1000}K`;
    }
    const MINIMAX_ID = /(?:^|[/_-])minimax(?:$|[/_-])/i;
    const MINIMAX_SHORT_MODEL = /^m(?=\d+(?:\.\d+)*(?=$|[\s(_-]))/i;
    function normalizeDisplayName(name, id = '') {
      // 与服务端保持相同别名规则；仅影响展示及排序，不改写上游名称或完整路由 ID。
      let text = String(name ?? '').trim();
      if (id && MINIMAX_ID.test(id)) text = text.replace(MINIMAX_SHORT_MODEL, 'MiniMax M');
      return text.replace(/^deepseek[\s_-]+(?:v4\.1[\s_-]+)?flash(?=$|[\s(_-])/i, 'DeepSeek V4.1 Flash')
        .replace(/^hy4[\s_-]+flash(?=$|[\s(_-])/i, 'Hy4-Flash')
        .replace(/\s*[（(]?\s*预览版\s*[)）]?/g, ' Preview')
        .replace(/([-\s_(])([a-z])/g, (_match, separator, letter) => separator + letter.toUpperCase()).trim();
    }
    // 简称由服务端统一提供；本地派生名称让编辑 ID / 名称时立即预览，不改写手工输入。
    function modelNameParts(row, providers = {}, { fallbackProvider = false } = {}) {
      const name = normalizeDisplayName(row.name || row.id || '', row.id);
      const slash = typeof row.id === 'string' ? row.id.indexOf('/') : -1;
      const provider = slash > 0 ? row.id.slice(0, slash) : '';
      const supplier = provider
        ? (Object.hasOwn(providers, provider) ? providers[provider] : fallbackProvider ? providerLabel(provider, providers) : undefined)
        : undefined;
      if (!supplier) return { base: name, suffix: '' };
      const lower = name.toLowerCase(), tag = supplier.toLowerCase();
      if (lower === tag) return { base: '', suffix: supplier };
      if (lower.endsWith(` ${tag}`)) return { base: name.slice(0, name.length - supplier.length - 1), suffix: supplier };
      return { base: name, suffix: supplier };
    }
    function displayModelName(row, providers = {}) {
      const { base, suffix } = modelNameParts(row, providers);
      return base ? (suffix ? `${base} ${suffix}` : base) : suffix;
    }
    function withoutFreeLabel(name) {
      const next = name.replace(/(?:[\s_-]*[（(]\s*free\s*[)）]|[\s_-]+free)(?=$|[\s_-]*[（(]\s*max\s*[)）]$)/gi, '').trim();
      return next || name.trim();
    }
    function dshModelName(row, providers = {}) {
      const { base, suffix } = modelNameParts(row, providers, { fallbackProvider: true });
      return [withoutFreeLabel(base).replace(/\s+/g, '-'), suffix].filter(Boolean).join(' ');
    }
    function modelProvider(row) {
      const id = String(row?.id ?? '');
      const slash = id.indexOf('/');
      return slash > 0 ? id.slice(0, slash) : '';
    }
    function providerLabel(provider, providers = {}) {
      if (!provider) return '';
      if (Object.hasOwn(providers, provider)) return providers[provider];
      return provider.replace(/(^|[-\s_(])([a-z])/g, (_match, separator, letter) => separator + letter.toUpperCase());
    }
    // 与服务端 lib/auto-route.js 保持一致的同款分组规则，供「按模型路由」和 DSH 预览在草稿态实时计算。
    const AUTO_PREFIX = 'auto:';
    const MODEL_VERSION_SUFFIX = /-(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/;
    const MODEL_TIER_SUFFIX = /(?<=[a-z0-9])(?:[-_]?[(（]\s*(?:free|std)\s*[)）]|[-_]?(?:free|std))$/i;
    const MODEL_PREVIEW_SUFFIX = /[-_\s]*[(（]?\s*(preview|预览版)\s*[)）]?$/i;
    const MODEL_PREVIEW_MARKER = /(?:^|[-_\s(（])(?:preview|预览版)(?=$|[-_\s)）])/i;
    const MODEL_TIER_MARKER = /[-_\s]*[(（]\s*max\s*[)）]$/i;
    const MODEL_FREE_MARKER = /[-_\s]*[(（]\s*free\s*[)）]$/i;
    const MINIMAX_PROVIDER = /^minimax(?:[-_]|$)/i;
    const MINIMAX_SHORT_ID = /^m(?=\d+(?:\.\d+)*(?=$|[-_]))/i;
    const XIAOMI_MIMO_PREFIX = /^xiaomi[\s_-]+(?=mimo(?=$|[\s_.-]))/i;
    const VERSIONLESS_MODEL_NAMES = new Set(['seed-evolving']);
    const MODEL_AUTO_MARKER = /[-_\s]+auto(?=[-_\s]+max$|$)/i;
    const MODEL_NAME_ALIASES = new Map([['豆包-2.1-pro', 'Seed-2.1-Pro'], ['doubao-seed-2.1-pro', 'Seed-2.1-Pro']]);
    function autoBareId(row) { return String(row.id ?? '').replace(/^.*\//, ''); }
    function autoIsPreview(row) {
      return MODEL_PREVIEW_MARKER.test(autoBareId(row).replace(/^auto:/, '')) || MODEL_PREVIEW_MARKER.test(row.name ?? '');
    }
    function autoRouteKey(id) {
      let text = String(id ?? '').trim();
      if (text.startsWith(AUTO_PREFIX)) text = text.slice(AUTO_PREFIX.length);
      const slash = text.indexOf('/');
      const provider = slash > 0 ? text.slice(0, slash) : '';
      if (slash >= 0) text = text.slice(slash + 1);
      text = text.toLowerCase();
      if (MINIMAX_PROVIDER.test(provider)) text = text.replace(MINIMAX_SHORT_ID, 'minimax-m');
      text = text.replace(XIAOMI_MIMO_PREFIX, '');
      const key = text.replace(MODEL_VERSION_SUFFIX, '').replace(MODEL_TIER_SUFFIX, '')
        .replace(MODEL_VERSION_SUFFIX, '').replace(MODEL_PREVIEW_SUFFIX, '-preview').replace(MODEL_AUTO_MARKER, '');
      return key.replace(/-+$/, '') || key;
    }
    function autoBaseName(row) {
      const name = modelNameParts(row, {}).base.replace(MODEL_TIER_MARKER, '').trim();
      const text = name.includes('/') ? autoBareId(row) : name;
      const base = /[a-z0-9]/i.test(text) ? text : autoBareId(row);
      let clean = normalizeDisplayName(base, row.id).replace(XIAOMI_MIMO_PREFIX, '');
      let previous;
      do {
        previous = clean;
        clean = clean.replace(MODEL_TIER_MARKER, '').replace(MODEL_FREE_MARKER, '').trim();
      } while (clean !== previous);
      clean = clean.replace(MODEL_AUTO_MARKER, '').replace(MODEL_PREVIEW_SUFFIX, '-Preview');
      clean = clean.replace(/-+$/, '').trim() || clean;
      if (autoIsPreview(row) && !MODEL_PREVIEW_MARKER.test(clean)) clean += '-Preview';
      return MODEL_NAME_ALIASES.get(clean.toLowerCase().replace(/[\s_]+/g, '-')) ?? clean;
    }
    function autoEntrySlug(row) {
      return autoBaseName(row).toLowerCase().replace(/[\s_]+/g, '-').replace(MODEL_VERSION_SUFFIX, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
    }
    function autoNameKey(row) {
      const text = autoEntrySlug(row).replace(MODEL_TIER_SUFFIX, '').replace(MODEL_VERSION_SUFFIX, '').replace(MODEL_PREVIEW_SUFFIX, '-preview');
      return /\d/.test(text) || VERSIONLESS_MODEL_NAMES.has(text) ? text : '';
    }
    function groupAutoRouteModels(rows, serverGroups = []) {
      const positions = new Map(rows.map((row, index) => [row, index]));
      const serverIds = new Map();
      for (const group of serverGroups ?? []) {
        const key = JSON.stringify((group.members ?? []).map((member) => member.id).sort());
        if (key && !serverIds.has(key)) serverIds.set(key, group.id);
      }
      const groups = [];
      const root = (group) => group?.parent ? root(group.parent) : group;
      const byKey = new Map();
      for (const row of rows) {
        if (row.enabled === false || !row.id?.trim()) continue;
        const variant = autoIsPreview(row) ? 'preview:' : 'stable:';
        const keys = [autoRouteKey(row.id), autoNameKey(row)].filter(Boolean).map((key) => variant + key);
        const matches = [...new Set(keys.map((key) => root(byKey.get(key))).filter(Boolean))];
        let group = matches.toSorted((a, b) => a.order - b.order)[0];
        if (!group) { group = { members: [], order: groups.length }; groups.push(group); }
        for (const other of matches) if (other !== group) { group.members.push(...other.members); other.parent = group; }
        group.members.push(row);
        for (const key of keys) if (!byKey.has(key)) byKey.set(key, group);
      }
      const described = groups.filter((group) => !group.parent).map(({ members }) => {
        members.sort((a, b) => positions.get(a) - positions.get(b));
        const counts = new Map();
        for (const row of members) {
          const slug = autoEntrySlug(row);
          counts.set(slug, (counts.get(slug) ?? 0) + 1);
        }
        let slug = '', seen = 0;
        for (const [candidate, count] of counts) if (count > seen) { slug = candidate; seen = count; }
        slug ||= autoRouteKey(members[0].id);
        const same = members.filter((row) => autoEntrySlug(row) === slug);
        const clean = same.find((row) => !MODEL_VERSION_SUFFIX.test(autoBaseName(row))) ?? same[0];
        return { members, slug, baseName: autoBaseName(clean).replace(/\s+/g, '-'), firstIndex: positions.get(members[0]) };
      });
      const slugCounts = new Map();
      for (const { slug } of described) slugCounts.set(slug, (slugCounts.get(slug) ?? 0) + 1);
      const slugOrdinals = new Map(), used = new Set();
      return described.map(({ members, slug, baseName, firstIndex }) => {
        const ordinal = (slugOrdinals.get(slug) ?? 0) + 1;
        slugOrdinals.set(slug, ordinal);
        const memberKey = JSON.stringify(members.map((row) => row.id).sort());
        let id = `${AUTO_PREFIX}${slug}`, tag = '';
        if (slugCounts.get(slug) > 1) {
          id = serverIds.get(memberKey) ?? `${AUTO_PREFIX}${slug}-${ordinal}`;
          if (ordinal > 1) tag = ` ${ordinal}`;
        }
        const base = id;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        const name = withoutFreeLabel(normalizeDisplayName(`${baseName}${tag}`));
        return { id, name, members, firstIndex };
      });
    }
    function planAutoRoutePreview(config, providers = {}, serverGroups = []) {
      const rows = config.models ?? [];
      const positions = new Map(rows.map((row, index) => [row, index]));
      const enabled = rows.filter((row) => row.enabled && row.id?.trim());
      const mode = config.autoRouteMode ?? (config.autoRoute ? 'all' : 'off');
      const allGroups = groupAutoRouteModels(rows, serverGroups);
      const uniqueChannels = (members) => [...new Set(members.map((row) => providerLabel(modelProvider(row), providers)).filter(Boolean))];
      if (mode === 'off') {
        const entries = enabled.map((row) => ({ id: row.id, name: dshModelName(row, providers), routed: false, channels: uniqueChannels([row]) }));
        return { mode, allGroups, entries, routedCount: 0, directCount: entries.length };
      }
      if (mode === 'all') {
        const entries = allGroups.map((group) => ({ id: group.id, name: group.name, routed: true, channels: uniqueChannels(group.members), count: group.members.length }));
        return { mode, allGroups, entries, routedCount: entries.length, directCount: 0 };
      }
      if (mode === 'channel') {
        const selected = new Set(config.autoRouteChannels ?? []);
        const exclude = config.autoRouteChannelFilter !== 'include';
        const routedRows = [], directRows = [];
        for (const row of enabled) {
          const provider = modelProvider(row);
          const routed = provider ? (exclude ? !selected.has(provider) : selected.has(provider)) : exclude;
          (routed ? routedRows : directRows).push(row);
        }
        const grouped = groupAutoRouteModels(routedRows, serverGroups);
        const items = [
          ...grouped.map((group) => ({ pos: positions.get(group.members[0]), entry: { id: group.id, name: group.name, routed: true, channels: uniqueChannels(group.members), count: group.members.length } })),
          ...directRows.map((row) => ({ pos: positions.get(row), entry: { id: row.id, name: dshModelName(row, providers), routed: false, channels: uniqueChannels([row]) } })),
        ].sort((a, b) => a.pos - b.pos);
        return { mode, allGroups, entries: items.map((item) => item.entry), routedCount: grouped.length, directCount: directRows.length };
      }
      if (mode === 'custom') {
        const excludedChannels = new Set(config.autoRouteCustomChannels ?? []);
        const excludedModels = new Set(config.autoRouteCustomModels ?? []);
        const groupByRow = new Map();
        for (const group of allGroups) {
          for (const member of group.members) groupByRow.set(member, group.id);
        }
        const routedRows = [], directRows = [];
        for (const row of enabled) {
          const provider = modelProvider(row);
          const groupId = groupByRow.get(row);
          const excluded = (provider && excludedChannels.has(provider)) || (groupId && excludedModels.has(groupId));
          (excluded ? directRows : routedRows).push(row);
        }
        const grouped = groupAutoRouteModels(routedRows, serverGroups);
        const items = [
          ...grouped.map((group) => ({ pos: positions.get(group.members[0]), entry: { id: group.id, name: group.name, routed: true, channels: uniqueChannels(group.members), count: group.members.length } })),
          ...directRows.map((row) => ({ pos: positions.get(row), entry: { id: row.id, name: dshModelName(row, providers), routed: false, channels: uniqueChannels([row]) } })),
        ].sort((a, b) => a.pos - b.pos);
        return { mode, allGroups, entries: items.map((item) => item.entry), routedCount: grouped.length, directCount: directRows.length };
      }
      const selected = new Set(config.autoRouteModels ?? []);
      const exclude = config.autoRouteModelFilter !== 'include';
      const items = [];
      let routedCount = 0, directCount = 0;
      for (const group of allGroups) {
        const routed = exclude ? !selected.has(group.id) : selected.has(group.id);
        if (routed) {
          routedCount++;
          items.push({ pos: positions.get(group.members[0]), entry: { id: group.id, name: group.name, routed: true, channels: uniqueChannels(group.members), count: group.members.length } });
        } else {
          for (const member of group.members) {
            directCount++;
            items.push({ pos: positions.get(member), entry: { id: member.id, name: dshModelName(member, providers), routed: false, channels: uniqueChannels([member]) } });
          }
        }
      }
      items.sort((a, b) => a.pos - b.pos);
      return { mode, allGroups, entries: items.map((item) => item.entry), routedCount, directCount };
    }
    const modelCollator = new Intl.Collator(['zh-CN', 'en'], { numeric: true, sensitivity: 'base' });
    const compareModelText = (a, b) => a && b ? modelCollator.compare(a, b) : a ? -1 : b ? 1 : 0;
    function modelKeys(row, providers = {}) {
      const slash = row.id.indexOf('/');
      const provider = slash > 0 ? row.id.slice(0, slash) : '';
      const supplier = Object.hasOwn(providers, provider) ? providers[provider] : provider;
      let name = (row.name || row.id).trim();
      if (name === row.id && slash > 0) name = row.id.slice(slash + 1);
      // 展示名称可能已经带供应商后缀；分类和排序都只取模型本名。
      if (supplier && name.toLowerCase().endsWith(` ${supplier.toLowerCase()}`)) name = name.slice(0, -supplier.length - 1).trimEnd();
      return { name: normalizeDisplayName(name, row.id), supplier };
    }
    function sortModelIndexes(rows, mode, providers = {}) {
      const keys = rows.map((row, index) => ({ index, ...modelKeys(row, providers) }));
      return keys.sort((a, b) => mode === 'provider'
        ? compareModelText(a.supplier, b.supplier) || compareModelText(a.name, b.name) || a.index - b.index
        : compareModelText(a.name, b.name) || compareModelText(a.supplier, b.supplier) || a.index - b.index).map(({ index }) => index);
    }
    function modelFamilyName(name) {
      if (!name) return '';
      // 品牌前缀带子品牌时识别核心系列（如 Xiaomi MiMo-V2.6-Pro → MiMo）。
      const trimmed = name.replace(XIAOMI_MIMO_PREFIX, '');
      // 系列取版本号前的品牌：DeepSeek V4.1、GLM-5.3、Hy4、Qwen3、Step-5 都归为各自系列。
      const version = /^([a-z][a-z0-9]*?)(?:[\s_-]+v?\d|v?\d)/i.exec(trimmed);
      // Kimi-K3、Claude-Sonnet 等子系列在前面的名称没有数字时，取首个名称段作为系列。
      return version?.[1] || trimmed.split(/[\s_-]/, 1)[0].trim();
    }
    // 只给主流系列单独设项；内部代号、档位名和实验名归“其他”，避免筛选下拉被别名刷屏。
    const COMMON_MODEL_FAMILIES = new Set(['deepseek', 'glm', 'kimi', 'minimax', 'mimo', 'longcat', 'doubao', 'qwen', 'claude', 'gpt', 'gemini', 'step', 'hy', 'hunyuan', 'mistral', 'llama', 'codex', 'grok', 'commandcode', 'openai']);
    // Seed 与中文“豆包”都是 Doubao 系列，固定 MiMo / MiniMax 品牌拼写；只归一分类标签，不改写上游显示名。
    const FAMILY_LABELS = new Map([['seed', 'Doubao'], ['doubao', 'Doubao'], ['豆包', 'Doubao'], ['mimo', 'MiMo'], ['minimax', 'MiniMax']]);
    function modelCategory(row, mode, providers, emptyLabels) {
      const keys = modelKeys(row, providers);
      const family = modelFamilyName(keys.name);
      const canonical = FAMILY_LABELS.get(family.toLowerCase()) ?? family;
      // 空白草稿行（未填名称/ID）没有系列可言，一并归入“其他”，不单独占一个“新模型”分类。
      const other = mode === 'model' && (!canonical || !COMMON_MODEL_FAMILIES.has(canonical.toLowerCase()));
      const value = mode === 'provider' ? keys.supplier : other ? emptyLabels.other : canonical;
      const label = value || emptyLabels[mode];
      return { key: other ? '__other__' : label.toLowerCase(), label, empty: !value, other };
    }
    /** 从完整清单生成下拉选项；同名牌跨供应商合并，空供应商或空白新模型排最后。 */
    function categoryOptions(rows, mode, providers, emptyLabels) {
      const options = new Map();
      for (const row of rows) {
        const option = modelCategory(row, mode, providers, emptyLabels);
        if (options.has(option.key)) continue;
        const label = option.label.replace(/(^|[-\s_(])([a-z])/g, (_match, separator, letter) => separator + letter.toUpperCase());
        options.set(option.key, { ...option, label });
      }
      return [...options.values()].sort((a, b) => compareModelText(a.empty || a.other ? '' : a.label, b.empty || b.other ? '' : b.label) || a.key.localeCompare(b.key));
    }
    function sanitizeCategoryFilters(filters, rows, providers, emptyLabels) {
      let next = filters;
      for (const mode of ['model', 'provider']) {
        if (!filters[mode] || categoryOptions(rows, mode, providers, emptyLabels).some((option) => option.key === filters[mode])) continue;
        // 类别消失要真正清除状态，不能只在本次渲染中伪装成“全部”，否则同名类别再次出现时旧筛选会复活。
        if (next === filters) next = { ...filters };
        next[mode] = '';
      }
      return next;
    }

    function errorText(error) {
      return error instanceof Error ? error.message : String(error);
    }

    function updateButton(key, kind, label, onClick, disabled, busy) {
      return h('button', { key, type: 'button', className: kind === 'primary' || kind === 'danger' ? kind : '', disabled, onClick, 'aria-busy': busy || undefined }, label);
    }

    function updateNotice(key, value) {
      if (!value) return null;
      return h(
        'p',
        { key, className: `notice${value.kind === 'error' ? ' error' : ''}` },
        value.text,
      );
    }

    /** remote 调用的结果是 `{ ok, value }` 信封；也兼容直接返回值的实现，失败统一抛 Error。 */
    function unwrap(response) {
      if (response && typeof response === 'object' && 'ok' in response) {
        if (response.ok) return response.value;
        const error = response.error;
        throw new Error(error?.message ?? error?.code ?? 'remote call failed');
      }
      return response;
    }

    /** 官方管理结果 → 一句可展示的原因：管理错误的诊断，其次 pnpm 失败分类，最后是应用状态本身。 */
    function managementReason(result) {
      return result?.error?.diagnostic ?? result?.error?.code ?? result?.packageResult?.kind ?? result?.application ?? 'invalid response';
    }

    /**
     * 官方管理结果里算作"已装上"的应用状态：立即生效、等重启生效，
     * 以及 overridden（已写入 profile，只是启用状态被更高优先级的配置层盖住）。
     */
    const APPLIED_STATES = new Set(['applied', 'restart-required', 'overridden']);

    /**
     * 官方 updateBundle 的结果 → 卡片上的任务状态。只有走到安装步骤、宿主报已装上、且装上的正是目标版本
     * 才算成功；带 restore 时再核对装回的是不是原来的版本。
     */
    function officialOutcome(value, target) {
      const result = value?.result;
      const application = result?.application;
      if (value?.restore) {
        const restored = value.restore;
        const restoredOK = APPLIED_STATES.has(restored.application) && restored.version === value.from;
        return {
          state: restoredOK ? 'rolled-back' : 'failed',
          installedVersion: restored.version,
          failure: { message: managementReason(result) },
          restoreFailure: restoredOK ? undefined : managementReason(restored),
          outcome: { restartRequired: restored.application === 'restart-required' },
        };
      }
      if (application === 'cancelled') return { state: 'cancelled' };
      // removeBundle 先把本插件移出 dsh.profile.bundles 并热重载，重载后本插件仍在运行才拒绝（bundle-in-use）。
      // 此时还没跑 pnpm、旧版照常运行，结果是确定的，不必提示去核对；被移出的启用状态由 startOfficial 补回。
      if (value?.step === 'remove' && result?.error?.code === 'bundle-in-use') {
        return { state: 'failed', inUse: true, failure: { message: managementReason(result) } };
      }
      if (value?.step === 'install' && APPLIED_STATES.has(application) && result.version === target) {
        return {
          state: 'succeeded',
          installedVersion: result.version,
          outcome: { restartRequired: application === 'restart-required' },
        };
      }
      // 宿主明确报 failed 时原因可信；其余情况（版本不符、停在卸载步骤等）说不清实际装了什么，提示去核对
      return { state: 'failed', failure: { message: managementReason(result) }, unknown: application !== 'failed' };
    }

    /** 官方更新的 requestId：宿主按它把 update-state 进度与安装日志归到本次调用。 */
    function updateRequestId() {
      if (typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
      // Web 版也可通过非本机 HTTP 打开；randomUUID 仅限安全上下文，getRandomValues 不受此限。
      const bytes = window.crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    }

    /**
     * 官方插件管理器的 Remote 命名空间。cordis 不允许读未声明的服务：connectPluginManager 接上之前，
     * 这里取值会抛错（命名空间存在也一样），当作没有。
     */
    function pluginManagerOf(remote) {
      try {
        return remote?.pluginManager;
      } catch {
        return undefined;
      }
    }

    /**
     * 把官方插件管理器接到更新器上。不写进顶层 inject：旧宿主没有这个命名空间也要能加载卡片。
     * 动态 inject 等命名空间就绪后给出声明过依赖的 remote，只有它读得到 pluginManager。
     */
    function connectPluginManager(ctx, updater) {
      ctx.inject(['remote.pluginManager'], (scoped) => {
        updater.connect(scoped.remote);
        scoped.effect(() => () => updater.connect(undefined));
      });
    }

    /** 官方更新器随插件生命周期共享；卡片挂卸只增减订阅，不重复提交更新。 */
    /** 资格、目标版本、锁、安装与失败恢复都由 DSH 官方插件管理器处理。 */
    function createPluginUpdater(initialRemote) {
      // connectPluginManager 换成声明过 pluginManager 的 remote；事件订阅两者都能用。
      let remote = initialRemote;
      let snapshot = {
        version: { phase: 'loading' },
        manager: { phase: 'loading' },
        busy: false,
      };
      const listeners = new Set();
      let checking;
      let updating;
      /** 最近一次官方版本列表 `{ installed, at, value }`：同一已装版本在 VERSION_LIST_TTL_MS 内复用。 */
      let versionList;
      let disposed = false;

      const patch = (value) => {
        if (disposed) return;
        snapshot = { ...snapshot, ...value };
        for (const listener of listeners) listener();
      };

      const loadVersion = async (force) => {
        try {
          const value = await versionRequest(force ? `${VERSION_PATH}?force=1` : VERSION_PATH);
          patch({ version: { ...value, phase: value.ok ? 'ready' : 'error' } });
        } catch (error) {
          patch({ version: { ...snapshot.version, phase: 'error', reason: errorText(error) } });
        }
      };

      /** 读宿主的插件列表：安装来源、官方更新资格与实际安装版本。 */
      const readManager = async () => {
        const manager = pluginManagerOf(remote);
        const official = typeof manager?.listVersions === 'function' && typeof manager?.updateBundle === 'function';
        let bundle;
        try {
          if (typeof manager?.listBundles === 'function') {
            const bundles = unwrap(await manager.listBundles());
            if (!Array.isArray(bundles)) throw new Error('Invalid bundle list');
            bundle = bundles.find((item) => item.name === PACKAGE_NAME);
          }
        } catch (error) {
          // 新宿主以插件列表为准，读不到就报错；旧宿主缺少更新接口时保留版本检查和手动安装提示
          if (official) throw error;
        }
        const state = {
          // source 是 pnpm add 认的规格，本地目录安装以 file: / link: 开头
          local: /^(?:file:|link:)/.test(bundle?.source ?? ''),
          // DSH 自带的官方 bundle 或安装包里的副本，跟着 DSH 版本走
          managed: bundle?.official === true || bundle?.availability === 'installation',
          installedVersion: bundle?.version,
        };
        if (!official) return { ...state, phase: 'unsupported' };
        if (state.local || state.managed || !bundle || bundle.updatable !== true) return { ...state, phase: 'blocked' };
        return { ...state, phase: 'ready' };
      };

      /** 官方版本列表 → 可更新的目标版本。 */
      const listCandidate = async (state, force) => {
        const fresh = versionList?.installed === state.installedVersion && Date.now() - versionList.at < VERSION_LIST_TTL_MS;
        if (fresh && !force) return versionList.value;
        // npm 已是最新时不列版本，省下宿主上那串 pnpm view；npm 落后于宿主注册表的少见情况，点「检查更新」即可
        if (!force && snapshot.version.phase === 'ready' && !snapshot.version.updateAvailable) return { candidate: undefined };
        const list = unwrap(await pluginManagerOf(remote).listVersions(PACKAGE_NAME, {}));
        if (list?.status === 'refused') {
          if (list.problem === 'not-updatable') return { phase: 'blocked', reason: list.reason };
          throw new Error(list.reason ?? list.problem);
        }
        if (list?.status !== 'listed' || !Array.isArray(list.versions)) throw new Error('Invalid version list');
        // 宿主只列比已装版本新的、按版本倒序；不自动选预发布、弃用或不兼容版本，npm latest 不代表能装
        const candidate = list.versions.find((item) => item.bundle === true && item.prerelease === false
          && !item.deprecated && !item.incompatible && EXACT_VERSION.test(item.version ?? '')
          && versionBelow(list.installed, item.version));
        const value = { installedVersion: list.installed, candidate: candidate?.version, registry: list.registry };
        versionList = { installed: state.installedVersion, at: Date.now(), value };
        return value;
      };

      /**
       * 检查版本与官方更新资格。quiet 给宿主的插件变更广播用：不把区块切成"正在检查"，只静默重读，
       * 避免在插件页上开关别的插件时这块跟着闪。
       */
      const run = (force, quiet) => {
        if (disposed) return Promise.resolve();
        if (updating) return updating;
        if (checking) return checking;
        if (!quiet) {
          // 保留上一次的版本号与安装来源：重新检查时那几行不闪
          patch({
            version: { ...snapshot.version, phase: 'loading' },
            manager: { ...snapshot.manager, phase: 'loading' },
          });
        }
        const failure = (error) => ({ phase: 'error', reason: errorText(error) });
        checking = Promise.all([loadVersion(force), readManager().catch(failure)])
          .then(async ([, state]) => {
            if (disposed) return;
            // 宿主版本路由也能识别本地拷贝；这种安装没有 npm 目标，不能因远程列表缺席而误提供更新。
            let manager = snapshot.version.installSource === 'local' ? { ...state, phase: 'blocked', local: true } : state;
            if (manager.phase === 'ready') {
              try {
                manager = { ...manager, ...(await listCandidate(manager, force)) };
              } catch (error) {
                manager = { ...manager, ...failure(error) };
              }
            }
            // 外部更新 / 重装之后，旧任务的成功版本不能覆盖刚读到的安装事实；读不到安装版本时不下结论
            const { operation } = snapshot;
            const stale = operation?.installedVersion && manager.installedVersion && manager.installedVersion !== operation.installedVersion;
            patch({ manager, operation: stale ? undefined : operation });
          })
          .finally(() => {
            checking = undefined;
          });
        return checking;
      };

      /**
       * 宿主拒绝卸下本插件时不撤回已写入的 dsh.profile.bundles：插件这次仍在运行，下次启动却不再加载。
       * 只在列表确认本插件已装、未启用时补回；成功或无需补回返回 undefined，否则返回原因。
       */
      const reselect = async (manager) => {
        try {
          const bundles = unwrap(await manager.listBundles());
          const bundle = Array.isArray(bundles) ? bundles.find((item) => item.name === PACKAGE_NAME) : undefined;
          if (!bundle || bundle.enabled !== false) return undefined;
          if (typeof manager.setBundleEnabled !== 'function') return 'setBundleEnabled unavailable';
          const result = unwrap(await manager.setBundleEnabled(PACKAGE_NAME, true));
          return APPLIED_STATES.has(result?.application) ? undefined : managementReason(result);
        } catch (error) {
          return errorText(error);
        }
      };

      const startOfficial = (target, registry) => {
        const requestId = updateRequestId();
        // 更新途中本插件可能被宿主卸载，动态 inject 随之撤下，重新读接口会抛错；引用先留住，补回启用状态要靠它。
        const manager = pluginManagerOf(remote);
        patch({
          busy: true,
          operation: { state: 'running', step: 'checking', requestId },
        });
        // 锁、卸载、安装与失败恢复都交给宿主。只显示本次 requestId 的阶段，不伪造百分比。
        updating = Promise.resolve().then(async () => {
          let off;
          try {
            if (disposed) return;
            off = remote.$on('plugin-manager/update-state', (progress) => {
              if (progress.requestId === requestId && UPDATE_STEPS[progress.step]) {
                patch({ operation: { ...snapshot.operation, step: progress.step } });
              }
            });
            const answer = await manager.updateBundle(PACKAGE_NAME, target, { registry, requestId });
            const operation = officialOutcome(unwrap(answer), target);
            if (operation.inUse) {
              const reason = await reselect(manager);
              if (reason) operation.reselectFailure = reason;
            }
            const installedVersion = operation.installedVersion ?? snapshot.manager.installedVersion;
            patch({ operation, manager: { ...snapshot.manager, installedVersion } });
          } catch (error) {
            // 连接断开不等于宿主取消了安装；不冒充成功，也不自动重试写操作
            patch({ operation: { state: 'failed', failure: { message: errorText(error) }, unknown: true } });
          } finally {
            if (typeof off === 'function') off();
            // 成功后已装版本变了，失败后宿主给的版本事实也可能变了：下次检查重新列版本
            versionList = undefined;
            patch({ busy: false, manager: { ...snapshot.manager, candidate: undefined } });
            updating = undefined;
          }
        });
        return updating;
      };

      const startUpdate = () => {
        if (disposed) return Promise.resolve();
        if (updating) return updating;
        const { manager } = snapshot;
        if (!checking && manager.phase === 'ready' && manager.candidate) {
          return startOfficial(manager.candidate, manager.registry);
        }
        return Promise.resolve();
      };

      return {
        getSnapshot: () => snapshot,
        subscribe: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        check: (force = false) => run(force, false),
        refresh: () => run(false, true),
        /** 换用声明过 pluginManager 的 remote；撤下时只换回来，下次检查自然读到。 */
        connect: (scoped) => {
          remote = scoped ?? initialRemote;
          // 还没检查过时不用动，第一次检查自然读到新接口；检查进行中时 run 会直接返回，要等它结束再重读。
          if (scoped && (checking || snapshot.manager.phase !== 'loading')) {
            Promise.resolve(checking).catch(() => {}).then(() => run(false, true));
          }
        },
        startUpdate,
        dispose: () => {
          disposed = true;
          listeners.clear();
        },
      };
    }

    /** `x.y.z` 数字段比较（与 lib/update.js 同口径的简化版，用来核对实际安装版本与目标/最新版本）。 */
    function versionBelow(installed, target) {
      const parse = (value) => /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(value ?? ''))?.slice(1, 4).map(Number);
      const left = parse(installed);
      const right = parse(target);
      if (!left || !right) return String(installed ?? '') !== String(target ?? '');
      for (let index = 0; index < 3; index += 1) {
        if (left[index] !== right[index]) return left[index] < right[index];
      }
      // 预发布版低于同号正式版（宿主可能装着预发布版）
      return /-/.test(String(installed).split('+')[0]) && !/-/.test(String(target).split('+')[0]);
    }

    /** 「插件更新」区块只为宿主确认兼容的正式版提供一键更新。 */
    function renderUpdateSection(update, actions, t) {
      const { version, manager, operation } = update;
      const running = update.busy === true;
      const unsupported = manager.phase === 'unsupported';
      const local = manager.local === true;
      const managed = manager.managed === true;
      const ready = version.phase === 'ready';
      // 正在运行的代码可能仍是旧版，按钮与徽章以实际安装版本为准。
      const installed = operation?.state === 'succeeded' ? operation.installedVersion : manager.installedVersion;
      const latestInstalled = ready && Boolean(installed) && !versionBelow(installed, version.latestVersion);
      const outdated = ready && version.updateAvailable && !latestInstalled;
      let target;
      if (!local && !managed && manager.phase === 'ready') {
        if (manager.candidate && (!installed || versionBelow(installed, manager.candidate))) target = manager.candidate;
      }
      const head = [h('span', { key: 'title', className: 'plugin-update-title' }, t('updateTitle'))];
      if (ready) {
        const pending = latestInstalled && operation?.state === 'succeeded' ? operation.outcome : undefined;
        const badge = pending?.restartRequired ? 'updatePendingRestart'
          : target || outdated ? 'updateAvailable' : 'updateUpToDate';
        head.push(h('span', { key: 'badge', className: 'badge' }, t(badge)));
      }
      head.push(updateButton('check', 'outline', t('updateCheck'), actions.checkUpdate,
        version.phase === 'loading' || manager.phase === 'loading' || running));
      if (target) head.push(updateButton('update', 'primary', running ? t('updateRunning') : t('updateNow', { version: target }), actions.startUpdate, running || update.blocked, running));
      const section = [h('div', { key: 'head', className: 'bar' }, head)];
      if (update.blocked && !running) section.push(h('p', { key: 'blocked', className: 'muted' }, update.blockedHint));
      if (version.phase === 'loading') section.push(h('p', { key: 'checking', className: 'muted loading' }, t('updateChecking')));
      else if (version.phase === 'error') section.push(updateNotice('checkError', { kind: 'error', text: t('updateCheckFailed', { reason: version.reason }) }));
      if (version.currentVersion) section.push(h('p', { key: 'versions', className: 'muted' },
        t('updateCurrent'), h('strong', null, 'v' + version.currentVersion), ready ? '  ·  ' : null,
        ready ? t('updateLatestVersion') : null, ready ? h('strong', null, 'v' + version.latestVersion) : null));
      if (manager.phase === 'error') section.push(updateNotice('managerError', { kind: 'error', text: t('updateManagerFailed', { reason: manager.reason }) }));
      if (outdated && !target && !operation) {
        const blocker = local ? 'updateLinked' : managed ? 'updateManaged'
          : { blocked: 'updateNotUpdatable', ready: 'updateNoCompatible', unsupported: 'updateUnsupported' }[manager.phase];
        if (blocker) section.push(h('p', { key: 'unavailable', className: 'muted' }, t(blocker)));
      }
      if (operation?.state === 'running') {
        section.push(h('p', { key: 'progress', className: 'muted' }, t(UPDATE_STEPS[operation.step] ?? 'updateRunning')));
      } else if (operation?.state === 'succeeded') {
        const parts = [t('updateSucceeded', { version: operation.installedVersion })];
        if (operation.outcome?.restartRequired) parts.push(t('updateRestartHint'));
        section.push(updateNotice('done', { kind: 'ok', text: parts.join(' ') }));
      } else if (operation?.state === 'failed' && operation.inUse) {
        section.push(updateNotice('inUse', { kind: 'error', text: t('updateInUse') }));
        if (operation.reselectFailure) section.push(updateNotice('reselectFailed', { kind: 'error', text: t('updateReselectFailed', { reason: operation.reselectFailure }) }));
      } else if (operation?.state === 'failed') {
        section.push(updateNotice('failed', { kind: 'error', text: t('updateFailed', { reason: operation.failure?.message ?? '' }) }));
        if (operation.restoreFailure) section.push(updateNotice('restoreFailed', { kind: 'error', text: t('updateRestoreFailed', { reason: operation.restoreFailure }) }));
        if (operation.unknown) section.push(updateNotice('unknown', { kind: 'error', text: t('updateUnknown') }));
      } else if (operation?.state === 'cancelled') {
        section.push(updateNotice('cancelled', { kind: 'error', text: t('updateCancelled') }));
      } else if (operation?.state === 'rolled-back') {
        const parts = [];
        if (operation.failure?.message) parts.push(t('updateFailed', { reason: operation.failure.message }));
        parts.push(t('updateRolledBack', { version: operation.installedVersion }));
        if (operation.outcome?.restartRequired) parts.push(t('updateRestartHint'));
        section.push(updateNotice('rolledBack', { kind: 'error', text: parts.join(' ') }));
      }

      // 手动重装仅供旧宿主、查询失败或宿主卸不下运行中的本插件时使用，不能绕过官方已确认的更新资格或兼容性限制。
      if (outdated && !running && !local && !managed && (['unsupported', 'error'].includes(manager.phase) || operation?.inUse)
        && EXACT_VERSION.test(version.latestVersion ?? '')) {
        const open = unsupported || operation?.inUse === true;
        section.push(h('details', { key: 'pinnedInstall', open },
          h('summary', null, t('updatePinnedTitle')),
          h('p', { className: 'muted' }, t('updatePinnedHint')),
          h('code', null, PACKAGE_NAME + '@' + version.latestVersion)));
      }
      return section;
    }

    /**
     * 「插件更新」区块接到共享的更新器上（见 createPluginUpdater）：状态与进行中的任务都在更新器里，
     * 卡片挂卸只增减订阅。
     */
    function useUpdater(pluginUpdater) {
      const [model, setModel] = useState(pluginUpdater.getSnapshot());
      useEffect(() => {
        const off = pluginUpdater.subscribe(() => setModel(pluginUpdater.getSnapshot()));
        setModel(pluginUpdater.getSnapshot());
        // 版本路由与官方版本列表都有缓存，挂载时不强制重查
        pluginUpdater.check();
        return off;
      }, [pluginUpdater]);
      return {
        model,
        actions: {
          checkUpdate: () => pluginUpdater.check(true),
          startUpdate: () => pluginUpdater.startUpdate(),
        },
      };
    }

    function ModelsCard({ t, pluginUpdater, onOpenPage }) {
      const [view, setView] = useState(null);
      const [dirty, setDirty] = useState(false);
      const [modelBusy, setBusy] = useState(false);
      const [notice, setNotice] = useState(null);
      const [key, setKey] = useState('');
      const [search, setSearch] = useState('');
      const [expanded, setExpanded] = useState(new Set());
      const [drag, setDrag] = useState(null);
      const dragSource = useRef(null);
      const updater = useUpdater(pluginUpdater);
      const [tab, setTab] = useState('models');
      const [gateway, setGateway] = useState(null);
      const [categoryFilters, setCategoryFilters] = useState({ provider: '', model: '' });
      const listRef = useRef(null);
      const positions = useRef(new Map());
      const cardRef = useRef(null);
      // 贴底保存栏要读 cardRef，挂载时还要回到页面顶部，两件事共用一个稳定的 ref 回调。
      const attachCard = useCallback((node) => { cardRef.current = node; showPanelFromTop(node); }, []);
      const footerSpaceRef = useRef(null);
      const channelRequest = useRef(0);
      const searchRequest = useRef(0);
      const [searchQuery, setSearchQuery] = useState('');
      const [tavilyKey, setTavilyKey] = useState('');
      const [testResult, setTestResult] = useState(null);
      const [tavily, setTavily] = useState({ loading: false });
      const [tavilyRemoveRef, setTavilyRemoveRef] = useState(null);
      const tavilyRequest = useRef(0);
      // 追加在现有 hook 之后，避免改动测试里按顺序索引的旧状态槽位。
      const [customContextLimit, setCustomContextLimit] = useState(null);
      const [routeSearch, setRouteSearch] = useState('');
      const [routeConfirm, setRouteConfirm] = useState(null);
      useEffect(() => {
        if (!routeConfirm || typeof window?.addEventListener !== 'function') return;
        const onKeyDown = (event) => { if (event.key === 'Escape') setRouteConfirm(null); };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, [routeConfirm]);
      const refreshTavily = useCallback(async (fresh = false) => {
        const generation = ++tavilyRequest.current;
        setTavily((old) => ({ ...old, loading: true, error: null }));
        try {
          const { keys } = await request({ action: 'search-key-list', fresh });
          if (generation === tavilyRequest.current) setTavily({ keys, loading: false });
        } catch (error) {
          if (generation === tavilyRequest.current) setTavily((old) => ({ ...old, loading: false, error: error.message }));
        }
      }, []);
      const showTavily = tab === 'webSearch' && view?.webSearch?.localKeyEntry === true;
      useEffect(() => {
        if (!showTavily) return;
        refreshTavily();
        return () => { tavilyRequest.current++; };
      }, [showTavily, refreshTavily]);
      // 优先留在卡片末尾；原位置放不下时才贴窗口底边，并保留原位高度供滚动归位。
      useLayoutEffect(() => {
        const card = cardRef.current, space = footerSpaceRef.current, footer = space?.firstElementChild;
        if (!card || !footer) return;
        let frame;
        const align = () => {
          // 先恢复自然布局再测量，避免用悬浮后的坐标判断，或沿用提示换行前的高度。
          delete footer.dataset.docked;
          for (const key of ['left', 'width', 'visibility']) footer.style[key] = '';
          space.style.height = '';
          const rect = card.getBoundingClientRect();
          const natural = footer.getBoundingClientRect();
          if (natural.bottom <= window.innerHeight || rect.width <= 0 || rect.bottom <= 0 || rect.top >= window.innerHeight) return;
          space.style.height = `${natural.height}px`;
          footer.dataset.docked = '';
          footer.style.left = `${rect.left}px`;
          footer.style.width = `${rect.width}px`;
        };
        const queue = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(align); };
        const observer = new ResizeObserver(queue);
        observer.observe(card);
        observer.observe(footer);
        window.addEventListener('resize', queue);
        window.addEventListener('scroll', queue, true);
        align();
        return () => {
          observer.disconnect(); cancelAnimationFrame(frame);
          window.removeEventListener('resize', queue);
          window.removeEventListener('scroll', queue, true);
          delete footer.dataset.docked;
          for (const key of ['left', 'width', 'visibility']) footer.style[key] = '';
          space.style.height = '';
        };
      }, [Boolean(view)]);
      // 排序、增删、展开或筛选后，各行从原来的位置滑到新位置（FLIP）。
      // 位置用 offsetTop 加拖动让位的位移，不受页面滚动影响；拖动进行中由样式过渡负责，不在这里动画。
      useLayoutEffect(() => {
        const list = listRef.current;
        if (!list) { positions.current = new Map(); return; }
        const next = new Map();
        for (const node of list.children) next.set(node.dataset.key, node.offsetTop + Number(node.dataset.shift || 0));
        const still = list.classList.contains('sorting') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (!still) for (const node of list.children) {
          const before = positions.current.get(node.dataset.key);
          const delta = before === undefined ? 0 : before - next.get(node.dataset.key);
          if (Math.abs(delta) >= 1) node.animate?.([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], { duration: REORDER_MS, easing: 'cubic-bezier(.2,.8,.2,1)' });
        }
        positions.current = next;
      });
      // modelBusy 记的是正在进行的操作名（见 perform），对应按钮据此显示转圈；其余地方只当作布尔值。
      const busy = Boolean(modelBusy) || updater.model.busy;
      const failure = (error) => ({ error: true, text: error?.code === 'INVALID_JSON' ? `${t('invalidJson')}（${error.message}）` : error.message });
      useEffect(() => {
        let active = true;
        request().then((value) => { const next = withSavedModels(value); publishConfig(next.config); if (active) setView(next); }).catch((error) => { if (active) setNotice(failure(error)); });
        return () => { active = false; };
      }, []);
      const operation = view?.backend?.operation;
      useEffect(() => {
        if (!operation?.running) return;
        let active = true, fetching = false;
        const timer = setInterval(async () => {
          if (fetching) return;
          fetching = true;
          try {
            const result = await request({ action: 'backend-status', magpiePath: operation.path });
            if (active) setView((old) => ({ ...old, backend: result.backend }));
            if (!result.backend?.operation?.running && ['installed', 'updated'].includes(result.backend?.operation?.phase)) notifyWebReload();
          }
          catch (error) { if (active) setNotice(failure(error)); }
          finally { fetching = false; }
        }, 1000);
        return () => { active = false; clearInterval(timer); };
      }, [operation?.id, operation?.running]);
      // Discover background operations even if the card was already open when they started.
      useEffect(() => {
        if (operation?.running) return;
        let active = true, fetching = false;
        const timer = setInterval(async () => {
          if (fetching) return;
          fetching = true;
          try {
            const result = await request({ action: 'backend-status', magpiePath: view?.config?.magpiePath || '' });
            if (active) setView((old) => old ? { ...old, backend: result.backend } : old);
          } catch { /* Next poll retries; model drafts remain intact. */ }
          finally { fetching = false; }
        }, STATUS_POLL_MS);
        return () => { active = false; clearInterval(timer); };
      }, [operation?.running, view?.config?.magpiePath]);
      // 网关状态按已保存的地址检查；保存或程序操作结束后重新检查。
      useEffect(() => {
        let active = true;
        const check = () => {
          const generation = channelRequest.current;
          const searchGeneration = searchRequest.current;
          return request({ action: 'status' }).then((result) => {
            if (!active) return;
            setGateway(result.gateway);
            if (result.modelRefresh) setView((old) => old ? { ...old, modelRefresh: result.modelRefresh } : old);
            if (result.channelStatus && generation === channelRequest.current) setView((old) => old ? { ...old, channelStatus: result.channelStatus } : old);
            if (result.webSearch && searchGeneration === searchRequest.current) setView((old) => old ? { ...old, webSearch: result.webSearch } : old);
          }, () => { if (active) setGateway({ online: false }); });
        };
        check();
        const timer = setInterval(check, STATUS_POLL_MS);
        return () => { active = false; clearInterval(timer); };
      }, [view?.revision, operation?.running, tab === 'channels', tab === 'webSearch']);
      const perform = async (run, action = true) => {
        setBusy(action); setNotice(null);
        try { await run(); } catch (error) { setNotice(failure(error)); }
        finally { setBusy(false); }
      };
      const sanitizeCategories = (models, providers = view?.providerNames ?? {}) => setCategoryFilters((current) => sanitizeCategoryFilters(current, models, providers, { model: t('newModel'), provider: t('unknownProvider'), other: t('otherModel') }));
      const reload = () => perform(async () => {
        const value = withSavedModels(await request());
        sanitizeCategories(value.config.models, value.providerNames);
        publishConfig(value.config); setView(value); setDirty(false); setKey(''); setExpanded(new Set()); setCustomContextLimit(null); setRouteSearch('');
      }, 'reload');
      const button = (text, click, extra = {}) => h('button', { type: 'button', disabled: busy, onClick: click, ...extra }, text);
      if (!view) return h('section', { className: 'dsm-mp', ref: showPanelFromTop }, h('header', { className: 'head' }, h('div', { className: 'title' }, h(MagpieGlyph, { size: 20 }), h('h3', null, t('title')))),
        h('div', { className: 'panel' }, notice ? h('p', { className: 'notice error', role: 'alert' }, notice.text) : h('p', { className: 'muted loading' }, t('loading')), h('div', { className: 'bar', style: { marginTop: 12 } }, button(t('reload'), reload, { 'aria-busy': modelBusy === 'reload' }))));
      const config = view.config;
      const webSearch = view.webSearch;
      const usesMagpieSearch = Boolean(webSearch && webSearch.provider === webSearch.id);
      const switchSearch = () => perform(async () => {
        const generation = ++searchRequest.current;
        const result = await request({ action: 'search-select', enabled: !usesMagpieSearch, previous: webSearch.provider });
        if (searchRequest.current === generation) {
          searchRequest.current++;
          setView((old) => ({ ...old, webSearch: result.webSearch }));
        }
      }, 'search-select');
      const testSearch = () => perform(async () => {
        const query = searchQuery.trim();
        setTestResult(null);
        const { result } = await request({ action: 'search-test', query });
        setTestResult({ ...result, query });
      }, 'search-test');
      const addTavilyKey = () => perform(async () => {
        const result = await request({ action: 'search-key-add', key: tavilyKey.trim() });
        setTavilyKey('');
        setNotice({ text: t(result.added ? 'tavilyAdded' : 'tavilyExists') });
        await refreshTavily();
      }, 'search-key-add');
      const removeTavilyKey = ({ ref, masked }) => perform(async () => {
        await request({ action: 'search-key-remove', ref });
        setTavilyRemoveRef(null);
        setTavily((old) => ({ ...old, keys: old.keys?.filter((key) => key.ref !== ref) }));
        setNotice({ text: t('tavilyRemoved', { key: masked }) });
        await refreshTavily();
      }, 'search-key-remove');
      const update = (patch) => {
        if (patch.models) sanitizeCategories(patch.models);
        setView((v) => ({ ...v, savedModels: v.savedModels ?? v.config.models, config: { ...v.config, ...patch } })); setDirty(true);
      };
      const rows = config.models;
      const blockedChannels = view.channelStatus?.blocked ?? [];
      const channelName = (channel) => {
        const provider = channel.provider ?? channel.id;
        const name = view.providerNames?.[provider] ?? provider;
        return channel.accountLabel ? t('channelAccount', { name, id: channel.accountLabel }) : name;
      };
      const refreshChannels = () => perform(async () => {
        const generation = ++channelRequest.current;
        const result = await request({ action: 'channel-status' });
        if (generation === channelRequest.current) setView((old) => ({ ...old, channelStatus: result.channelStatus }));
      }, 'channel-status');
      const recoverChannel = (channel) => perform(async () => {
        const generation = ++channelRequest.current;
        const result = await request({ action: 'channel-recover', provider: channel.id, token: channel.token });
        if (generation === channelRequest.current) setView((old) => ({ ...old, channelStatus: result.channelStatus }));
        setNotice({ text: t('channelRecovered', { name: channelName(channel) }) });
      }, `channel-recover:${channel.id}`);
      const labelFor = (row) => displayModelName(row, view.providerNames) || t('newModel');
      const updateRow = (index, patch) => update({ models: rows.map((row, i) => i === index ? keepKey(row, { ...row, ...patch }) : row) });
      const field = (label, value, change, options = {}) => h('label', { className: 'field' }, label, h('input', { value: value ?? '', disabled: busy, onChange: (e) => change(e.target.value), ...options }));
      const backend = view.backend;
      const backendAction = (action) => perform(async () => {
        const result = await request({ action, magpiePath: config.magpiePath || '' });
        // 程序操作不保存或覆盖模型草稿；程序路径仍由原有保存流程持久化。
        setView((old) => ({ ...old, backend: result.backend }));
      }, action);
      // 安装成功后按启动结果给出提示；启动失败不影响安装结果。
      const finished = (key) => operation.launchError ? t('backendLaunchFailed', { version: operation.version, reason: operation.launchError })
        : operation.alreadyRunning ? t('backendAlreadyRunning', { version: operation.version }) : t(key, { version: operation.version });
      const backendPhase = operation ? ({ checking: t('backendChecking'), stopping: t('backendStopping'), downloading: t('backendDownloading'), verifying: t('backendVerifying'), installing: t('backendInstalling'), starting: t('backendStarting'),
        'waiting-idle': t('backendWaitingIdle'), 'waiting-status': t('backendWaitingStatus'), 'cooling-down': t('backendCooling', { time: new Date(operation.eligibleAt).toLocaleString() }), 'invalid-release-date': t('backendInvalidDate'), cancelled: t('backendCancelled'),
        installed: finished('backendInstalled'), updated: finished('backendUpdated'), 'up-to-date': t('backendUpToDate'), failed: t('backendFailed', { reason: operation.reason }) })[operation.phase] : '';
      // 开关和下拉立即保存，只采纳这几项与新的版本号；卡片里未保存的连接设置和模型草稿保留。
      const applyNow = (patch) => perform(async () => {
        const result = await request({ action: 'patch', patch, revision: view.revision });
        publishConfig(result.config);
        const applied = { ...patch };
        if (Object.hasOwn(patch, 'autoRouteMode') || Object.hasOwn(patch, 'autoRoute')) {
          applied.autoRouteMode = result.config.autoRouteMode;
          delete applied.autoRoute;
        }
        setView((old) => {
          const nextConfig = { ...old.config, ...applied };
          if (Object.hasOwn(applied, 'autoRouteMode')) delete nextConfig.autoRoute;
          return { ...withSavedModels(result, old), config: nextConfig };
        });
        if (Object.hasOwn(patch, 'contextWindowLimit')) setCustomContextLimit(null);
        if (result.sync && !result.sync.ok) setNotice({ error: true, text: t('saveFailed', { reason: result.sync.reason }) });
      });
      const setKeepAwake = (keepAwake) => perform(async () => {
        const result = await request({ action: 'magpie-settings', keepAwake });
        setView((old) => ({ ...old, magpieSettings: result.magpieSettings }));
      });
      const openMagpie = () => {
        if ((config.startMode ?? 'web') !== 'tray' && typeof onOpenPage === 'function' && onOpenPage({ magpiePath: config.magpiePath || '' }) === true) return;
        return perform(async () => {
          const result = await request({ action: 'backend-open', magpiePath: config.magpiePath || '' });
          setView((old) => ({ ...old, backend: result.backend, magpieSettings: result.magpieSettings }));
          setNotice({ text: t((result.opened ?? config.startMode ?? 'web') === 'web' ? 'openedWeb' : 'openedWindow') });
        }, 'open');
      };
      const magpieSettings = view.magpieSettings;
      const syncCatalog = () => perform(async () => {
        const previousIds = new Set((view.savedModels ?? config.models).map((model) => model.id));
        const result = await request({ action: 'sync-catalog', config, revision: view.revision, apiKey: key || undefined });
        publishConfig(result.config); setView(withSavedModels(result)); setDirty(false); setKey(''); setSearch(''); setRouteSearch(''); setRouteConfirm(null); setCategoryFilters({ provider: '', model: '' }); setExpanded(new Set());
        dragSource.current = null; setDrag(null);
        // 兼容尚未返回导入统计的旧后端；比较完整已保存清单，不用筛选后的可见行或模型总数差。
        const added = Number.isSafeInteger(result.catalogChanges?.added) && result.catalogChanges.added >= 0
          ? result.catalogChanges.added : new Set(result.config.models.filter((model) => !previousIds.has(model.id)).map((model) => model.id)).size;
        const imported = added ? t('catalogAdded', { count: added }) : t('catalogUnchanged');
        setNotice({ error: !result.sync.ok, text: `${imported} ${result.sync.ok ? t('mirrored', { count: result.sync.count }) : t('saveFailed', { reason: result.sync.reason })}` });
      }, 'sync-catalog');
      const save = () => perform(async () => {
        const result = await request({ action: 'save', config, revision: view.revision, apiKey: key || undefined });
        sanitizeCategories(result.config.models);
        publishConfig(result.config); setView(withSavedModels(result)); setDirty(false); setKey('');
        setNotice({ error: !result.sync.ok, text: result.sync.ok ? t('saved', { count: result.sync.count }) : t('saveFailed', { reason: result.sync.reason }) });
      }, 'save');
      // 与 WorkBuddy 一致：当前勾选和已保存勾选都在置顶区；取消已保存项后不立即抽走，保存成功才下移。
      const savedSelected = new Set((view.savedModels ?? rows).filter((row) => row.enabled).map(keyOf));
      const pinned = (row) => row.enabled || savedSelected.has(keyOf(row));
      const categoryLabels = { model: t('newModel'), provider: t('unknownProvider'), other: t('otherModel') };
      const providerOptions = categoryOptions(rows, 'provider', view.providerNames, categoryLabels);
      const modelOptions = categoryOptions(rows, 'model', view.providerNames, categoryLabels);
      // 编辑或删除导致当前类别消失时自动回到“全部”，避免下拉框显示与过滤条件不一致。
      const providerFilter = providerOptions.some((option) => option.key === categoryFilters.provider) ? categoryFilters.provider : '';
      const modelFilter = modelOptions.some((option) => option.key === categoryFilters.model) ? categoryFilters.model : '';
      // “其他”类（非主流系列与空白行）默认沉到列表底部；已勾选的仍按置顶规则优先，只影响展示不改保存顺序。
      const isOther = (row) => modelCategory(row, 'model', view.providerNames, categoryLabels).other;
      // 屏蔽项只控制可见行，完整清单仍用于保存、同步与自动路由。
      const visible = rows.map((row, index) => ({ row, index }))
        .filter(({ row }) => !config.hideSmallContext || !row.contextWindow || row.contextWindow >= config.smallContextLimit)
        .filter(({ row }) => !config.hideNonVision || row.input.includes('image'))
        .filter(({ row }) => `${row.id} ${labelFor(row)}`.toLowerCase().includes(search.toLowerCase()))
        .filter(({ row }) => !providerFilter || modelCategory(row, 'provider', view.providerNames, categoryLabels).key === providerFilter)
        .filter(({ row }) => !modelFilter || modelCategory(row, 'model', view.providerNames, categoryLabels).key === modelFilter)
        .sort((a, b) => Number(pinned(b.row)) - Number(pinned(a.row)) || Number(isOther(a.row)) - Number(isOther(b.row)));
      const visibleIndexes = new Set(visible.map(({ index }) => index));
      const selectVisible = (enabled) => update({ models: rows.map((m, i) => visibleIndexes.has(i) ? keepKey(m, { ...m, enabled }) : m) });
      const changeCategory = (mode, value) => {
        dragSource.current = null; setDrag(null);
        setCategoryFilters((current) => ({ ...current, [mode]: value }));
      };
      // 排序模式决定「从 Magpie 同步」的顺序：model 按模型名称（默认）、manual 保留现有顺序。
      // 拖动、按供应商排序、只排部分搜索或分类结果都算手动；对完整清单按模型排序则恢复自动排序。
      const orderMode = config.manualOrder ? 'manual' : 'model';
      const reorder = (order, mode) => {
        const same = order.every((index, i) => index === i);
        // 原位放下不算排序；顺序没变但模式变化时也需要保存。
        if (same && (mode === 'manual' || orderMode === mode)) return;
        update({ ...(same ? {} : { models: order.map((index) => rows[index]) }), manualOrder: mode === 'manual' });
        if (!same) setExpanded((old) => new Set([...old].map((i) => order.indexOf(i))));
      };
      const move = (index, target) => reorder(moveModel(rows.map((_row, i) => i), index, target), 'manual');
      // 只替换匹配条目所在的位置，隐藏模型原位置不动；sorted 是可见条目的新排列。
      const applySorted = (sorted, mode) => {
        const order = rows.map((_row, i) => i);
        // 置顶和分类会改变 visible 的展示顺序；配置位置必须按原始下标排列，不能把显示位置当成保存位置。
        const positions = visible.map(({ index }) => index).sort((a, b) => a - b);
        positions.forEach((index, i) => { order[index] = visible[sorted[i]].index; });
        reorder(order, visible.length === rows.length ? mode : 'manual');
        dragSource.current = null; setDrag(null);
      };
      const sort = (mode) => {
        if (busy || visible.length < 2) return;
        applySorted(sortModelIndexes(visible.map(({ row }) => row), mode, view.providerNames), mode === 'model' ? 'model' : 'manual');
      };
      // 拖动：其它行实时让出空位（样式过渡），松手后各行已在目标位置，直接换成新顺序。
      // 落点按列表里各行未位移的布局位置计算，让位的位移不会反过来改变落点。
      const slotAt = (event) => {
        const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
        const slot = [...event.currentTarget.children].findIndex((node) => y < node.offsetTop + node.offsetHeight / 2);
        return slot < 0 ? event.currentTarget.children.length : slot;
      };
      // 正常放下后浏览器仍会触发 dragend，此时已无拖动；取消拖动则先让各行滑回原位再清除状态。
      const endDrag = () => {
        const cancelled = dragSource.current !== null;
        dragSource.current = null;
        if (!cancelled) return setDrag(null);
        setDrag((old) => old ? { ...old, slot: undefined, ending: true } : null);
        setTimeout(() => setDrag((old) => old?.ending ? null : old), REORDER_MS);
      };
      // 只接受本卡片手柄发起的拖动；外部文本、另一张卡片及已过期的草稿不能触发排序。
      const canDrop = () => !busy && dragSource.current?.rows === rows;
      const dropAt = (slot) => {
        const source = dragSource.current.index;
        dragSource.current = null; setDrag(null);
        // 落在自己原来的位置（上下两侧的空隙）不算移动，搜索时也不会挪动夹在中间的隐藏模型。
        const at = visible.findIndex(({ index }) => index === source);
        if (slot === at || slot === at + 1) return;
        // visible 可能经过置顶而不同于配置顺序。向下落在前一可见项之后、向上落在后一可见项之前，
        // 再按源项是否先从配置中移除换算最终下标；搜索时其它隐藏项仍只随源项让位。
        const target = slot < at
          ? visible[slot].index - Number(source < visible[slot].index)
          : visible[slot - 1].index + Number(source > visible[slot - 1].index);
        move(source, target);
      };
      const sourceAt = drag ? visible.findIndex(({ index }) => index === drag.source) : -1;
      // 拖动中每行的位移：被拖的行移到落点，途经的行向反方向让出它的高度。
      const shiftOf = (position) => {
        const slot = drag?.slot, sizes = drag?.sizes ?? [];
        if (sourceAt < 0 || slot === undefined) return 0;
        const span = (from, to) => sizes.slice(from, to).reduce((sum, size) => sum + size, 0);
        if (position === sourceAt) return slot > sourceAt ? span(sourceAt + 1, slot) : -span(slot, sourceAt);
        if (slot > sourceAt + 1 && position > sourceAt && position < slot) return -(sizes[sourceAt] ?? 0);
        if (slot < sourceAt && position >= slot && position < sourceAt) return sizes[sourceAt] ?? 0;
        return 0;
      };
      const remove = (index) => {
        update({ models: rows.filter((_m, i) => i !== index) });
        setExpanded((old) => new Set([...old].filter((i) => i !== index).map((i) => i > index ? i - 1 : i)));
      };
      const selected = rows.filter((m) => m.enabled).length;
      const unsupported = backend?.supported === false;
      // 设置行：左侧标题与一句说明，右侧控件；开关整行可点。
      const row = (title, hint, control, as = 'div') => h(as, { className: 'row' },
        h('span', { className: 'row-text' }, h('span', { className: 'row-title' }, title), hint ? h('span', { className: 'row-hint' }, hint) : null),
        h('span', { className: 'row-control' }, control));
      const toggle = (title, hint, checked, change, disabled) => row(title, hint,
        h('input', { type: 'checkbox', role: 'switch', className: 'switch', 'aria-label': title, checked, disabled, onChange: (e) => change(e.target.checked) }), 'label');
      const choice = (title, hint, value, options, change, disabled) => row(title, hint,
        h('div', { className: 'segmented', role: 'radiogroup', 'aria-label': title }, ...options.map(([option, label]) => h('button', {
          key: option, type: 'button', role: 'radio', 'aria-checked': value === option, className: value === option ? 'active' : '', disabled,
          onClick: () => value === option ? undefined : change(option),
        }, label))));
      const addModel = () => { update({ models: [...rows, { id: '', name: '', enabled: true, input: ['text'], reasoningEfforts: [] }] }); setExpanded((old) => new Set([...old, rows.length])); };
      const checkConnection = () => perform(async () => { const result = await request({ action: 'check', baseURL: config.baseURL, apiKey: key || undefined }); setNotice({ text: t('connected', { version: result.version }) }); }, 'check');
      const pluginUpdate = updater.model.version?.phase === 'ready' && updater.model.version.updateAvailable;
      const openLabel = config.startMode === 'tray' ? 'openWindow' : 'openWeb';
      const openBlocked = operation?.running && (config.startMode === 'tray' || ['stopping', 'installing', 'starting'].includes(operation.phase));

      const header = h('header', { className: 'head' },
        h('div', null,
          h('div', { className: 'title' }, h(MagpieGlyph, { size: 20 }), h('h3', null, t('title'))),
          h('p', { className: 'head-desc' }, t('description')),
          h('div', { className: 'chips' },
            h('span', { className: `chip${gateway?.online ? ' ok' : gateway ? ' off' : ''}`, role: 'status' }, h('span', { className: 'dot', 'aria-hidden': true }),
              !gateway ? t('gatewayChecking') : gateway.online ? t('gatewayOnline', { version: gateway.version ?? '' }).trim() : t('gatewayOffline')),
            h('button', { type: 'button', className: 'chip', onClick: () => setTab('updates') },
              backend?.version ? t('programVersion', { version: backend.version }) : t(backend?.installed ? 'backendUnknown' : 'programMissing'),
              backend?.updateAvailable ? h('span', { className: 'new' }, ` · ${t('programUpgrade', { version: backend.latest.version })}`) : null))),
        button(t(openBlocked && operation.upgrading ? 'openUpgrading' : openLabel), openMagpie, {
          disabled: busy || openBlocked || unsupported || !backend?.installed || !backend?.version,
          'aria-busy': modelBusy === 'open',
        }));

      const tabs = h('div', { className: 'tabs', role: 'tablist' }, ...TABS.map(([id, label]) => h('button', {
        key: id, type: 'button', role: 'tab', className: 'tab', id: `dsm-mp-tab-${id}`, 'aria-selected': tab === id, 'aria-controls': 'dsm-mp-panel', onClick: () => { setTab(id); setTavilyRemoveRef(null); setRouteConfirm(null); },
      }, t(label),
      id === 'models' ? h('span', { key: rows.length, className: 'count' }, rows.length) : null,
      id === 'channels' && blockedChannels.length ? h('span', { className: 'count' }, blockedChannels.length) : null,
      id === 'updates' && (backend?.updateAvailable || pluginUpdate) ? h('span', { className: 'mark', 'aria-hidden': true }) : null)));

      const modelList = h('div', {
        className: `model-list${drag ? ' sorting' : ''}`, ref: listRef,
        onDragOver: (event) => {
          if (!canDrop()) return;
          event.preventDefault(); event.dataTransfer.dropEffect = 'move';
          const slot = slotAt(event), { index: source, sizes } = dragSource.current;
          setDrag((old) => old?.slot === slot && !old.ending ? old : { source, sizes, slot });
        },
        onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDrag((old) => old ? { ...old, slot: undefined } : null); },
        onDrop: (event) => { if (!canDrop()) return; event.preventDefault(); dropAt(slotAt(event)); },
      }, ...visible.map(({ row: model, index }, position) => {
        const shift = shiftOf(position);
        const rawContext = Number(model.contextWindow) > 0 ? Number(model.contextWindow) : 0;
        const contextLimit = config.contextWindowLimit ?? 500_000;
        const cappedContext = rawContext && contextLimit > 0 ? Math.min(rawContext, contextLimit) : rawContext;
        const contextBadge = !rawContext ? null : h('span', {
          className: 'badge',
          title: cappedContext < rawContext ? t('contextCappedTitle', { effective: cappedContext, original: rawContext }) : String(rawContext),
        }, cappedContext < rawContext ? formatCappedTokens(cappedContext) : formatTokens(rawContext));
        return h('div', {
          className: `model${expanded.has(index) ? ' expanded' : ''}${drag?.source === index ? ' dragging' : ''}`, key: keyOf(model),
          'data-key': keyOf(model), 'data-shift': shift || undefined, style: shift ? { transform: `translateY(${shift}px)` } : undefined,
        },
        h('div', { className: 'model-header' },
          button(h('svg', { viewBox: '0 0 16 20', fill: 'currentColor', 'aria-hidden': true }, ...[5, 10, 15].flatMap((cy) => [5, 11].map((cx) => h('circle', { key: `${cx}-${cy}`, cx, cy, r: 1.4 })))), undefined, {
            className: 'model-drag', draggable: !busy && rows.length > 1, disabled: busy || rows.length < 2,
            title: t('drag', { name: labelFor(model) }), 'aria-label': t('drag', { name: labelFor(model) }),
            onDragStart: (event) => {
              if (busy || rows.length < 2) { event.preventDefault(); return; }
              // 各可见行连同行距的高度，供让位计算；拖动期间布局不变，开始时量一次即可。
              const items = [...(event.currentTarget.closest?.('.model-list')?.children ?? [])];
              const sizes = items.map((node, i) => items[i + 1] ? items[i + 1].offsetTop - node.offsetTop : node.offsetHeight);
              const current = dragSource.current = { index, rows, sizes };
              event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', model.id);
              event.dataTransfer.setDragImage?.(event.currentTarget.closest?.('.model') ?? event.currentTarget.parentElement, 20, 20);
              // 浏览器在 dragstart 之后才截取拖动图像；占位样式推迟一帧，免得拖出去的图像也是半透明的。
              setTimeout(() => { if (dragSource.current === current) setDrag((old) => old ?? { source: index, sizes }); }, 0);
            }, onDragEnd: endDrag,
            onKeyDown: (event) => {
              if (busy || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
              const neighbor = visible[visible.findIndex((item) => item.index === index) + (event.key === 'ArrowUp' ? -1 : 1)];
              if (!neighbor) return;
              event.preventDefault();
              move(index, neighbor.index);
            },
          }),
          h('label', { className: 'model-select', title: model.id }, h('input', { type: 'checkbox', checked: model.enabled, disabled: busy, onChange: (e) => updateRow(index, { enabled: e.target.checked }) }), h('span', { className: 'model-name' }, labelFor(model))),
          button(h('svg', { viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true }, h('path', { d: 'm6 3 5 5-5 5', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' })), () => setExpanded((old) => { const next = new Set(old); if (next.has(index)) next.delete(index); else next.add(index); return next; }), { className: 'model-toggle', 'aria-expanded': expanded.has(index), 'aria-controls': `dsm-mp-details-${index}`, 'aria-label': t(expanded.has(index) ? 'collapse' : 'expand', { name: labelFor(model) }) }),
          h('div', { className: 'model-badges' },
            !model.input.includes('image') ? h('span', { className: 'badge' }, t('noVision')) : null,
            h('span', { className: 'badge provider-badge' }, modelCategory(model, 'provider', view.providerNames, categoryLabels).label),
            contextBadge),
          h('div', { className: 'model-actions' }, button(t('remove'), () => remove(index), { className: 'danger' }))),
        h('div', { className: 'model-details', id: `dsm-mp-details-${index}`, hidden: !expanded.has(index) },
          h('div', { className: 'fields' }, field(t('id'), model.id, (id) => updateRow(index, { id }), { placeholder: 'provider/model-id', spellCheck: false }), field(t('modelName'), model.name, (name) => updateRow(index, { name }), { placeholder: t('nameHint') })),
          h('div', { className: 'fields' },
            field(t('context'), model.contextWindow, (contextWindow) => updateRow(index, { contextWindow }), { type: 'number', min: 1, placeholder: t('unspecified') }),
            field(t('output'), model.maxTokens, (maxTokens) => updateRow(index, { maxTokens }), { type: 'number', min: 1, placeholder: t('unspecified') }),
            field(t('efforts'), model.effortText ?? model.reasoningEfforts.join(', '), (value) => updateRow(index, { effortText: value, reasoningEfforts: value.split(/[,，]/).map((x) => x.trim().toLowerCase()).filter(Boolean) }), { placeholder: t('effortHint') }),
            h('label', null, h('input', { type: 'checkbox', disabled: busy, checked: model.input.includes('image'), onChange: (e) => updateRow(index, { input: e.target.checked ? ['text', 'image'] : ['text'] }) }), t('vision'))))); }));

      const panels = {
        autoRoute: () => {
          const routeDisabled = busy || !view.editable;
          const routeMode = config.autoRouteMode ?? (config.autoRoute ? 'all' : 'off');
          const channelFilter = config.autoRouteChannelFilter ?? 'exclude';
          const selectedChannels = config.autoRouteChannels ?? [];
          const selectedChannelSet = new Set(selectedChannels);
          const modelFilter = config.autoRouteModelFilter ?? 'exclude';
          const selectedModels = config.autoRouteModels ?? [];
          const selectedModelSet = new Set(selectedModels);
          const preview = planAutoRoutePreview(config, view.providerNames, view.autoRouteGroups);
          const modeHint = {
            off: t('autoRouteOffHint'), channel: t('autoRouteByChannelHint'),
            model: t('autoRouteByModelHint'), custom: t('autoRouteCustomHint'), all: t('autoRouteAllHint'),
          }[routeMode] ?? t('autoRouteOffHint');

          const parts = [
            choice(t('autoRouteMode'), modeHint, routeMode, [
              ['off', t('autoRouteOff')], ['channel', t('autoRouteByChannel')],
              ['model', t('autoRouteByModel')], ['custom', t('autoRouteCustom')], ['all', t('autoRouteAll')],
            ], (autoRouteMode) => { setRouteConfirm(null); return applyNow({ autoRouteMode }); }, routeDisabled),
          ];

          if (routeMode === 'channel') {
            const channelMap = new Map();
            for (const row of rows) {
              if (!row.enabled || !row.id?.trim()) continue;
              const provider = modelProvider(row);
              if (!provider) continue;
              const existing = channelMap.get(provider);
              if (existing) existing.count++;
              else channelMap.set(provider, { id: provider, label: providerLabel(provider, view.providerNames), count: 1 });
            }
            for (const id of selectedChannels) {
              if (!channelMap.has(id)) channelMap.set(id, { id, label: providerLabel(id, view.providerNames), count: 0 });
            }
            const channelItems = [...channelMap.values()].sort((a, b) => Number(a.count === 0) - Number(b.count === 0)
              || compareModelText(a.label, b.label) || a.id.localeCompare(b.id));
            const activeChannels = channelItems.filter((item) => item.count > 0);
            const checkedActive = activeChannels.filter((item) => selectedChannelSet.has(item.id)).length;
            const toggleChannel = (id, checked) => {
              const next = checked
                ? (selectedChannelSet.has(id) ? selectedChannels : [...selectedChannels, id])
                : selectedChannels.filter((item) => item !== id);
              return applyNow({ autoRouteChannels: next });
            };
            const selectAllChannels = (checked) => {
              const next = checked
                ? [...new Set([...selectedChannels, ...activeChannels.map((item) => item.id)])]
                : [];
              if (next.length === selectedChannels.length && next.every((id, i) => id === selectedChannels[i])) return;
              return applyNow({ autoRouteChannels: next });
            };
            parts.push(
              choice(t('autoRouteChannelFilter'), t(channelFilter === 'exclude' ? 'autoRouteChannelExcludeHint' : 'autoRouteChannelIncludeHint'),
                channelFilter, [['exclude', t('autoRouteChannelExclude')], ['include', t('autoRouteChannelInclude')]],
                (autoRouteChannelFilter) => applyNow({ autoRouteChannelFilter }), routeDisabled),
              h('div', { className: 'list-head' },
                h('span', { className: 'count' }, channelFilter === 'exclude'
                  ? t('autoRouteChannelExcludeCount', { selected: checkedActive, total: activeChannels.length, routed: activeChannels.length - checkedActive })
                  : t('autoRouteChannelIncludeCount', { selected: checkedActive, total: activeChannels.length })),
                h('div', { className: 'list-actions' },
                  button(t('all'), () => selectAllChannels(true), { className: 'ghost', disabled: routeDisabled || !activeChannels.length }),
                  button(t('none'), () => selectAllChannels(false), { className: 'ghost', disabled: routeDisabled || !selectedChannels.length }))),
              !channelItems.length
                ? h('p', { className: 'empty' }, t('autoRouteChannelsEmpty'))
                : h('div', { className: 'route-list' }, ...channelItems.map((item) => {
                  const checked = selectedChannelSet.has(item.id);
                  const routed = channelFilter === 'exclude' ? !checked : checked;
                  return h('label', { key: item.id, className: 'route-item' },
                    h('input', { type: 'checkbox', checked, disabled: routeDisabled, 'aria-label': item.label, onChange: (e) => toggleChannel(item.id, e.target.checked) }),
                    h('span', { className: 'route-item-text' },
                      h('span', { className: 'route-item-title' }, item.label,
                        item.label.toLowerCase() !== item.id.toLowerCase() ? h('code', null, item.id) : null)),
                    h('span', { className: 'route-badges' },
                      h('span', { className: 'badge' }, item.count > 0 ? t('autoRouteModelCount', { count: item.count }) : t('autoRouteNoEnabledModels')),
                      item.count > 0 ? h('span', { className: `badge${routed ? ' routed' : ''}` }, t(routed ? 'autoRouteBadgeRouted' : 'autoRouteBadgeDirect')) : null));
                })),
            );
          }

          if (routeMode === 'model') {
            const activeIds = new Set(preview.allGroups.map((group) => group.id));
            const modelItems = [
              ...preview.allGroups.map((group) => ({
                id: group.id, name: group.name, count: group.members.length, stale: false,
                channels: [...new Set(group.members.map((member) => providerLabel(modelProvider(member), view.providerNames)).filter(Boolean))],
              })),
              ...selectedModels.filter((id) => !activeIds.has(id)).map((id) => ({
                id, name: id.replace(/^auto:/, ''), count: 0, stale: true, channels: [],
              })),
            ];
            const query = routeSearch.trim().toLowerCase();
            const visibleModelItems = query
              ? modelItems.filter((item) => `${item.name} ${item.id} ${item.channels.join(' ')}`.toLowerCase().includes(query))
              : modelItems;
            const activeModels = modelItems.filter((item) => !item.stale);
            const checkedActive = activeModels.filter((item) => selectedModelSet.has(item.id)).length;
            const toggleModel = (id, checked) => {
              const next = checked
                ? (selectedModelSet.has(id) ? selectedModels : [...selectedModels, id])
                : selectedModels.filter((item) => item !== id);
              return applyNow({ autoRouteModels: next });
            };
            const selectVisibleRouteModels = (checked) => {
              const visibleIds = new Set(visibleModelItems.filter((item) => checked ? !item.stale : true).map((item) => item.id));
              const next = checked
                ? [...new Set([...selectedModels, ...visibleIds])]
                : (query ? selectedModels.filter((id) => !visibleIds.has(id)) : []);
              if (next.length === selectedModels.length && next.every((id, i) => id === selectedModels[i])) return;
              return applyNow({ autoRouteModels: next });
            };
            parts.push(
              choice(t('autoRouteModelFilter'), t(modelFilter === 'exclude' ? 'autoRouteModelExcludeHint' : 'autoRouteModelIncludeHint'),
                modelFilter, [['exclude', t('autoRouteModelExclude')], ['include', t('autoRouteModelInclude')]],
                (autoRouteModelFilter) => applyNow({ autoRouteModelFilter }), routeDisabled),
              modelItems.length ? h('div', { className: 'toolbar' },
                h('input', { className: 'search', type: 'search', placeholder: t('autoRouteModelSearch'), 'aria-label': t('autoRouteModelSearch'), value: routeSearch, onChange: (e) => setRouteSearch(e.target.value) })) : null,
              h('div', { className: 'list-head' },
                h('span', { className: 'count' }, modelFilter === 'exclude'
                  ? t('autoRouteModelExcludeCount', { selected: checkedActive, total: activeModels.length, routed: activeModels.length - checkedActive })
                  : t('autoRouteModelIncludeCount', { selected: checkedActive, total: activeModels.length })),
                h('div', { className: 'list-actions' },
                  button(t('all'), () => selectVisibleRouteModels(true), { className: 'ghost', disabled: routeDisabled || !visibleModelItems.some((item) => !item.stale) }),
                  button(t('none'), () => selectVisibleRouteModels(false), { className: 'ghost', disabled: routeDisabled || !selectedModels.length }))),
              !modelItems.length
                ? h('p', { className: 'empty' }, t('autoRouteModelsEmpty'))
                : !visibleModelItems.length
                  ? h('p', { className: 'empty' }, t('noMatch'))
                  : h('div', { className: 'route-list' }, ...visibleModelItems.map((item) => {
                    const checked = selectedModelSet.has(item.id);
                    const routed = modelFilter === 'exclude' ? !checked : checked;
                    return h('label', { key: item.id, className: 'route-item', title: item.id },
                      h('input', { type: 'checkbox', checked, disabled: routeDisabled, 'aria-label': item.name, onChange: (e) => toggleModel(item.id, e.target.checked) }),
                      h('span', { className: 'route-item-text' },
                        h('span', { className: 'route-item-title' }, item.name),
                        h('span', { className: 'row-hint' }, item.stale ? t('autoRouteNotEnabled') : item.channels.join(' · ') || item.id)),
                      h('span', { className: 'route-badges' },
                        !item.stale ? h('span', { className: 'badge' }, t('autoRouteExitCount', { count: item.count })) : null,
                        !item.stale ? h('span', { className: `badge${routed ? ' routed' : ''}` }, t(routed ? 'autoRouteBadgeRouted' : 'autoRouteBadgeDirect')) : null));
                  })),
            );
          }

          if (routeMode === 'custom') {
            const customChannels = config.autoRouteCustomChannels ?? [];
            const customChannelSet = new Set(customChannels);
            const customModels = config.autoRouteCustomModels ?? [];
            const customModelSet = new Set(customModels);
            const groupByRow = new Map();
            for (const group of preview.allGroups) {
              for (const member of group.members) groupByRow.set(member, group.id);
            }
            const isRowRouted = (row) => {
              const provider = modelProvider(row);
              const groupId = groupByRow.get(row);
              return !(provider && customChannelSet.has(provider)) && !(groupId && customModelSet.has(groupId));
            };

            const channelMap = new Map();
            for (const row of rows) {
              if (!row.enabled || !row.id?.trim()) continue;
              const provider = modelProvider(row);
              if (!provider) continue;
              const routed = isRowRouted(row);
              const existing = channelMap.get(provider);
              if (existing) { existing.count++; if (routed) existing.effectiveCount++; }
              else channelMap.set(provider, { id: provider, label: providerLabel(provider, view.providerNames), count: 1, effectiveCount: Number(routed) });
            }
            for (const id of customChannels) {
              if (!channelMap.has(id)) channelMap.set(id, { id, label: providerLabel(id, view.providerNames), count: 0, effectiveCount: 0 });
            }
            const channelItems = [...channelMap.values()].sort((a, b) => Number(a.count === 0) - Number(b.count === 0)
              || compareModelText(a.label, b.label) || a.id.localeCompare(b.id));
            const activeChannels = channelItems.filter((item) => item.count > 0);
            const directChannelsCount = activeChannels.filter((item) => customChannelSet.has(item.id)).length;

            const activeModelIds = new Set(preview.allGroups.map((group) => group.id));
            const modelItems = [
              ...preview.allGroups.map((group) => ({
                id: group.id, name: group.name, count: group.members.length, stale: false,
                effectiveCount: group.members.filter((member) => isRowRouted(member)).length,
                channels: [...new Set(group.members.map((member) => providerLabel(modelProvider(member), view.providerNames)).filter(Boolean))],
              })),
              ...customModels.filter((id) => !activeModelIds.has(id)).map((id) => ({
                id, name: id.replace(/^auto:/, ''), count: 0, effectiveCount: 0, stale: true, channels: [],
              })),
            ];
            const query = routeSearch.trim().toLowerCase();
            const visibleModelItems = query
              ? modelItems.filter((item) => `${item.name} ${item.id} ${item.channels.join(' ')}`.toLowerCase().includes(query))
              : modelItems;
            const activeModels = modelItems.filter((item) => !item.stale);
            const directModelsCount = activeModels.filter((item) => customModelSet.has(item.id)).length;

            const setChannelRoute = (id, routed) => {
              const excluded = customChannelSet.has(id);
              if (routed ? !excluded : excluded) return;
              const next = routed ? customChannels.filter((item) => item !== id) : [...customChannels, id];
              return applyNow({ autoRouteCustomChannels: next });
            };
            const requestAllChannelsRoute = (routed) => {
              const next = routed ? [] : [...new Set([...customChannels, ...activeChannels.map((item) => item.id)])];
              if (next.length === customChannels.length && next.every((id, i) => id === customChannels[i])) return;
              const count = activeChannels.length || customChannels.length;
              setRouteConfirm({
                title: t(routed ? 'autoRouteConfirmChannelsRouteTitle' : 'autoRouteConfirmChannelsDirectTitle'),
                body: t('autoRouteConfirmChannelsBody', { count }),
                confirmLabel: t(routed ? 'autoRouteConfirmRouteAction' : 'autoRouteConfirmDirectAction'),
                danger: !routed,
                patch: { autoRouteCustomChannels: next },
              });
            };
            const setModelRoute = (id, routed) => {
              const excluded = customModelSet.has(id);
              if (routed ? !excluded : excluded) return;
              const next = routed ? customModels.filter((item) => item !== id) : [...customModels, id];
              return applyNow({ autoRouteCustomModels: next });
            };
            const requestVisibleModelsRoute = (routed) => {
              const visibleIds = new Set(visibleModelItems.filter((item) => routed ? true : !item.stale).map((item) => item.id));
              const next = routed
                ? (query ? customModels.filter((id) => !visibleIds.has(id)) : [])
                : [...new Set([...customModels, ...visibleIds])];
              if (next.length === customModels.length && next.every((id, i) => id === customModels[i])) return;
              const count = query ? visibleIds.size : (activeModels.length || customModels.length);
              setRouteConfirm({
                title: query
                  ? t(routed ? 'autoRouteConfirmFilteredModelsRouteTitle' : 'autoRouteConfirmFilteredModelsDirectTitle', { count })
                  : t(routed ? 'autoRouteConfirmModelsRouteTitle' : 'autoRouteConfirmModelsDirectTitle'),
                body: t('autoRouteConfirmModelsBody', { count }),
                confirmLabel: t(routed ? 'autoRouteConfirmRouteAction' : 'autoRouteConfirmDirectAction'),
                danger: !routed,
                patch: { autoRouteCustomModels: next },
              });
            };
            const routeToggle = (ariaLabel, routed, onSelect) => h('div', { className: 'segmented compact', role: 'radiogroup', 'aria-label': ariaLabel },
              h('button', { type: 'button', role: 'radio', 'aria-checked': routed, className: routed ? 'active' : '', disabled: routeDisabled, onClick: () => onSelect(true) }, t('autoRouteChoiceRoute')),
              h('button', { type: 'button', role: 'radio', 'aria-checked': !routed, className: !routed ? 'active' : '', disabled: routeDisabled, onClick: () => onSelect(false) }, t('autoRouteChoiceDirect')));

            if (!channelItems.length && !modelItems.length) {
              parts.push(h('p', { className: 'empty' }, t('autoRouteModelsEmpty')));
            } else {
              parts.push(
                h('div', { className: 'list-head' },
                  h('span', { className: 'count' }, t('autoRouteCustomChannelsTitle', { total: activeChannels.length, routed: activeChannels.length - directChannelsCount, direct: directChannelsCount })),
                  h('div', { className: 'list-actions' },
                    button(t('autoRouteCustomRouteAll'), () => requestAllChannelsRoute(true), { className: 'ghost', 'aria-label': t('autoRouteCustomChannelsRouteAllAria'), disabled: routeDisabled || !customChannels.length }),
                    button(t('autoRouteCustomDirectAll'), () => requestAllChannelsRoute(false), { className: 'ghost', 'aria-label': t('autoRouteCustomChannelsDirectAllAria'), disabled: routeDisabled || !activeChannels.some((item) => !customChannelSet.has(item.id)) }))),
                !channelItems.length
                  ? h('p', { className: 'empty' }, t('autoRouteChannelsEmpty'))
                  : h('div', { className: 'route-list' }, ...channelItems.map((item) => {
                    const routed = !customChannelSet.has(item.id);
                    const conflictText = routed && item.count > 0
                      ? (item.effectiveCount === 0
                        ? t('autoRouteCustomChannelOverriddenAll')
                        : item.effectiveCount < item.count
                          ? t('autoRouteCustomChannelOverriddenPart', { effective: item.effectiveCount, total: item.count })
                          : '')
                      : '';
                    return h('div', { key: item.id, className: 'route-item custom-route-item' },
                      h('span', { className: 'route-item-text' },
                        h('span', { className: 'route-item-title' }, item.label,
                          item.label.toLowerCase() !== item.id.toLowerCase() ? h('code', null, item.id) : null),
                        item.count === 0
                          ? h('span', { className: 'row-hint' }, t('autoRouteNoEnabledModels'))
                          : conflictText ? h('span', { className: 'row-hint route-conflict' }, conflictText) : null),
                      h('span', { className: 'route-controls' },
                        item.count > 0 ? h('span', { className: 'badge' }, t('autoRouteModelCount', { count: item.count })) : null,
                        routeToggle(t('autoRouteCustomChannelAria', { name: item.label }), routed, (nextRouted) => setChannelRoute(item.id, nextRouted))));
                  })),
                h('div', { className: 'list-head' },
                  h('span', { className: 'count' }, t('autoRouteCustomModelsTitle', { total: activeModels.length, routed: activeModels.length - directModelsCount, direct: directModelsCount })),
                  h('div', { className: 'list-actions' },
                    button(t('autoRouteCustomRouteAll'), () => requestVisibleModelsRoute(true), { className: 'ghost', 'aria-label': t('autoRouteCustomModelsRouteAllAria'), disabled: routeDisabled || !(query ? visibleModelItems.some((item) => customModelSet.has(item.id)) : customModels.length) }),
                    button(t('autoRouteCustomDirectAll'), () => requestVisibleModelsRoute(false), { className: 'ghost', 'aria-label': t('autoRouteCustomModelsDirectAllAria'), disabled: routeDisabled || !visibleModelItems.some((item) => !item.stale && !customModelSet.has(item.id)) }))),
                modelItems.length ? h('div', { className: 'toolbar' },
                  h('input', { className: 'search', type: 'search', placeholder: t('autoRouteModelSearch'), 'aria-label': t('autoRouteModelSearch'), value: routeSearch, onChange: (e) => setRouteSearch(e.target.value) })) : null,
                !modelItems.length
                  ? h('p', { className: 'empty' }, t('autoRouteModelsEmpty'))
                  : !visibleModelItems.length
                    ? h('p', { className: 'empty' }, t('noMatch'))
                    : h('div', { className: 'route-list' }, ...visibleModelItems.map((item) => {
                      const routed = !customModelSet.has(item.id);
                      const channelsText = item.channels.join(' · ') || item.id;
                      const conflictText = !item.stale && routed
                        ? (item.effectiveCount === 0
                          ? t('autoRouteCustomModelOverriddenAll')
                          : item.effectiveCount < item.count
                            ? t('autoRouteCustomModelOverriddenPart', { effective: item.effectiveCount, total: item.count })
                            : '')
                        : '';
                      return h('div', { key: item.id, className: 'route-item custom-route-item', title: item.id },
                        h('span', { className: 'route-item-text' },
                          h('span', { className: 'route-item-title' }, item.name),
                          h('span', { className: 'row-hint' }, item.stale ? t('autoRouteNotEnabled') : channelsText),
                          conflictText ? h('span', { className: 'row-hint route-conflict' }, conflictText) : null),
                        h('span', { className: 'route-controls' },
                          !item.stale ? h('span', { className: 'badge' }, t('autoRouteExitCount', { count: item.count })) : null,
                          routeToggle(t('autoRouteCustomModelAria', { name: item.name }), routed, (nextRouted) => setModelRoute(item.id, nextRouted))));
                    })),
              );
            }
          }

          if (preview.entries.length) {
            parts.push(
              h('details', { key: 'route-preview', className: 'route-preview', open: true },
                h('summary', null, t('autoRoutePreviewSummary', { total: preview.entries.length, routed: preview.routedCount, direct: preview.directCount })),
                h('div', { className: 'route-preview-list' }, ...preview.entries.map((entry) => h('div', { key: entry.id, className: 'route-preview-item' },
                  h('span', { className: 'route-preview-name', title: entry.id }, entry.name),
                  h('span', { className: 'route-preview-meta' },
                    entry.routed && entry.channels.length ? h('span', null, entry.channels.join(' · ')) : null,
                    h('span', { className: `badge${entry.routed ? ' routed' : ''}` }, t(entry.routed ? 'autoRouteBadgeRouted' : 'autoRouteBadgeDirect'))))))),
            );
          }
          if (dirty) parts.push(h('p', { className: 'hint' }, t('autoRouteDraftHint')));
          parts.push(h('p', { className: 'hint route-rules' }, t('autoRouteRulesHint')));
          return parts;
        },
        channels: () => [
          h('div', { className: 'bar spread' }, h('strong', null, t('channelsTitle')),
            button(t('channelRefresh'), refreshChannels, { 'aria-busy': modelBusy === 'channel-status' })),
          h('p', { className: 'hint' }, t('channelsHint')),
          !blockedChannels.length ? h('p', { className: 'empty' }, t('channelsEmpty')) : null,
          ...blockedChannels.map((channel) => h('div', { className: 'row', key: channel.id },
            h('div', { className: 'row-text' },
              h('span', { className: 'row-title' }, channelName(channel), ' ', h('span', { className: 'badge' }, t('channelBlocked'))),
              h('span', { className: 'row-hint' }, channel.provider ?? channel.id),
              h('span', { className: 'row-hint' }, t('channelDetected', { time: new Date(channel.at).toLocaleString(undefined, { timeZone: 'Asia/Shanghai', hour12: false }) }))),
            button(t('channelRecover'), () => recoverChannel(channel), { 'aria-label': `${t('channelRecover')} ${channelName(channel)}`, 'aria-busy': modelBusy === `channel-recover:${channel.id}` }))),
        ],
        // 总开关与屏蔽选项单独一页：模型页只留清单与筛选，避免设置挤占列表空间。
        switches: () => {
          const savedContextLimit = config.contextWindowLimit ?? 500_000;
          const customContextOpen = customContextLimit !== null || !CONTEXT_LIMIT_PRESETS.includes(savedContextLimit);
          const customContextText = customContextLimit ?? formatCustomContextK(savedContextLimit);
          const parsedCustomLimit = parseContextLimit(customContextText);
          const customContextInvalid = Boolean(customContextText.trim() && !parsedCustomLimit);
          const contextDisabled = busy || !view.editable;
          const commitCustomContextLimit = (revertOnInvalid = false) => {
            if (contextDisabled) return;
            if (!parsedCustomLimit) {
              if (revertOnInvalid) setCustomContextLimit(null);
              return;
            }
            if (parsedCustomLimit === savedContextLimit) { setCustomContextLimit(null); return; }
            return applyNow({ contextWindowLimit: parsedCustomLimit });
          };
          const selectContextLimit = (option) => {
            if (option === 'custom') { setCustomContextLimit(''); return; }
            if (option === savedContextLimit) { setCustomContextLimit(null); return; }
            return applyNow({ contextWindowLimit: option });
          };
          const contextLimitControl = h('div', { className: 'segmented', role: 'radiogroup', 'aria-label': t('contextWindowLimit') },
            ...[[0, t('contextLimitUnlimited')], [200_000, t('contextLimit200K')], [500_000, t('contextLimit500K')], [1_000_000, t('contextLimit1M')]].map(([option, label]) => h('button', {
              key: option, type: 'button', role: 'radio', 'aria-checked': !customContextOpen && savedContextLimit === option,
              className: !customContextOpen && savedContextLimit === option ? 'active' : '', disabled: contextDisabled,
              onClick: () => (!customContextOpen && savedContextLimit === option) ? undefined : selectContextLimit(option),
            }, label)),
            customContextOpen
              ? h('label', {
                key: 'custom-input',
                className: `seg-custom active${customContextInvalid ? ' invalid' : ''}`,
                title: customContextInvalid ? t('contextLimitInvalid') : t('contextLimitCustomHint'),
              },
              h('input', {
                type: 'text', inputMode: 'decimal', autoFocus: customContextLimit !== null,
                'aria-label': t('contextLimitCustomInput'), 'aria-invalid': customContextInvalid || undefined,
                placeholder: savedContextLimit > 0 ? formatCustomContextK(savedContextLimit) : '400',
                value: customContextText, disabled: contextDisabled,
                onChange: (e) => setCustomContextLimit(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter') { e.preventDefault(); return commitCustomContextLimit(false); }
                  if (e.key === 'Escape') { e.preventDefault(); setCustomContextLimit(null); e.currentTarget?.blur?.(); }
                },
                onBlur: (e) => {
                  // 焦点直接切到同一分段控件内的预设按钮时，让按钮的 onClick 接管，避免先用旧草稿发请求或置忙。
                  if (e?.currentTarget?.closest?.('.segmented')?.contains?.(e?.relatedTarget)) return;
                  return commitCustomContextLimit(true);
                },
              }),
              h('span', { className: 'seg-unit', 'aria-hidden': true }, 'K'))
              : h('button', {
                key: 'custom', type: 'button', role: 'radio', 'aria-checked': false, className: '',
                disabled: contextDisabled, onClick: () => selectContextLimit('custom'),
              }, t('contextLimitCustom')));
          return [
            toggle(t('sync'), t('syncHint'), config.syncEnabled, (syncEnabled) => applyNow({ syncEnabled }), contextDisabled),
            row(t('contextWindowLimit'), t('contextWindowLimitHint'), contextLimitControl),
            choice(t('hideSmallContext'), t('hideSmallContextHint'), config.hideSmallContext ? config.smallContextLimit : 0,
              [[0, t('contextFilterOff')], [200_000, t('contextFilter200K')], [400_000, t('contextFilter400K')], [500_000, t('contextFilter500K')]],
              (limit) => applyNow({ hideSmallContext: limit !== 0, ...(limit ? { smallContextLimit: limit } : {}) }), contextDisabled),
            toggle(t('hideNonVision'), t('hideNonVisionHint'), config.hideNonVision, (hideNonVision) => applyNow({ hideNonVision }), contextDisabled),
            view.nativeProviders.length ? h('p', { className: 'notice' }, t('native')) : null,
          ];
        },
        models: () => [
          h('div', { className: 'toolbar' },
            h('input', { className: 'search', type: 'search', placeholder: t('search'), 'aria-label': t('search'), value: search, onChange: (e) => setSearch(e.target.value) }),
            button(t('catalog'), syncCatalog, { disabled: busy || !view.editable, 'aria-busy': modelBusy === 'sync-catalog' }),
            button(t('add'), addModel)),
          h('div', { className: 'list-head' },
            h('span', { key: `${selected}/${rows.length}`, className: 'count' }, t('count', { selected, total: rows.length })),
            h('div', { className: 'list-actions' },
              button(t('all'), () => selectVisible(true), { className: 'ghost' }), button(t('none'), () => selectVisible(false), { className: 'ghost' }),
              h('span', { className: 'divider', 'aria-hidden': true }),
              button(t('sortModel'), () => sort('model'), { className: 'ghost', title: t('sortModelHint'), disabled: busy || visible.length < 2 }),
              button(t('sortProvider'), () => sort('provider'), { className: 'ghost', title: t('sortProviderHint'), disabled: busy || visible.length < 2 }),
              h('span', { className: 'divider', 'aria-hidden': true }),
              h('select', { className: 'category-filter', value: modelFilter, disabled: busy, 'aria-label': t('groupModel'), title: t('groupModelHint'), onChange: (event) => changeCategory('model', event.target.value) },
                h('option', { key: '', value: '' }, t('allModels')), ...modelOptions.map((option) => h('option', { key: option.key, value: option.key }, option.label))),
              h('select', { className: 'category-filter', value: providerFilter, disabled: busy, 'aria-label': t('groupProvider'), title: t('groupProviderHint'), onChange: (event) => changeCategory('provider', event.target.value) },
                h('option', { key: '', value: '' }, t('allProviders')), ...providerOptions.map((option) => h('option', { key: option.key, value: option.key }, option.label))))),
          rows.length && (providerFilter || modelFilter) ? h('p', { className: 'hint' }, t('groupedHint')) : rows.length && orderMode === 'manual' ? h('p', { className: 'hint' }, t('manualOrder')) : null,
          !rows.length ? h('p', { className: 'empty' }, t('empty')) : !visible.length ? h('p', { className: 'empty' }, t('noMatch')) : null,
          modelList,
        ],
        connection: () => [
          h('p', { className: 'muted' }, t('connectionHint')),
          h('div', { className: 'fields' },
            field(t('url'), config.baseURL, (baseURL) => update({ baseURL }), { type: 'url', placeholder: 'http://127.0.0.1:3425' }),
            h('label', { className: 'field' }, t('protocol'), h('select', { value: config.api, disabled: busy, onChange: (e) => update({ api: e.target.value }) },
              ...[['openai-completions', 'OpenAI Chat Completions'], ['openai-responses', 'OpenAI Responses'], ['anthropic-messages', 'Anthropic Messages']].map(([value, label]) => h('option', { key: value, value }, label)))),
            field(t('key'), key, (value) => { setKey(value); setDirty(true); }, { type: 'password', autoComplete: 'new-password', disabled: busy || !view.keyWritable, placeholder: t(view.keyConfigured ? 'keySaved' : 'keyEmpty') })),
          h('p', { className: 'hint' }, t(view.keyWritable ? 'keyHint' : 'keyReadonly')),
          h('div', { className: 'bar', style: { marginTop: 14 } }, button(t('check'), checkConnection, { 'aria-busy': modelBusy === 'check' })),
        ],
        webSearch: () => [
          h('p', { className: 'hint' }, t('webSearchHint')),
          h('p', { role: 'status' }, t(!webSearch?.available ? 'webSearchUnsupported' : usesMagpieSearch ? 'webSearchActive' : 'webSearchInactive')),
          h('div', { className: 'bar' }, button(t(usesMagpieSearch ? 'webSearchRestore' : 'webSearchEnable'), switchSearch, {
            className: usesMagpieSearch ? '' : 'primary', disabled: busy || !webSearch?.editable || (!usesMagpieSearch && !webSearch.available),
            'aria-busy': modelBusy === 'search-select',
          })),
          webSearch?.available && !webSearch.editable ? h('p', { className: 'hint' }, t('webSearchReadOnly')) : null,
          webSearch?.localKeyEntry ? h('section', { 'aria-label': t('tavilyKeys') },
            h('div', { className: 'list-head' },
              h('h4', { className: 'count' }, t('tavilyKeys'), ' ', tavily.keys && h('span', { className: 'chip' }, t('tavilyCount', { count: tavily.keys.length }))),
              button(t('tavilyRefresh'), () => refreshTavily(true), { disabled: busy || tavily.loading, 'aria-busy': tavily.loading })),
            tavily.loading && h('p', { className: 'hint', role: 'status' }, t('tavilyLoading')),
            tavily.error && h('p', { className: 'notice error', role: 'alert' }, tavily.error),
            tavily.keys?.map((key) => {
              const { ref, masked, off, quota } = key;
              const confirming = tavilyRemoveRef === ref;
              const remaining = !quota ? t('tavilyQuotaUnknown') : quota.unlimited ? t('tavilyUnlimited') :
                t('tavilyQuota', { remaining: quota.remaining.toLocaleString(), limit: quota.limit.toLocaleString() });
              return h('div', { key: ref, className: 'row' },
                h('div', { className: 'row-text' },
                  h('span', { className: 'row-title' }, h('code', null, masked), off && h('span', { className: 'chip' }, t('tavilyKeyOff'))),
                  h('span', { className: 'row-hint' }, remaining, quota?.shared && [' · ', t('tavilyQuotaShared')],
                    quota?.paygoLeft && [' · ', t('tavilyPaygo', { count: quota.paygoLeft.toLocaleString() })]),
                  confirming && h('p', { className: 'row-hint' }, t(tavily.keys.length === 1 ? 'tavilyRemoveLast' : 'tavilyRemovePrompt', { key: masked }))),
                h('div', { className: 'bar' }, confirming ? [
                  button(t('tavilyConfirmRemove'), () => removeTavilyKey(key), { key: 'confirm', className: 'danger', 'aria-busy': modelBusy === 'search-key-remove' }),
                  button(t('tavilyCancelRemove'), () => setTavilyRemoveRef(null), { key: 'cancel' }),
                ] : button(t('tavilyRemove'), () => setTavilyRemoveRef(ref), { className: 'danger', 'aria-label': t('tavilyRemovePrompt', { key: masked }) })));
            })) : null,
          webSearch?.localKeyEntry ? h('div', { className: 'fields' },
            field(t('tavilyKey'), tavilyKey, setTavilyKey, { type: 'password', autoComplete: 'new-password', maxLength: 1024 }),
            h('p', { className: 'hint' }, t('tavilyKeyHint')),
            h('div', { className: 'bar' }, button(t('tavilyAdd'), addTavilyKey, {
              disabled: busy || !tavilyKey.trim(), 'aria-busy': modelBusy === 'search-key-add',
            }))) : webSearch?.localKeyEntry === false && config.enabled ? h('p', { className: 'hint' }, t('tavilyRemote')) : null,
          h('div', { className: 'fields' }, field(t('webSearchQuery'), searchQuery, setSearchQuery, { type: 'search' })),
          h('div', { className: 'bar' }, button(t('webSearchTest'), testSearch, { disabled: busy || !searchQuery.trim(), 'aria-busy': modelBusy === 'search-test' })),
          testResult && h('section', { className: 'search-results', 'aria-live': 'polite' },
            h('h4', null, t('webSearchResults', { query: testResult.query })),
            testResult.content && h('p', { className: 'search-result-text' }, testResult.content),
            testResult.sources.length > 0 && h('ol', null, testResult.sources.map(({ title, url, snippet }) =>
              h('li', { key: url },
                h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, title || url),
                title && h('p', { className: 'row-hint' }, url),
                snippet && h('p', { className: 'search-result-text' }, snippet)))),
            !testResult.content && testResult.sources.length === 0 && h('p', { className: 'hint' }, t('webSearchEmpty')),
            testResult.truncated && h('p', { className: 'hint' }, t('webSearchTruncated'))),
        ],
        preferences: () => [
          h('h4', { className: 'group' }, t('groupProgram')),
          choice(t('startMode'), t('startModeHint'), config.startMode ?? 'web', [['web', t('startModeWeb')], ['tray', t('startModeTray')]],
            (startMode) => applyNow({ startMode }), busy || !view.editable || unsupported),
          toggle(t('autoStart'), t('autoStartHint'), config.autoStart !== false, (autoStart) => applyNow({ autoStart }), busy || !view.editable || unsupported),
          toggle(t('closeOnExit'), t('closeOnExitHint'), config.closeOnExit === true, (closeOnExit) => applyNow({ closeOnExit }), busy || !view.editable || unsupported),
          toggle(t('dailyModels'), t('dailyModelsHint'), config.dailyModels !== false, (dailyModels) => applyNow({ dailyModels }), busy || !view.editable),
          h('p', { className: 'hint', role: 'status' }, t(config.dailyModels === false ? 'dailyModelsDisabled'
            : ({ completed: 'dailyModelsDone', refreshing: 'dailyModelsRunning', syncing: 'dailyModelsRunning',
              'waiting-idle': 'dailyModelsWaiting', 'waiting-status': 'dailyModelsWaiting', 'local-only': 'dailyModelsLocal',
              retrying: 'dailyModelsFailed', failed: 'dailyModelsFailed' }[view.modelRefresh?.phase] ?? 'dailyModelsPending'))),
          h('h4', { className: 'group' }, t('groupMagpieSettings'), h('span', null, t('groupMagpieSettingsHint'))),
          toggle(t('autoLightweight'), t('autoLightweightHint'), config.autoLightweight !== false, (autoLightweight) => applyNow({ autoLightweight }), busy || !view.editable || unsupported),
          choice(t('keepAwake'), magpieSettings?.available ? t('keepAwakeHint') : t('magpieSettingsMissing'), magpieSettings?.keepAwake ?? 'off',
            [['off', t('keepAwakeOff')], ['on', t('keepAwakeOn')], ['display', t('keepAwakeDisplay')]], setKeepAwake, busy || !magpieSettings?.available),
          h('h4', { className: 'group' }, t('groupDsh')),
          choice(t('sidebarEntry'), t('sidebarEntryHint'), config.sidebarEntry ?? 'auto', Object.entries(SIDEBAR_MODES).map(([value, label]) => [value, t(label)]),
            (sidebarEntry) => applyNow({ sidebarEntry }), busy || !view.editable),
        ],
        updates: () => [
          toggle(t('autoUpdate'), t('autoUpdateHint'), config.autoUpdate !== false, (autoUpdate) => applyNow({ autoUpdate }), busy || !view.editable),
          h('section', { className: 'block backend' },
            h('div', { className: 'bar spread' }, h('h4', null, t('backendTitle')),
              h('div', { className: 'bar' },
                button(t('backendCheck'), () => backendAction('backend-check'), { disabled: busy || operation?.running || unsupported, 'aria-busy': modelBusy === 'backend-check' }),
                button(t(backend?.installed ? 'backendUpgrade' : 'backendDownload'), () => backendAction('backend-install'), {
                  className: !backend?.installed || backend?.updateAvailable ? 'primary' : '',
                  // 下载升级在后台进行（含自动更新），请求返回后按程序操作是否在跑继续转圈
                  'aria-busy': modelBusy === 'backend-install' || Boolean(operation?.running),
                  disabled: busy || operation?.running || unsupported || (backend?.installed && (!backend.version || (backend.latest && !backend.updateAvailable))),
                }))),
            h('div', { className: 'versions' },
              h('span', null, backend?.version ? t('backendCurrent', { version: backend.version }) : t(backend?.installed ? 'backendUnknown' : 'backendMissing')),
              backend?.latest ? h('span', null, t('backendLatest', { version: backend.latest.version })) : null),
            backend?.reason ? h('p', { className: 'notice error', role: 'alert' }, backend.reason) : null,
            backendPhase ? h('p', { className: `notice${operation.phase === 'failed' || operation.launchError ? ' error' : ''}`, role: operation.phase === 'failed' || operation.launchError ? 'alert' : 'status' }, backendPhase) : null,
            operation?.running ? h('progress', { value: operation.received, max: operation.total || 1, 'aria-label': t('backendDownloading') }) : null,
            operation?.running && operation.total ? h('p', { className: 'hint' }, t('backendProgress', { received: (operation.received / 1048576).toFixed(1), total: (operation.total / 1048576).toFixed(1) })) : null,
            h('div', { className: 'fields' }, field(t('backendPath'), config.magpiePath, (magpiePath) => {
              update({ magpiePath }); setView((old) => ({ ...old, backend: { ...old.backend, installed: false, version: null, reason: null } }));
            }, { placeholder: backend?.defaultPath || t('backendDefault'), disabled: busy || operation?.running })),
            h('p', { className: 'hint' }, t('backendPathHint')),
            // 解析出的路径与输入框里（留空时是占位符）显示的相同时不再重复一行
            backend?.path && backend.path !== (config.magpiePath?.trim() || backend.defaultPath) ? h('p', { className: 'hint backend-path' }, backend.path) : null),
          h('section', { className: 'plugin-update', 'aria-label': t('updateTitle') }, renderUpdateSection({ ...updater.model,
            blocked: dirty || Boolean(modelBusy) || operation?.running,
            blockedHint: dirty ? t('updateSaveFirst') : t('updateWait'),
          }, updater.actions, t)),
        ],
      };

      const confirmDialog = routeConfirm ? h('div', {
        className: 'mp-dialog-backdrop', role: 'presentation',
        onClick: (event) => { if (event.target === event.currentTarget) setRouteConfirm(null); },
      }, h('div', { className: 'mp-dialog', role: 'alertdialog', 'aria-modal': true, 'aria-labelledby': 'dsm-mp-confirm-title' },
        h('h4', { id: 'dsm-mp-confirm-title' }, routeConfirm.title),
        h('p', null, routeConfirm.body),
        h('div', { className: 'mp-dialog-actions' },
          button(t('autoRouteConfirmCancel'), () => setRouteConfirm(null), { disabled: busy }),
          button(routeConfirm.confirmLabel, () => {
            const pending = routeConfirm;
            setRouteConfirm(null);
            return applyNow(pending.patch);
          }, { className: routeConfirm.danger ? 'danger' : 'primary', disabled: busy || !view.editable })))) : null;

      return h('section', { className: 'dsm-mp', 'aria-busy': busy, ref: attachCard },
        header, tabs,
        // key 跟随页签：换页签时整块重建，样式里的逐块浮现随之重播。
        h('div', { key: tab, className: 'panel', role: 'tabpanel', id: 'dsm-mp-panel', 'aria-labelledby': `dsm-mp-tab-${tab}` }, ...panels[tab]()),
        h('div', { className: 'foot-space', ref: footerSpaceRef }, h('footer', { className: 'foot' },
          notice ? h('p', { className: `notice${notice.error ? ' error' : ''}`, role: notice.error ? 'alert' : 'status' }, notice.text) : null,
          !view.editable ? h('p', { className: 'error' }, t('readOnly')) : null,
          h('div', { className: 'bar spread' },
            h('span', { className: `state${dirty ? ' dirty' : ''}` }, t(dirty ? 'unsaved' : 'savedState')),
            h('div', { className: 'bar' }, button(t(dirty ? 'discard' : 'reload'), reload, { 'aria-busy': modelBusy === 'reload' }), button(t(busy ? 'saving' : 'save'), save, { className: 'primary', disabled: busy || !view.editable, 'aria-busy': modelBusy === 'save' }))))),
        confirmDialog,
      );
    }

    function MagpiePage(props) {
      const { t } = props;
      const [viewMode, setViewMode] = useState(getPageView);
      const [webState, setWebState] = useState({ phase: 'idle', error: null, proxyPath: WEB_UI_ENTRY });
      const [frameKey, setFrameKey] = useState(0);
      const [externalBusy, setExternalBusy] = useState(false);
      const mountedFrameRef = useRef(false);
      const ensureSeqRef = useRef(0);

      const ensureWeb = useCallback(async (forceReload = false, explicitPath) => {
        if (!forceReload && mountedFrameRef.current) {
          setWebState((old) => old.phase === 'ready' ? old : { phase: 'ready', error: null, proxyPath: old.proxyPath || WEB_UI_ENTRY });
          return;
        }
        const seq = ++ensureSeqRef.current;
        const magpiePath = explicitPath ?? savedConfig.value?.magpiePath;
        setWebState((old) => ({ phase: 'loading', error: null, proxyPath: old.proxyPath || WEB_UI_ENTRY }));
        try {
          const result = await request({ action: 'web-ensure', ...(magpiePath ? { magpiePath } : {}) });
          if (ensureSeqRef.current !== seq) return;
          mountedFrameRef.current = true;
          setWebState({ phase: 'ready', error: null, proxyPath: result.proxyPath || WEB_UI_ENTRY });
          setFrameKey((count) => count + 1);
        } catch (error) {
          if (ensureSeqRef.current !== seq) return;
          setWebState((old) => ({ phase: 'error', error: error.message || String(error), proxyPath: old.proxyPath || WEB_UI_ENTRY }));
        }
      }, []);

      useEffect(() => {
        const onChange = (next) => setViewMode(next);
        pageViewStore.listeners.add(onChange);
        return () => { pageViewStore.listeners.delete(onChange); };
      }, []);

      useEffect(() => {
        const onReload = () => {
          if (!mountedFrameRef.current) return;
          mountedFrameRef.current = false;
          if (getPageView() === 'web') ensureWeb(true);
        };
        webReloadListeners.add(onReload);
        return () => { webReloadListeners.delete(onReload); };
      }, [ensureWeb]);

      useEffect(() => {
        if (viewMode === 'web') ensureWeb(false);
      }, [viewMode, ensureWeb]);

      const openPage = () => { setPageView('web'); return true; };
      const backToSettings = () => {
        if (!mountedFrameRef.current) {
          ensureSeqRef.current++;
          setWebState((old) => old.phase === 'loading' ? { ...old, phase: 'idle', error: null } : old);
        }
        setPageView('settings');
      };
      const refreshWeb = () => ensureWeb(true);
      const openExternal = async () => {
        setExternalBusy(true);
        try {
          const magpiePath = savedConfig.value?.magpiePath;
          await request({ action: 'backend-open', ...(magpiePath ? { magpiePath } : {}) });
        } catch (error) {
          setWebState((old) => ({ ...old, phase: 'error', error: error.message || String(error) }));
        } finally {
          setExternalBusy(false);
        }
      };

      return h('div', { className: 'dsm-mp-page' },
        h('div', { className: 'dsm-mp-page-settings', hidden: viewMode === 'web' },
          h(ModelsCard, { ...props, onOpenPage: openPage })),
        h('div', { className: 'dsm-mp-web', hidden: viewMode !== 'web' },
          h('div', { className: 'dsm-mp-web-bar' },
            h('div', { className: 'bar' },
              h('button', { type: 'button', className: 'dsm-mp-back', onClick: backToSettings }, '← ', t('backToSettings')),
              h('span', { className: 'dsm-mp-web-title' }, h(MagpieGlyph, { size: 15 }), t('webTitle'))),
            h('div', { className: 'bar' },
              h('button', { type: 'button', disabled: webState.phase === 'loading', onClick: refreshWeb, 'aria-busy': webState.phase === 'loading' }, t('webRefresh')),
              h('button', { type: 'button', disabled: externalBusy, onClick: openExternal, 'aria-busy': externalBusy }, t('openInBrowser')))),
          h('div', { className: 'dsm-mp-web-body' },
            webState.phase === 'loading' ? h('div', { className: 'dsm-mp-web-state', role: 'status' }, h('p', { className: 'loading' }, t('webLoading'))) : null,
            webState.phase === 'error' ? h('div', { className: 'dsm-mp-web-state', role: 'alert' },
              h('p', { className: 'error' }, webState.error),
              h('div', { className: 'bar' },
                h('button', { type: 'button', onClick: refreshWeb }, t('webRetry')),
                h('button', { type: 'button', onClick: backToSettings }, t('backToSettings')),
                h('button', { type: 'button', disabled: externalBusy, onClick: openExternal }, t('openInBrowser')))) : null,
            mountedFrameRef.current && webState.phase === 'ready'
              ? h('iframe', { key: frameKey, className: 'dsm-mp-frame', src: webState.proxyPath || WEB_UI_ENTRY, title: t('webTitle'), allow: 'clipboard-read; clipboard-write' })
              : null)));
    }
    // 宿主侧栏图标为单色，按 currentColor 跟随选中和主题；鸟身挖空腹部与眼睛，取自插件图标轮廓。
    function MagpieGlyph({ size = 16 } = {}) {
      return h('svg', { width: size, height: size, viewBox: '8 8 52 52', fill: 'currentColor', 'aria-hidden': true },
        h('path', { fillRule: 'evenodd', d: 'm12 50 12-21c0-9 5-16 13-16 7 0 12 5 12 12l8 5-10 3c-3 9-9 14-18 10L12 54zM28 28c0 7 3 13 9 15 5-2 8-6 10-11-7 3-12 1-19-4zM43 23a2 2 0 1 1-4 0a2 2 0 1 1 4 0z' }));
    }

    /** 侧栏入口行按设置与已保存清单显示；整页随宿主支持侧栏页面时常驻，入口隐藏时只是无法从侧栏进入。 */
    function registerSidebar(ctx, t, pluginUpdater) {
      let supported = false, disposed = false, layout, offRow, offPanel, attempts = 0;
      const off = (dispose) => { if (typeof dispose === 'function') dispose(); };
      const decide = () => {
        if (!supported || disposed) return;
        const show = sidebarVisible(savedConfig.value, layout?.panelInfo.getSnapshot().activePanelId === PANEL_ID);
        if (show && !offRow) {
          offRow = ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: PANEL_ORDER, label: () => t('sidebarLabel'), locale: namespace }, MagpieGlyph) ?? true;
        } else if (!show && offRow) {
          off(offRow); offRow = undefined;
        }
      };
      const loadConfig = () => request().then((value) => {
        // 卡片已发布过更新的结果时不用这次读取覆盖。
        if (savedConfig.value === undefined) publishConfig(value.config);
      }, () => { if (!disposed && ++attempts < CONFIG_RETRIES) setTimeout(loadConfig, CONFIG_RETRY_MS); });
      // 旧版宿主没有侧栏页面，不会声明该槽位；此时只保留插件设置里的卡片。
      ctx.slots.inject('sidebar.panellist', () => {
        off(offRow); off(offPanel); offRow = undefined;
        supported = true;
        offPanel = ctx.slots.register({ name: 'main', key: PANEL_ID, locale: namespace, inject: () => ({ t, pluginUpdater }) }, MagpiePage);
        decide();
        if (savedConfig.value === undefined && attempts === 0) loadConfig();
      });
      ctx.effect(() => { savedConfig.listeners.add(decide); return () => savedConfig.listeners.delete(decide); }, 'dsh-magpie: sidebar config');
      if (typeof ctx.inject === 'function') {
        ctx.inject(['layout'], (scoped) => {
          layout = scoped.layout;
          scoped.effect(() => {
            const unsubscribe = layout.panelInfo.subscribe(decide);
            decide();
            return () => { off(unsubscribe); layout = undefined; };
          }, 'dsh-magpie: sidebar active panel');
        });
      }
      ctx.effect(() => () => {
        disposed = true;
        // 先离开本页面再撤下整页，避免主区域停在已不存在的面板上。
        if (layout?.panelInfo.getSnapshot().activePanelId === PANEL_ID) layout.selectPanel(null);
        off(offRow); off(offPanel); offRow = offPanel = undefined;
      }, 'dsh-magpie: sidebar');
      return () => {
        if (!supported || disposed || typeof layout?.selectPanel !== 'function') return false;
        setPageView('web');
        layout.selectPanel(PANEL_ID);
        return true;
      };
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(namespace, { zh, en }), 'dsh-magpie: locale');
      const t = ctx.locale.bind(namespace);
      let tag = document.querySelector('style[data-plugin-css="dsh-magpie"]');
      if (!tag) { tag = document.createElement('style'); tag.dataset.pluginCss = 'dsh-magpie'; document.head.appendChild(tag); }
      tag.textContent = CSS;
      // 更新器随插件生命周期存在：设置页的两处卡片与侧栏页面共用；插件卸载时停掉市场任务的轮询
      const pluginUpdater = createPluginUpdater(ctx.remote);
      ctx.effect(() => () => pluginUpdater.dispose(), 'dsh-magpie: plugin updater');
      connectPluginManager(ctx, pluginUpdater);
      // 插件管理器每完成一次操作就广播 changed（含官方插件页的「更新」），据此静默重读安装状态。
      // 只是锦上添花：宿主没有这个事件时不该连累卡片注册失败。
      ctx.effect(() => {
        try {
          return ctx.remote.$on('plugin-manager/changed', () => pluginUpdater.refresh());
        } catch (error) {
          console.warn('[dsh-magpie] 订阅插件变更失败：', error);
          return () => {};
        }
      }, 'dsh-magpie: plugin changes');
      let openInSidebar = () => false;
      for (const [slot, key] of [['plugins.bundle.config', '@zhiqiangme/dsh-magpie'], ['plugins.row.config', '@zhiqiangme/dsh-magpie#dsh-magpie']]) {
        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, key, priority: 30, locale: namespace, inject: () => ({ t, pluginUpdater, onOpenPage: () => openInSidebar() }) }, ModelsCard));
      }
      openInSidebar = registerSidebar(ctx, t, pluginUpdater);
    }
    // remote 只为官方插件管理器与它的事件；pluginManager 由 connectPluginManager 动态接上，旧宿主没有它也能加载。
    return { name: 'dsh-magpie-client', inject: ['slots', 'locale', 'remote'], apply, ModelsCard, MagpiePage, MagpieGlyph, sidebarVisible, getPageView, setPageView, moveModel, displayModelName, sortModelIndexes, modelFamilyName, categoryOptions, groupAutoRouteModels, planAutoRoutePreview, renderUpdateSection, createPluginUpdater, connectPluginManager, zh, en };
  },
});
