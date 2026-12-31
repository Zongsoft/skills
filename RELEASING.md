# 版本与发布

市场 `zongsoft-agent-skills` 只分发 `zongsoft` 插件，版本由 [versions.json](versions.json) 指定。预览使用 `X.Y.Z-preview.N`，稳定版使用 `X.Y.Z`。日常开发沿用当前版本，准备发布时再确定新版本号。已发布版本的内容保持不变。示例包与工具单独固定版本，业务开发遵循项目实际解析的依赖。

## 本地预览

1. 在 `skills/<技能>/` 中维护 `SKILL.md` 和示例，`name` 与目录使用同一短名。修改共享校验器时只编辑 `shared/Validate.cs`。按[白名单](eng/resources.js)核对自动收录的文件。插件简介、历史署名和公开资源配置见 [sources.json](sources.json)。
2. 首次检出运行 `npm ci --ignore-scripts`，日常运行 `npm test`，用 `npm run sync` 查看分发差异。执行 `npm run build` 后，确认 `artifacts/build/` 的市场索引只有 `zongsoft`，插件根目录只有一份版本文件和清单。逐一核对 `plugins/zongsoft/skills/zongsoft-<技能>/` 的名称、引用、资源、历史署名和 [MIT 许可](LICENSE)。按 LF 换行的 UTF-8 文本复核来源锁的 SHA-256。保留完整目录和隐藏文件。
3. 用 `npm run sources -- tools` 按需更新单个来源，来源标识可选 `framework`、`hosting`、`tools` 或 `guidelines`。复核公开提交、工具和包的版本范围、选定章节及授权署名。GitHub 文档与 NuGet 包独立锁定。调整包基线后使用 `npm run schemas` 刷新校验值，确认包名、版本和包内路径与业务示例一致。用 `npm run lock` 核验包、XSD、文档原文和摘录。预览及候选构建仅向分发目录写入 XSD 和选定章节，校验失败时终止构建。

## 候选与发布

1. 在评审中核对技能、示例、生成物、版本、来源锁与本仓库双语说明。检查文件名、元数据和内容中的凭据、机器路径或未公开标识。获准后将审阅结果纳入 Zongsoft/skills 的公开 main。
2. 在干净的 skills 检出目录运行 `npm run candidate`。`npm run release` 检查本仓库 HEAD 是否可从公开 main 到达，并在候选目录的来源锁中记录 sourceCommit。若本地没有上游最新提交，先获取公开 main 的历史。源码树只保留来源声明和版本，不保存生成的索引或来源锁。
3. 候选流程只构建一次。回归测试、业务验收和隔离安装升级都读取 `artifacts/release/`，每阶段核对 HEAD、来源锁、资源清单及哈希。验收完成后再次核对，完整目录即候选市场。用 `npm run hosts` 复验公开宿主。按[评测说明](tests/evaluations/README.md)复核实际模型选择和对照结果，单独记录未执行的模型及场景。记录未覆盖的平台和外部依赖。
4. [持续检查](.github/workflows/ci.yml)默认只运行本仓库的 `npm test`。手动启动时可选择离线评测或集成验收。[来源检查](.github/workflows/sources.yml)每周在临时副本对比四个上游仓库的公开资源，检测差异时输出文件统计并提示审阅。手动选择 candidate 可验证候选市场。工作流结束后不保留分发副本。工作流使用只读仓库权限，不自动推送或发布。
5. 只有收到明确发布授权后，由维护者将核验过的 `artifacts/release/` 内容作为独立 Git 市场根目录，发布到受保护的 `preview` 或 `stable` 分支，在该分发提交创建不可变的 `vX.Y.Z[-preview.N]` 标签。分发分支包含 `.agents/plugins/marketplace.json`、插件和已下载的 XSD。不要把源码分支直接用作分发分支。公共插件目录上架独立处理。
6. 首次安装按[团队说明](README.zh-Hans.md)选择通道。跟踪分支的用户执行 `codex plugin marketplace upgrade zongsoft-agent-skills`，核对 `codex plugin list --marketplace zongsoft-agent-skills` 并重新开对话。固定标签或回退时，在新配置中用 `--ref` 指定已审阅的标签并重跑业务检查。
