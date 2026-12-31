# 参与技能开发

[English](CONTRIBUTING.md) · [使用说明](README.zh-Hans.md) · [发布流程](RELEASING.md)

## 维护位置

只需检出本仓库。先读 [AGENTS.md](AGENTS.md) 并检查 Git 状态。从[技能表](README.zh-Hans.md)进入对应的 `SKILL.md`。上游仓库保留各自的维护者技能和协作规则。

| 目录或文件 | 用途 |
| --- | --- |
| `skills/<技能>/` | 领域技能正文、assets 示例和 references 参考资料 |
| [shared/Validate.cs](shared/Validate.cs) | 插件清单和数据映射共用的 XML 校验器 |
| [LICENSE](LICENSE) | 全部技能共用的 MIT 许可正文 |
| [sources.json](sources.json) | 市场名、插件简介、各技能的版权署名和锁定的公开资源 |
| [versions.json](versions.json) | 插件版本、示例包与工具版本 |
| [.agents/skills](.agents/skills/sync-skills/SKILL.md) | 本仓库维护工作流，独立于分发的五个技能 |
| [eng/build.js](eng/build.js) | 处理 npm 命令、组装市场、生成来源锁、校验发布内容 |
| [eng/resources.js](eng/resources.js) | 扫描技能、按白名单收录资源、检查链接、下载并核验上游资料 |
| [tests](tests/) | 回归测试、业务验收、安装升级验证和临时环境 |
| [tests/evaluations](tests/evaluations/README.md) | 按技能编写任务，在此维护评测与评分脚本 |

源码短名最多 55 个字符，按领域在前的顺序命名，例如 `framework-plugins`、`framework-data`。在描述、正文和本地 `references/` 的 Markdown 中用 `$framework-plugins` 引用技能。构建时为技能目录、文件头的 `name` 和已知技能引用统一添加 `zongsoft-` 前缀，`$framework-plugins` 会变成 `$zongsoft-framework-plugins`。插件标识保持不变。

新增技能时使用[模板](skills/SKILL.md.in)，将 `name` 设为技能目录名，给出明确的适用范围、可运行示例和失败反例。`description` 使用 25 至 1,024 个字符，展开技能引用后也要符合长度要求。描述应包含具体症状和相邻技能的分工，避免 XML 标签。可使用双引号或 YAML 折叠标量 `>-`。正文少于 500 行，标题后写出具体操作与验证标准。例如，`skills/orders-inspect/SKILL.md` 可以使用以下文件头。

```yaml
---
name: orders-inspect
description: "Inspect order mappings and validate their primary keys. 检查订单映射与主键。"
---
```

构建时扫描 `skills/`，所有技能统一放入 `plugins/zongsoft/skills/zongsoft-<技能>/`。只使用本地资源的新技能无需登记。市场索引和插件清单共用 `sources.json` 顶层的 `description`，各技能在自己的 `SKILL.md` 中维护触发描述。

## 自动收录文件

技能根目录必须有 `SKILL.md`。在技能内新增以下文件时，保存到对应目录即可，无需修改 `sources.json`。构建按[白名单](eng/resources.js)递归扫描，保留相对路径。

| 目录 | 允许的文件 |
| --- | --- |
| `assets/` | `.cs`、`.csproj`、`.plugin`、`.option`、`.mapping`、`.deploy`、`.migration`、`.sql`、`.ini`、`.template`、`.txt`、`.md` 和脱敏的 `.env.example`、`test-local.env.example` 等环境示例 |
| `references/` | `.md`、`.txt` |
| `scripts/` | `.cs` |

例如，将 `references/setup.md` 放入技能目录后运行 `npm run sync`，检查待分发路径。其他类型、实际环境文件、隐藏目录、`bin/` 和 `obj/` 等构建缓存会被跳过。链接文件、敏感内容和与共享资源同名的目标会使检查失败。只在这些目录放入可公开的内容，使用相对链接或公开地址，保留必要署名。正式构建逐项确认收录文件属于锁定的 Git 提交。

## 日常检查

项目要求 Node.js 22.16 或更高版本，CI 使用 Node.js 24。首次检出或依赖变更后运行 `npm ci --ignore-scripts`。日常只需运行 `npm test`。它在本仓库离线检查技能、插件清单、资源、链接和路径，无需相邻仓库、评测题库、.NET SDK 或 Codex。推送和拉取请求使用同一组检查。

只需校验源码时用 `npm run check`。查看与上次预览的差异时用 `npm run sync`，首次构建前会列出全部输出。相对链接以当前文档为基准，行内代码中的 `assets/`、`scripts/`、`references/` 路径以技能根目录为基准。

