# Zongsoft Skills 协作规则

- 修改前检查本仓库的 Git 状态，保留已有改动。仅在用户明确要求跨仓库同步时才查看或更新相邻仓库，并遵守各自规则。相邻仓库缺失、存在未提交改动或检查失败，不阻塞本仓库开发、检查或提交。
- 使用者技能在 `skills/<技能>/` 维护。按模板编写 SKILL.md，`name` 与目录使用相同短名，最多 55 个字符。用 `$短名` 引用其他技能。构建时为技能目录、文件头的 `name` 和技能引用添加 `zongsoft-` 前缀。所有技能随 `zongsoft` 插件一起分发。为必需资源写相对链接。assets、references 和 scripts 下的文件按 `eng/resources.js` 白名单自动收录。
- 仅在根目录维护 LICENSE 和 versions.json。sources.json 维护市场名和插件简介，在 `skills` 下按短名登记各技能的署名和公开资源。配置 `schema` 的技能自动附带 `shared/Validate.cs`。构建时生成单插件市场索引、来源锁和插件清单。保留历史署名，不手改生成物或安装缓存。
- 初次检出或依赖变更后执行 `npm ci --ignore-scripts`。日常只运行 `npm test`，已包含源码检查。需要查看与上次预览的差异时运行 `npm run sync`，需要生成市场时运行 `npm run build`。
- 评测和集成验收按需单独执行，命令见[贡献说明](CONTRIBUTING.zh-Hans.md)。编写评测时在 `tests/evaluations/<技能>.yaml` 提供独立任务和反向触发用例。日常检查和提交不依赖题库、评测结果或集成环境。
- 以应用解析的包版本和实际工具帮助为准。验证应能脱离源码仓库复现，区分发现、装载、配置、首次调用、部署计划与实际写入。集成测试仅指向新建的临时目录。
- 仅收录已审查可分发的文本与明确许可。不得包含凭据、个人路径、私有标识、原始材料或机器配置。检查文件名、正文、元数据及最终生成物。公开流程只访问声明的公开来源。
- 开发预览使用本仓库工作树。日常修改、测试和本地构建沿用当前插件版本，准备发布或用户明确要求时再统一调整版本号。在 sources.json 分别用小写标识 `framework`、`hosting`、`tools` 和 `guidelines` 登记 Markdown 的公开提交、路径、选定的二至四级标题和哈希。用 `npm run sources` 刷新 GitHub 文档。XSD 只取自 `versions.json` 固定的 NuGet 包，在 `sources.json` 登记包名、包和 XSD 的 SHA-256。调整包版本后运行 `npm run schemas` 并审阅哈希。构建时分别校验原文与摘录、包与 XSD，只分发 XSD 和选定章节，不维护上游副本。候选验收和分发使用同一个 artifacts/release 目录。仅在用户明确要求时启动真实模型评测，复用当前 Codex 登录，在临时项目放置技能。安装与升级测试继续隔离 CODEX_HOME。正式版本锁定 skills 公开提交，复验内容哈希、包与工具版本、隔离安装及任务效果。不得自动推送、打标签、发布或操作线上环境。
- UTF-8，无 BOM，CRLF，代码 Tab 缩进，YAML 采用空格与 LF。
