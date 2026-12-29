# 参与技能开发

[English](CONTRIBUTING.md) · [使用说明](README.zh-Hans.md) · [发布流程](RELEASING.md)

## 维护位置

只需检出本仓库。先读 [AGENTS.md](AGENTS.md) 并检查 Git 状态。从[插件表](README.zh-Hans.md)进入对应的 SKILL.md，直接编辑技能源文件。源码仓库保留各自的维护者技能和协作规则。

| 目录或文件 | 用途 |
| --- | --- |
| `skills/<技能>/` | 领域技能正文、assets 示例和 references 参考资料 |
| [shared/Validate.cs](shared/Validate.cs) | 插件清单和数据映射共用的 XML 校验器 |
| [LICENSE](LICENSE) | 全部技能共用的 MIT 许可正文 |
| [sources.json](sources.json) | 插件、版权署名、共享资源、公开 XSD 的路径、提交和哈希 |
| [versions.json](versions.json) | 插件版本、示例包与工具版本 |
| [.agents/skills](.agents/skills/sync-zongsoft-skills/SKILL.md) | 本仓库维护工作流，独立于分发的五个技能 |
| [eng](eng/) · [tests](tests/) | 构建、安装、验收与回归测试 |

新增技能时使用[模板](templates/SKILL.md.in)，给出明确的适用范围、可运行示例及失败反例。将 `name` 设为技能目录名，`metadata.plugin` 设为 `sources.json` 中已登记的插件名。只在 `SKILL.md` 文件头维护 `description`。字段顺序可变。描述使用 25 至 1,024 个字符，包含具体症状和相邻技能的分工，避免 XML 标签。可使用双引号或 YAML 折叠标量 `>-`。正文少于 500 行，标题后写出具体操作与验证标准。例如，为 `skills/inspect-orders/SKILL.md` 编写以下文件头，再空一行，以一级标题开始正文。

```yaml
---
name: inspect-orders
description: "Inspect order mappings and validate their primary keys. 检查订单映射与主键。"
metadata:
  plugin: zongsoft-data
---
```

构建时按 `metadata.plugin` 分组。同一插件可以包含多个技能，插件清单和市场索引按技能名排序合并各自的描述。每个技能都会获得所属插件的许可和已配置的共享资源、XSD。共享资源仍通过 `shared` 显式映射，键是技能内目标路径，值相对仓库根目录。

## 自动收录文件

技能根目录必须有 `SKILL.md`。在技能内新增以下文件时，保存到对应目录即可，无需修改 `sources.json`。构建按[白名单](eng/resources.mjs)递归扫描，保留相对路径。

| 目录 | 允许的文件 |
| --- | --- |
| `assets/` | `.cs`、`.csproj`、`.plugin`、`.option`、`.mapping`、`.deploy`、`.migration`、`.sql`、`.ini`、`.template`、`.txt`、`.md` 和脱敏的 `.env.example`、`test-local.env.example` 等环境示例 |
| `references/` | `.md`、`.txt` |
| `scripts/` | `.cs` |

例如，将 `references/setup.md` 放入技能目录后运行 `npm run sync`，检查待分发路径。其他类型、实际环境文件、隐藏目录、`bin/` 和 `obj/` 等构建缓存会被跳过。链接文件、敏感内容和与共享资源同名的目标会使检查失败。只在这些目录放入可公开的内容，使用相对链接或公开地址，保留必要署名。正式构建逐项确认收录文件属于锁定的 Git 提交。

## 本地检查

使用 Node.js 24 以上版本、Git、.NET 11 SDK 和 PowerShell 7。首次检出或锁文件变更后安装开发依赖。YAML 解析器只用于维护和构建。

```sh
npm ci --ignore-scripts
npm run sync
npm run check
npm run eval
npm test
npm run build
```

`sync` 对比当前输入和上一次预览构建，列出待更新的文件。首次构建前会列出全部输出。`check` 校验源码、来源声明和分发资源引用。为必需文件添加相对 Markdown 链接，包含构建时生成的 XSD 和脚本。链接相对当前文档，行内代码中的 `assets/`、`scripts/`、`references/` 路径相对技能根。

