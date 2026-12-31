---
name: hosting
description: "Choose or diagnose Zongsoft terminal, daemon and Web hosts. Trace effective .option values, content roots, configuration overrides, site isolation, startup and OTLP. 配置仍是旧值、不同宿主结果不一致、站点串配置、环境导入失败。For XML authoring and key binding use $framework-plugins. For .deploy commands use $tools."
---

# 让同一业务模块在不同宿主运行

先核对应用解析的版本、宿主项目和启动参数、内容根、构建配置、输出路径、运行身份及选中站点。优先使用业务项目已有结构。以下入口可从公开 [hosting](https://github.com/Zongsoft/hosting) 对照，消费项目只需匹配的包和工具。

| 需求 | 入口 | 应检查的产物 |
| --- | --- | --- |
| 交互调试 | `Zongsoft.Plugins.Hosting.Application.TerminalAsync` | Main.plugin、Terminal.plugin、命令节点 |
| 后台进程 | `Zongsoft.Plugins.Hosting.Application.DaemonAsync` | Main.plugin、工作器注册、停止与取消 |
| Web 站点 | `Zongsoft.Web.Application.WebAsync` | Plugins.Web 包、Web 插件、路由、监听和反向代理 |

先查阅随附的[宿主兼容性、启动排障与部署文件](references/hosting.md)。其中的版本组合和路径属于公开宿主示例，业务项目按实际引用和部署目录核对。`host=web` 和 `site=default` 这类参数按项目约定传递，站点选择不能代替租户授权。避免用开发机本地程序集替换 NuGet。区分应用版本、TFM、运行时架构、方案、环境和网络。

## 后台服务的完整入口

定时任务由服务管理器托管时，`DaemonAsync` 只构造宿主。给出入口代码时要运行宿主并等待退出。下例是引用 Zongsoft.Plugins 和 Microsoft.Extensions.Hosting 的控制台项目顶层语句。

```csharp
using Microsoft.Extensions.Hosting;

var host = await Zongsoft.Plugins.Hosting.Application.DaemonAsync(args);
await host.RunAsync();
```

沿用项目的 Windows Service 或 systemd 集成。系统服务的安装和注册由运维流程负责。验证停止时，先确认工作器确实启动，再在隔离进程中请求正常停止。检查停止令牌取消了等待和在途任务、工作器完成清理、宿主在超时内退出。只看到构造成功或进程退出都不能证明工作器经历了启动和停止。未获授权不要操作真实服务。

## 按症状选择检查入口

| 现象 | 首先比较 | 如何判断下一步 |
| --- | --- | --- |
| 终端能运行，Web 中节点缺失 | 两次运行的内容根、业务清单和 DLL | 文件不同先修部署，文件相同再看依赖加载异常和节点路径 |
| 两个站点读到相同配置 | 各站输出和最终加载的选项路径 | 输出已相同查导入链，输出不同查运行目录和覆盖来源 |
| 首次调用报 MissingMethodException | 实际加载的程序集、还原结果和部署清单 | 见[依赖排查](references/assemblies.md)，先排除旧副本 |
| 本机访问正常，代理返回 404 | 实际监听地址、路径基址和转发路径 | 对照本机与代理的同一路由，保留请求路径和状态码 |
| 无遥测 | 导出目标、接收端监听、服务名和站点标签 | 未获准发送时只核对配置，记录未验证的链路 |

## 只读追踪 `.option`

1. **先查实际来源**。从请求定位 Web 站点、进程、内容根和实际加载路径。通过已有的进程内诊断入口，在业务实际使用的配置根上按注册逆序检查 `IConfigurationRoot.Providers`。对完整键调用 `TryGet(key, out _)`，首个命中的提供程序决定该键的值。只记录提供程序、来源位置和键路径。没有进程内证据时说明尚不能确定最终来源。
2. **独立比对文件**。无论两份文件相同还是不同，都要追踪该键的提供程序。即使发现旧副本，环境变量等更高优先级的来源仍可能覆盖它。哈希只在本机计算，只输出是否一致。用已核实的实际路径 `$live` 和发布路径 `$published` 执行以下 PowerShell 示例。读取失败即停止文件比较。

```powershell
$left = (Get-FileHash -LiteralPath $live -ErrorAction Stop).Hash
$right = (Get-FileHash -LiteralPath $published -ErrorAction Stop).Hash
$left -eq $right
```

3. 搜索非敏感键名时只显示路径和行号，例如 `Select-String -LiteralPath ./plugins/Shop.option -SimpleMatch general | Select-Object Path,LineNumber`。整条匹配行可能带有连接串。禁止输出配置值、摘要、完整命令行或环境快照。不要把秘密值写入命令，不修改文件或重启服务。

## 复现两站点模板

按 [交付演练](references/delivery.md) 复制 `assets/sites` 至临时目录。例子模拟两个 Web 站点的配置输出，无需容器。分开运行东站和西站，核对两个 `plugins/Shop.option` 的 site 与 region。缺少任何模板或环境示例时停止演练，列出缺项，勿套用现有环境。若两个 site 相同，优先检查 source、命令覆盖、共享输出及上次遗留。不要把模板所在目录当作环境入口。

## 故障定位顺序

1. **编译**。查 SDK、TFM、解析版本、输出哈希。核对 VS 启动目录和实际进程路径。
2. **部署**。先读计划和目标清单，核对 Main、业务清单、DLL、映射及必需资源。配置缺失时还原显式导入链，检查最终渲染文件中是否残留变量。只读出非敏感键。
3. **发现和绑定**。查插件名称、所在层级、依赖、程序集和节点路径，检查应用配置入口、插件同名选项与配置覆盖。列出插件后还要解析服务并调用一条无副作用路径。
4. **运行**。Web 先看本机绑定与路径基址，再验证代理。后台进程检查工作器启动异常、停止令牌及清理。终端检查命令树与交互输入。把空配置、未注册和首次调用异常分开处理。
5. **可观测性**。分别核对 OTLP 接收监听与导出目标，避免同机端口冲突。只向获准的测试端点发数据。报告站点、版本、验证层级与未验证的外部依赖。
