# 版本与发布

市场 `zongsoft-agent-skills` 中的五个插件共用 [versions.json](versions.json) 的版本。预览使用 `X.Y.Z-preview.N`，稳定版使用 `X.Y.Z`。日常修改、测试和本地构建沿用当前版本。准备发布时统一确定版本号，已发布版本的内容保持不变。示例包与工具单独固定版本，应用开发遵循业务项目实际解析的依赖。

## 本地预览

1. 在 `skills/<技能>/` 中维护技能和示例，在 `shared/` 修改共享脚本。核对包源、工具帮助、许可和示例运行结果。按[白名单](eng/resources.mjs)复核自动收录的文件和 `npm run sync` 列出的变化。在 `SKILL.md` 文件头维护 `name`、`description` 和 `metadata.plugin`。只在插件、署名或资源配置变化时更新 [sources.json](sources.json)。构建时扫描 `skills/`，按归属将技能放入分发包的 `plugins/<插件>/skills/<技能>/`，将版本文件复制到插件根目录，使用根目录的 [LICENSE](LICENSE) 和各插件登记的版权行生成技能许可证。逐项复核原署名。
2. 首次检出先执行 `npm ci --ignore-scripts`。日常运行 `npm run eval`、`npm run sync`、`npm run check` 和 `npm test`。本地试用时运行 `npm run build`，将 `artifacts/build/` 作为市场根目录。`sync` 只读对比上次预览。构建时在分发目录生成 `.agents/plugins/marketplace.json`、`sources.lock.json` 和各插件的 `.codex-plugin/plugin.json`，按 `shared` 映射复制共享资源。核对插件清单和市场索引的描述均按技能名顺序合并。安装脚本以所选市场的实际索引为准。验收时复核来源锁中所有资源和插件清单的 SHA-256，以统一为 LF 的 UTF-8 文本计算。保留完整目录和其中的隐藏文件。
3. 升级框架 XSD 时执行 `npm run schemas`，审阅来自公开 main 的提交与哈希变化。源码树只保留引用。`npm run lock` 按已固定的 Framework 提交在线核对两个 XSD 并同步来源记录。预览及候选构建从 GitHub 下载固定提交中的两份 XSD。核验全部通过后，分别放入相应技能的 `references/schema.xsd`，失败时终止构建。

## 候选与发布

1. 在评审中核对技能、示例、生成物、版本、来源锁与双语文档。检查文件名、元数据和内容中的凭据、机器路径或未公开标识。获准后将审阅结果纳入 Zongsoft/skills 的公开 main。
2. 在干净的 skills 检出目录运行 `npm run candidate`。`npm run release` 检查本仓库 HEAD 是否可从公开 main 到达，并在候选目录的来源锁中记录 sourceCommit。若本地没有上游最新提交，先获取公开 main 的历史。源码树只保留来源声明和版本，不保存生成的索引或来源锁。
3. 候选流程只构建一次。回归测试、业务验收和隔离安装升级都读取 `artifacts/release/`，每阶段核对 HEAD、来源锁、资源清单及哈希。验收完成后再次核对，完整目录即候选市场。用 `npm run hosts` 复验公开宿主。按[评测说明](tests/evaluations.md)复核实际模型选择和对照结果，单独记录未执行的模型及场景。检查 GitBook 预览，记录未覆盖的平台和外部依赖。
4. [持续检查](.github/workflows/ci.yml)验证单仓库构建、业务任务和升级。[来源检查](.github/workflows/sources.yml)每周在临时副本对比公开 XSD，检测差异时输出文件统计并提示审阅。手动选择 candidate 可验证候选市场。工作流结束后不保留分发副本。工作流使用只读仓库权限，不自动推送或发布。
5. 只有收到明确发布授权后，由维护者将核验过的 `artifacts/release/` 内容作为独立 Git 市场根目录，发布到受保护的 `preview` 或 `stable` 分支，在该分发提交创建不可变的 `vX.Y.Z[-preview.N]` 标签。分发分支包含 `.agents/plugins/marketplace.json`、插件和已下载的 XSD。不要把源码分支直接用作分发分支。公共插件目录上架独立处理。
6. 首次安装按[团队说明](README.zh-Hans.md)选择通道。跟踪分支的用户执行 `codex plugin marketplace upgrade zongsoft-agent-skills`，核对 `codex plugin list --marketplace zongsoft-agent-skills` 并重新开对话。固定标签或回退时，在新配置中用 `--ref` 指定已审阅的标签并重跑业务检查。
