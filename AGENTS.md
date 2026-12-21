# Zongsoft Skills 协作规则

- 修改前检查 Git 状态并阅读来源仓库的就近规则。保留工作树已有修改，任务默认只做本地变更。相邻仓库的协作指令和维护者技能留在原处。
- 使用者技能统一在本仓库的 `skills/<技能>/` 维护。自动扫描 `skills/` 下的技能目录。`SKILL.md` 文件头的 `name` 必须匹配目录名，`metadata.plugin` 必须指向 sources.json 中已登记的插件。新增技能按模板编写文件头和内容，给必需资源加相对链接，在 tests/evaluations/<技能>/eval.yaml 提供独立任务和反向触发用例。构建时按归属生成 `plugins/<插件>/skills/<技能>/`，同一插件的多个技能按名称排序并合并 `description`。sources.json 只登记插件、署名和外部或共享资源。每个技能必须有 SKILL.md，assets、references 和 scripts 下的资源按 `eng/resources.mjs` 白名单递归收录。新增同类文件直接放入对应目录，用 `npm run sync` 核对分发差异。共享脚本在 `shared/` 维护，用各插件的 `shared` 映射声明构建目标。只在根目录维护 LICENSE 和 versions.json，构建时保留 sources.json 中登记的历史版权署名。初次检出或依赖变更后执行 npm ci --ignore-scripts。执行 npm run sync、npm run check、npm run eval 和 npm test。`sync` 只读对比上一次预览构建。构建时依据 sources.json 和 versions.json 在分发目录生成 `.agents/plugins/marketplace.json`、`sources.lock.json` 和各插件的 `.codex-plugin/plugin.json`。安装脚本直接读取所选市场索引中的名称和插件列表。不手改生成物或安装缓存。
- 变更 API、配置、命令、包版本或示例时，主动搜索相关调用方、技能、正反例与 ../documentation 的 zh/、en/。读两边规则，核对导航、术语和摘录，按影响更新并执行对应检查。无影响则说明依据。
- 以应用解析的包版本和实际工具帮助为准。验证应能脱离源码仓库复现，区分发现、装载、配置、首次调用、部署计划与实际写入。集成测试仅指向新建的临时目录。
- 仅收录已审查可分发的文本与明确许可。不得包含凭据、个人路径、私有标识、原始材料或机器配置。检查文件名、正文、元数据及最终生成物。公开流程只访问声明的公开来源。
- 开发预览使用本仓库工作树。日常修改、测试和本地构建沿用当前插件版本，准备发布或用户明确要求时再统一调整版本号。源码仅登记公开 Framework 的 XSD 路径、固定提交和哈希。构建时从 GitHub 下载并核对，只写入分发目录。候选验收和分发使用同一个 artifacts/release 目录。仅在用户明确要求时启动真实模型评测，复用当前 Codex 登录，在临时项目放置技能。安装与升级测试继续隔离 CODEX_HOME。正式版本锁定 skills 公开提交，复验内容哈希、包与工具版本、隔离安装及任务效果。不得自动推送、打标签、发布或操作线上环境。
- UTF-8，无 BOM，CRLF，代码 Tab 缩进，YAML 采用空格与 LF。