在 `tests/evaluations/<技能>/eval.yaml` 维护至少五个不同能力的任务和反向触发用例。`npm run eval` 离线检查[评测计划](tests/evaluations.md)。`npm test` 另含评分回放。`npm run eval -- run MODEL` 使用当前 Codex 登录和额度，只向临时项目放置技能，保留日常插件状态。中断后用 `npm run eval -- resume FILENAME` 指定 `artifacts/` 中的结果文件名继续。

用 `npm run eval -- --focus` 预览定向范围。先用 `npm run eval -- score artifacts/evaluation-123.json --original` 离线回放历史回答，再用 `npm run eval -- run MODEL --focus` 只测新增和争议场景。恢复和评分时保持相同分组。匿名复核可用 `npm run eval:review -- evaluation-456.json JUDGE_MODEL` ，这会额外消耗 Codex 额度。`npm run eval:verify -- evaluation-456.json` 在临时 .NET 项目中验证受限代码块，不调用模型。用 `npm run eval:results -- evaluation-456.json` 汇总。上述命令默认使用单轮定向组，其他范围需沿用答题时的 `--all`、`--original` 或 `--cases` 选项和 `--repeat` 轮数。

构建工具只在 `artifacts/build/` 或 `artifacts/release/` 中生成 `.agents/plugins/marketplace.json` 和 `sources.lock.json`。市场索引里的路径相对分发目录。来源锁记录各文件的来源和哈希，包括市场索引和安装脚本。只提交源文件，生成物留在 `artifacts/`。

构建工具自动扫描 `skills/` 的直属技能目录。向已有插件添加技能无需修改 `sources.json`。每个已登记的插件至少应有一个技能。构建时将扫描到的文件放入 `plugins/<插件>/skills/<技能>/`，来源锁记录每个文件的源码路径和分发路径。日常构建沿用 `versions.json` 中的版本，准备发布时再统一调整。构建时在每个分发插件的 `.codex-plugin/plugin.json` 写入清单。更新这些字段后运行 `npm run sync` 和 `npm run build`，再从 `artifacts/build` 测试安装。

根目录的 `LICENSE` 和 `versions.json` 各维护一份。构建时将版本文件复制到每个插件根目录，按 `sources.json` 中插件的 `notice` 从 `notices` 读取原版权行，与共用的 MIT 正文一起写入技能目录的 `LICENSE`。新增技能时核对署名，复用或登记对应的版权行。

`build`、`test`、`accept` 和 `installTest` 会构建市场。构建时按锁定提交从 GitHub 下载两份 XSD，核对 SHA-256 后，按清单将 XSD 和共享脚本写入构建目录。安装后的 `zongsoft` 和 `zongsoft-data` 各自带有 `scripts/Validate.cs`。下载或校验失败会终止构建。从 `artifacts/build` 或已审核的 Git 市场安装。安装脚本从所选市场的索引读取可用插件，传入 `-Plugin` 时会先核对全部名称。

- `npm run accept` 用 nuget.org 和临时包缓存执行[业务任务](tests/evaluations.md)。检查归档需要 tar。
- `npm run installTest` 使用 Codex CLI 和临时 Git 市场验证安装与升级，禁用 NuGet 源后用 .NET 11 SDK 验证安装包内的 XSD。
- `npm run hosts` 在临时目录获取固定公开提交并编译三个宿主。
- `npm run lock` 联网核验已锁定的 XSD 并报告待构建差异。需要更新框架格式时运行 `npm run schemas`，审查 `sources.json` 中的提交和哈希差异。下次构建会生成新的来源锁。

API、配置、命令和示例变化时，检索受影响的技能与 documentation 两种语言的页面。按影响同步导航、术语和逐字摘录的公开提交及行号。保留 GitBook 固定标识，文档变更在 documentation 运行 `npm test`。
