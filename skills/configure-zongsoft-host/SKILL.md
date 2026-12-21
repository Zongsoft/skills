---
name: configure-zongsoft-host
description: "Choose or diagnose Zongsoft terminal, daemon and Web hosts. Trace effective .option values, content roots, configuration overrides, site isolation, startup and OTLP. 配置仍是旧值、不同宿主结果不一致、站点串配置、环境导入失败。For XML authoring and key binding use build-zongsoft-app. For .deploy commands use deploy-zongsoft."
metadata:
  plugin: zongsoft-hosting
---

# 让同一业务模块在不同宿主运行

先核对应用解析的版本、宿主项目和启动参数、内容根、构建配置、输出路径、运行身份及选中站点。优先使用业务项目已有结构。以下入口可从公开 [hosting](https://github.com/Zongsoft/hosting) 对照，消费项目只需匹配的包和工具。

| 需求 | 入口 | 应检查的产物 |
| --- | --- | --- |
| 交互调试 | `Zongsoft.Plugins.Hosting.Application.TerminalAsync` | Main.plugin、Terminal.plugin、命令节点 |
| 后台进程 | `Zongsoft.Plugins.Hosting.Application.DaemonAsync` | Main.plugin、工作器注册、停止与取消 |
| Web 站点 | `Zongsoft.Web.Application.WebAsync` | Plugins.Web 包、Web 插件、路由、监听和反向代理 |

Host 启动并等待退出，业务规则放在插件里。先构建，再部署配置与模块到具体输出目录，再从该目录启动。`host=web` 和 `site=default` 这类参数按项目约定传递，站点选择不能代替租户授权。避免用开发机本地程序集替换 NuGet。区分应用版本、TFM、运行时架构、方案、环境和网络。

## 按症状选择检查入口

| 现象 | 首先比较 | 如何判断下一步 |
| --- | --- | --- |
| 终端能运行，Web 中节点缺失 | 两次运行的内容根、业务清单和 DLL | 文件不同先修部署，文件相同再看依赖加载异常和节点路径 |
| 两个站点读到相同配置 | 各站输出和最终加载的选项路径 | 输出已相同查导入链，输出不同查运行目录和覆盖来源 |
| 首次调用报 MissingMethodException | 实际加载的程序集、还原结果和部署清单 | 见[依赖排查](references/assemblies.md)，先排除旧副本 |
| 本机访问正常，代理返回 404 | 实际监听地址、路径基址和转发路径 | 对照本机与代理的同一路由，保留请求路径和状态码 |
| 无遥测 | 导出目标、接收端监听、服务名和站点标签 | 未获准发送时只核对配置，记录未验证的链路 |

只读追踪 `.option` 时，先锁定请求实际命中的进程和内容根，只比对目标文件的路径或哈希。若已有诊断入口，可按注册逆序检查同一配置根的 `IConfigurationRoot.Providers`，对目标键调用 `TryGet`，只记录首个命中的提供程序和来源。禁止列出完整命令行、环境变量、配置快照或敏感值。没有进程内证据时说明哪些结论仍待验证。未经允许不修改文件或重启服务。

## 复现两站点模板

按 [交付演练](references/delivery.md) 复制 `assets/sites` 至临时目录。例子模拟两个 Web 站点的配置输出，无需容器。分开运行东站和西站，核对两个 `plugins/Shop.option` 的 site 与 region。缺少任何模板或环境示例时停止演练，列出缺项，勿套用现有环境。若两个 site 相同，优先检查 source、命令覆盖、共享输出及上次遗留。不要把模板所在目录当作环境入口。

## 故障定位顺序

1. **编译**。查 SDK、TFM、解析版本、输出哈希。核对 VS 启动目录和实际进程路径。
2. **部署**。先读计划和目标清单，核对 Main、业务清单、DLL、映射及必需资源。配置缺失时还原显式导入链，检查最终渲染文件中是否残留变量。只读出非敏感键。
3. **发现和绑定**。查插件名称、所在层级、依赖、程序集和节点路径，检查应用配置入口、插件同名选项与配置覆盖。列出插件后还要解析服务并调用一条无副作用路径。
4. **运行**。Web 先看本机绑定与路径基址，再验证代理。后台进程检查工作器启动异常、停止令牌及清理。终端检查命令树与交互输入。把空配置、未注册和首次调用异常分开处理。
5. **可观测性**。分别核对 OTLP 接收监听与导出目标，避免同机端口冲突。只向获准的测试端点发数据。报告站点、版本、验证层级与未验证的外部依赖。
