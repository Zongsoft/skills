# Zongsoft Agent Skills

[English](README.md) · [参与贡献](CONTRIBUTING.zh-Hans.md) · [MIT](LICENSE)

在业务仓库中使用 Codex 创建和排查 Zongsoft 应用。市场为每个领域提供技能、示例和检查工具。团队使用自己的 .NET SDK、项目依赖及已发布的工具，无需下载框架和工具源码。

## 试用本地预览

使用支持 `codex plugin add` 的 Codex CLI。在团队提供的完整市场目录中使用 PowerShell 7 执行以下命令，并保留该目录。从源码构建时在仓库根目录依次执行 `npm ci --ignore-scripts` 和 `npm run build`，再运行 `./eng/install.ps1 -Source ./artifacts/build`。

```powershell
./install.ps1 -Source .
```

脚本默认安装所选市场索引中的全部插件。只需部分插件时，改用 `./install.ps1 -Source . -Plugin zongsoft,zongsoft-hosting`。使用 Git 来源时，脚本读取 Codex 检出的指定分支或标签中的索引。

也可以在市场目录直接使用 CLI 安装所需领域。

```sh
codex plugin marketplace add .
codex plugin add zongsoft@zongsoft-agent-skills
codex plugin add zongsoft-hosting@zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

在业务仓库中新开对话。试试下面的任务。

> 请用已安装的宿主技能在临时目录渲染两个站点，验证修改一个站点不会影响另一个站点。演示如何定位缺失变量，不启动服务。

| 插件 | 技能 | 适用任务 |
| --- | --- | --- |
| zongsoft | [build-zongsoft-app](skills/build-zongsoft-app/SKILL.md) | 创建应用，加载业务程序集、.plugin 和 .option |
| zongsoft-data | [model-zongsoft-data](skills/model-zongsoft-data/SKILL.md) | 校验 .mapping、主键、数据服务与 Schema |
| zongsoft-hosting | [configure-zongsoft-host](skills/configure-zongsoft-host/SKILL.md) | 选择宿主、隔离站点、跟踪环境导入和遥测 |
| zongsoft-tools | [deploy-zongsoft](skills/deploy-zongsoft/SKILL.md) | 预演 .deploy，区分打包、升迁和容器工具 |
| zongsoft-guidelines | [check-zongsoft-style](skills/check-zongsoft-style/SKILL.md) | 重现 ZS 诊断并检查 IDE0049 |

每个技能仅分发一次。`zongsoft` 专注应用与插件创建，能与专项插件一起安装。Codex 技能提供任务指导，Zongsoft 业务插件在宿主中运行。原生 Codex 自定义 Agent 由 `.codex/agents/*.toml` 单独管理。

[来源清单](sources.json) 固定公开 Framework 提交、路径和两份 XSD 的哈希。构建时从 GitHub 下载并验证，再放入插件。安装后可以离线检查 XML。清单和映射各自使用所在技能的 XSD，混用会报 `schema-mismatch`。目录结构与更新命令见[贡献说明](CONTRIBUTING.zh-Hans.md)。

## 版本和更新

本地预览目录可独立安装。团队将完整构建产物发布到 Git 渠道后，使用新配置执行 `codex plugin marketplace add Zongsoft/skills --ref stable` 或选择 `preview`，再按上文安装插件。需要固定版本时选择已发布的标签。跟随分支的用户可执行以下命令，再新开对话。本地市场更新需注册替换后的目录并重新安装。

```sh
codex plugin marketplace upgrade zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

[版本清单](versions.json) 记录示例基线。独立示例使用 .NET 11。移植前核对项目实际解析的包、SDK 与工具帮助。写入已有环境前先审查文件和计划。

[Codex plugins](https://developers.openai.com/plugins/build/plugins) · [Agent skills](https://developers.openai.com/codex/skills/) · [dotnet/skills](https://github.com/dotnet/skills) · [Hosting](https://github.com/Zongsoft/hosting) · [Discussions](https://github.com/Zongsoft/discussions)
