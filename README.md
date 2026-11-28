# DSH 模板中心

[English](./README.en.md)

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件：侧栏「模板库」，包名与文件夹名为 `dsh-prompt-hub`。面向 DSH `0.2.3-alpha.2`。MIT 许可。

## 使用

- 模板库支持分类、收藏、标题/描述搜索、按更新时间排序，以及编辑、复制和删除。
- 新建模板包含标题（50 字）、描述（120 字）、分类和正文。正文用 `{{变量名}}` 定义变量；同名变量只显示一个字段，按首次出现顺序排列。
- 编辑器可将正文选区设为变量，并配置必填/选填、单行/多行和默认值。修改正文时按名称保留变量设置。可以在保存前试用。
- 使用模板时填写变量；右侧「提示词」同步展示（已填高亮、空项虚线标注），可点击直接改文案。缺少必填项时禁用带入和复制；仅当提示词相对模板草稿确有改动时才覆盖自动拼装结果。
- 「带入会话」只初始化输入框草稿，由用户确认后自行发送。已有草稿时需要选择追加或替换；替换前再次确认。追加由宿主输入框 API 处理，保留附件和引用。关闭使用弹窗不再二次确认放弃填写。
- 没有当前会话时选择现有会话；没有可用会话或输入框暂不可写时，可复制结果。插件不会自动创建会话或发送消息。
- 分类修改暂存至点击保存。删除分类会把模板迁入永久的「未分类」，不会删除模板。自定义分类名称限制为 20 字。

第一次打开包含网页、图片、视频、数据、办公、内容、自动化七个主题分类，以及未分类；主题分类各有多条可编辑/删除示例（当前合计 44 条，含 1 条未分类通用助手）。示例含中文文本，属于可编辑内容，不随界面语言自动翻译。已有持久化库不会自动补种新示例。

### 模板库列表

![模板库列表](./效果图/01-template-library.png)

### 使用模板

![使用模板](./效果图/02-use-template.png)

### 新建 / 编辑模板

![新建或编辑模板](./效果图/03-edit-template.png)

## 数据与隐私

模板、分类和收藏通过宿主 `storageDomain` 的 global 域保存，内部存储域名为 `dsh_prompt_hub`（符合真实 JSON 后端的命名约束，包名和文件夹名仍为 `dsh-prompt-hub`），同一 DSH profile 的不同工作区共享。不同 profile 独立。

使用时填写的变量值只保留在当前弹窗内，不写入模板库。界面读写使用独立 `promptHub/execute` RPC，不依赖会话，也不会把模板库结果写入会话命令日志。另提供可选的 `prompt_hub` 工具和 `prompt-hub` 命令用于明确的程序调用；主动调用命令/工具会遵循宿主自己的日志规则。

写操作使用版本号校验和串行队列；持久化失败不发布新状态。发生并发冲突时保留当前编辑并要求检查最新内容，避免静默覆盖。

## 开发与检查

```bash
pnpm install --ignore-scripts
pnpm run build
pnpm test
```

客户端由 `ui.js`、`ui.css`、`client-entry.js`、`remote.js` 和 `translations.json` 生成 `client.js`，无需额外打包器。宿主源码为 `index.js`，纯数据逻辑为 `model.js`。注册通过可清理的 Cordis effects 管理。

测试范围：

- 数据层：变量解析、单次替换、元数据保留、初始示例、并发冲突、保存失败回滚、分类删除迁移、模板复制/收藏/删除、取消和关闭。
- 客户端连接层：无会话读库、语言快照、草稿保留/追加、阻塞状态、明确目标、成功后切换会话、卸载取消请求。使用宿主 API fixture。
- 客户端真实连通：使用已安装的 Cordis、Client Gateway `/client`、Typert 与 Host Gateway，验证挂载后注入依赖、首次读库、保存写库、revision 传递、不带会话参数、卸载取消请求并撤下命名空间；同时断言未注入的调用方无法访问该服务。
- RPC 集成：真实 Cordis、TypertRegistry、TypertGatewayService，验证完整插件加载、全局 RPC、严格参数边界、持久状态重新载入和卸载清理；此组存储使用带 schema 验证的临时 JSON 磁盘 fixture。
- 真实存储集成：使用已安装版本的 Storage、storage-domain 与 storage-json，验证旧连字符域名被拒绝、修正后的完整插件激活、Gateway 写入已经落盘、卸载释放域、同后端重开及全新运行环境恢复数据。使用独立临时目录，不改用户数据。commands/tools 只验证注册生命周期，仍不代替当前 GUI 的运行验收。

## 安装

```bash
dsh plugin --profile web add dsh-prompt-hub
```

或从 GitHub：

```bash
dsh plugin --profile web add github:encoyang/dsh-prompt-hub
```

启用后侧栏应出现「模板库」。

开发时也可在插件目录执行：

```bash
pnpm install --ignore-scripts
pnpm run build
# 再按宿主文档把本地包链入 web / desktop profile
```

## 许可

[MIT](./LICENSE)