## 按需构建与验证

需要预览市场时运行 `npm run build`。`npm run test:integration` 用 Git、.NET 11 SDK 和临时目录检查构建、来源锁、技能分发及 XML 正反例。手动运行 [CI](.github/workflows/ci.yml) 时可以分别勾选离线评测和集成验收。

构建工具只在 `artifacts/build/` 或 `artifacts/release/` 中生成 `.agents/plugins/marketplace.json` 和 `sources.lock.json`。市场索引里的路径相对分发目录。来源锁记录市场索引、插件文件和许可证的来源及哈希。只提交源文件，生成物留在 `artifacts/`。

只在根目录维护 `versions.json` 和 `LICENSE`。构建时将版本文件复制一份到 `plugins/zongsoft/`，并在其中生成 `.codex-plugin/plugin.json`。日常开发沿用当前版本。涉及外部资源或历史署名的技能，在 `sources.json` 的 `skills` 下按短名登记。`notice` 选择技能 MIT 许可证中的版权行。配置 `schema.package` 后，构建按 `versions.json` 中的包版本从 nuget.org 下载 `.nupkg`，核验原始包的 `packageSha256`。只在内存中读取 `schemas/<包名>.xsd`，去掉 UTF-8 BOM、统一为 LF 后核验 `sha256`。技能附带 `references/schema.xsd` 和 `shared/Validate.cs` 提供的校验器。来源锁记录包地址、版本、包内路径和两个哈希。

调整包基线时同步示例的包引用，执行 `npm run schemas`，核对来源和哈希变化，再运行 `npm run accept` 对比示例实际还原的 XSD。该刷新命令只更新两个包的校验值。日常构建遇到校验失败会停止，先调查原因再决定是否接受新哈希。

- `npm run accept` 用 nuget.org 和临时包缓存执行[业务任务](tests/evaluations/README.md)。检查归档需要 tar。
- `npm run installTest` 在隔离的 `CODEX_HOME` 中用 Codex CLI 从本地目录和临时 Git 市场安装插件，验证 Git 市场升级，并用 .NET 11 SDK 离线检查安装包内的两套 XSD。
- `npm run hosts` 在临时目录构建三个公开宿主，使用 `sources.json` 为宿主文档固定的同一个 `hosting` 提交。
- `npm run lock` 联网核验已锁定的 XSD、上游文档和摘录，报告待构建差异。
- `npm run accept:delivery` 单独验证打包与容器交付计划。
- `npm run eval` 离线检查[评测计划](tests/evaluations/README.md)，`npm run test:eval` 回归测试评分和回放。编写评测时在 `tests/evaluations/<技能>.yaml` 覆盖至少五种能力及反向触发用例。真实答题与盲审使用当前 Codex 登录和额度，须另行明确启动。

## 上游参考资料

[sources.json](sources.json) 的 `commits` 使用小写标识 `framework`、`hosting`、`tools`、`guidelines` 分别锁定公开提交。每个技能用 `references` 下的键确定生成文件名，`path` 指定上游文件，`sections` 按顺序列出二至四级标题。只收录标题下的直属内容，子章节要单独列出。下载原文和提取后的内容按 LF 换行的 UTF-8 文本分别核验 `sourceSha256` 和 `sha256`。来源锁记录下载地址、章节和哈希。选定的章节缺失、重名、校验失败或与本地资源重名时，构建停止。

| 技能 | 公开来源 | 构建后位于技能的 `references/` |
| --- | --- | --- |
| framework-plugins、framework-data | Framework 两个模块的 SKILL.md | `plugins.md`、`data.md` |
| hosting | hosting 中文 README | `hosting.md` |
| tools | tools 各工具的中文 README | `deployer.md`、`packager.md`、`containerizer.md`、`migrator.md` |
| guidelines | guidelines 中文规则表 | `diagnostics.md` |

在本仓库维护工作流程、业务示例和相对链接。技术规则由上游维护，不要在技能目录另存摘录。使用 `npm run sources -- tools` 只从公开 main 刷新 tools，可替换为 `hosting`、`guidelines` 或 `framework`。省略仓库名会刷新四个仓库的文档。该操作保留 NuGet 包和 XSD 的锁定值。构建后核对版本适用范围、变更的章节、引用和署名。刷新来源不修改插件版本，也不要求克隆相邻项目。

仅在明确要求跨仓库同步时，才在 documentation 更新双语页面、导航、术语和摘录。单独报告同步结果，其他仓库的状态和检查不影响本仓库提交。
