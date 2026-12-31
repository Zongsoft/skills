# Zongsoft Agent Skills

[English](README.md) · [参与贡献](CONTRIBUTING.zh-Hans.md) · [MIT](LICENSE)

安装一次 `zongsoft` 插件，即可在业务仓库中使用五个技能。团队使用自己的 .NET SDK、项目依赖及已发布的 .NET 工具，无需下载框架和工具源码。

## 安装插件

首次使用时，选择一种方式添加 Zongsoft 插件市场。已添加市场的用户可以直接安装插件。

- **本地预览**。在团队提供的完整市场目录中执行 `codex plugin marketplace add .`，并保留该目录。
- **从源码构建**。在仓库根目录依次执行 `npm ci --ignore-scripts`、`npm run build` 和 `codex plugin marketplace add ./artifacts/build`。
- **Git 市场**。团队发布分发分支后，执行 `codex plugin marketplace add Zongsoft/skills --ref stable`。试用版可将 `stable` 换成 `preview`，也可以指定已发布的版本标签。

在 Codex 的插件目录中选择 Zongsoft Agent Skills 市场，安装 `zongsoft`。也可以用命令行安装并查看结果。

```sh
codex plugin add zongsoft@zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

在业务仓库中新开对话。试试下面的任务。

> 请用已安装的宿主技能在临时目录渲染两个站点，验证修改一个站点不会影响另一个站点。演示如何定位缺失变量，不启动服务。

要指定技能，在安装后的技能名前加 `$`，例如 `$zongsoft-hosting`。

| 安装后的技能名 | 适用任务 |
| --- | --- |
| [zongsoft-framework-plugins](skills/framework-plugins/SKILL.md) | 创建应用，加载业务程序集、.plugin 和 .option |
| [zongsoft-framework-data](skills/framework-data/SKILL.md) | 校验 .mapping、主键、数据服务与 Schema |
| [zongsoft-hosting](skills/hosting/SKILL.md) | 选择宿主、隔离站点、跟踪环境导入和遥测 |
| [zongsoft-tools](skills/tools/SKILL.md) | 预演 .deploy，区分打包、升迁和容器工具 |
| [zongsoft-guidelines](skills/guidelines/SKILL.md) | 重现 ZS 诊断并检查 IDE0049 |

每个技能有独立的触发条件、操作说明和示例。Zongsoft 业务插件在应用宿主中运行。原生 Codex 自定义 Agent 由 `.codex/agents/*.toml` 单独管理。

构建按[版本清单](versions.json)从 nuget.org 下载 `Zongsoft.Data` 和 `Zongsoft.Plugins` 包，校验包和包内 XSD 的哈希。[来源清单](sources.json) 另外固定四个公开仓库的文档提交和章节。安装后可离线查阅插件装配、数据映射、宿主排障、工具参数及诊断规则，也可离线检查 XML。清单和映射各自使用所在技能的 XSD，混用会报 `schema-mismatch`。业务项目引用其他版本时，请用项目实际还原的包内 XSD 校验。详见[贡献说明](CONTRIBUTING.zh-Hans.md)。

## 版本和更新

如果试用过原来的五插件预览，请先停用旧的专项插件，再安装 `zongsoft`。

跟随 Git 分支的用户执行以下命令更新市场并检查安装结果。更新后请新开对话。

```sh
codex plugin marketplace upgrade zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

[版本清单](versions.json) 记录示例基线。独立示例使用 .NET 11。移植前核对项目实际解析的包、SDK 与工具帮助。写入已有环境前先审查文件和计划。

[Codex plugins](https://developers.openai.com/plugins/build/plugins) · [Agent skills](https://developers.openai.com/codex/skills/) · [dotnet/skills](https://github.com/dotnet/skills) · [Hosting](https://github.com/Zongsoft/hosting) · [Discussions](https://github.com/Zongsoft/discussions)
