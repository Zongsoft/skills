---
name: tools
description: "框架自动升级的 .deployment 由 Zongsoft.Upgrading.Upgrader 生成，进程外的 Zongsoft.Upgrading.Deployer 读取，不使用此技能。Use Zongsoft.Tools for .deploy file copies, template rendering, --dry-run, NuGet assets, tar, .migration and container plans. 选项文件漏复制、模板没有展开、预演报告路径、打包与升迁。For runtime .option overrides use $hosting. Excludes SDK NuGet packing and framework upgrades."
---

# 在隔离目录验证工具输入

读取业务仓库的工具清单和实际 `dotnet tool list`、`dotnet tool list --global` 或指定工具路径。记录解析版本并核对对应可执行文件的 `--help`。避免把新源码中的选项写给旧工具。按[命令与交付物](references/commands.md)选择入口。需要核对细节时查阅随附的[部署参数与 NuGet 适配](references/deployer.md)、[打包服务与运行要求](references/packager.md)、[容器计划与升迁交接](references/containerizer.md)或[升迁输入、执行顺序与重试](references/migrator.md)。

1. 确认输入格式与目标范围。框架的 `.deployment` 由 `Zongsoft.Upgrading.Upgrader` 生成，交给进程外的 `Zongsoft.Upgrading.Deployer` 读取。`Zongsoft.Tools.Deployer` 处理的是 `.deploy` 复制清单。站点隔离和方案导入失败时先定位具体站点。
2. 按安装方式选一行，查询帮助、预演和执行均沿用同一入口。若安装方式未知，说明假设，优先给出工具清单用法。仅请求预演时只给预演命令。
3. 缺少示例、包或源文件时列出缺项。计划失败时先修正输入并重新预演，禁止直接改成在线模式或跳过预演。报告实际使用的版本、计划、产物和未执行的动作。

同名复制使用 `path:文件名` 或 `path:文件名 = 文件名`，目标子目录由节名指定。两种写法都保留文件原文。需要展开变量时才用 `template:`。

## 选择调用方式

| 安装方式 | 查帮助 | 传入工具参数的入口 |
| --- | --- | --- |
| 仓库本地工具清单 | `dotnet tool run dotnet-deploy -- --help` | `dotnet tool run dotnet-deploy --` |
| 全局安装且命令在 PATH 中 | `dotnet-deploy --help` | `dotnet-deploy` |
| 指定工具目录 | `./tools/dotnet-deploy --help` | `./tools/dotnet-deploy` |

本地工具从清单作用域内调用，保留分隔符 `--`。还原工具清单不会把可执行文件加入 PATH。若帮助缺少所需参数，先处理版本差异。打包、升迁与容器工具也按此规则选择入口。

## 制作 Linux 包与容器计划

- 已发布的服务用 Packager 的 `dotnet-pack tar`。SDK 的 `dotnet pack` 生成 NuGet 包。给出与安装方式一致的[完整命令](references/commands.md)，说明版本假设，用 `tar -tf` 只读检查归档。核对 `.application` 时写明 `service` 的相对路径（含 `.service`）和 `command` 的有序参数数组。先分开核对两份文件。`.application.directory` 相对于安装根，根目录写 `.`。同一位置在 systemd 服务的 `WorkingDirectory` 中是绝对路径，默认 `/opt/<包名>`。生成服务时 `./Shop.dll` 转成安装后的绝对路径。不要把 `WorkingDirectory` 或原始启动字符串直接填入 JSON。
- **预览镜像与端口**。用 `dotnet-containerize plan` 指定归档、交付名和输出目录，查看生成的 `.container` 草稿。对照镜像仓库与标签、应用监听及宿主端口映射。后台服务草稿可能没有镜像标签或端口映射。按镜像来源、包内 `.bindings` 和实际对外发布需求核对，不能从监听端口直接推断宿主映射。仅预览时到此为止，不制作镜像、不启动容器。
- **旧包交接失败**。Containerizer 3.0 和 3.1 要求安装根含 Packager 生成的 `.application`。子目录同名文件、`.bindings` 和服务文件均不能替代。缺失时用兼容的 Packager 3.0 从原发布目录重新制包，不能改名或手填占位文件。根据[服务来源](references/packager.md)区分包名和主服务。只读比对 `.application` 与主服务的工作目录和入口，再用 `plan` 验证。
- **草稿的 `runtime=` 为空**。即使 Packager 声明了 `--runtime`，从归档生成的草稿仍可能留空。包内声明约束可选运行时，制作前须在相应组件节显式选择。核对入口的 `.runtimeconfig.json`，仅依赖 `Microsoft.NETCore.App` 填 `runtime=dotnet`，依赖 `Microsoft.AspNetCore.App` 填 `runtime=aspnet`。同时声明两者也只填 `aspnet`。用 `dotnet-containerize plan FILE.container --output:checked` 复核补全后的清单。选全新输出目录以避免同名产物冲突。省略 `plan` 会进入制作流程，禁止用于预览。

## 离线预演

在已有本地工具清单且已还原 Deployer 8.1.0 的临时工作目录中，将 [sample.deploy](assets/sample.deploy) 和 [sample.txt](assets/sample.txt) 放到 input 子目录。先确认 `input/out` 和 `input/plan.json` 不存在。

```sh
dotnet tool run dotnet-deploy -- --help
dotnet tool run dotnet-deploy -- --source:input --output:out --offline:true --dry-run --report:plan.json sample.deploy
```

检查退出码、`input/plan.json` 中的源与目标，确认 `input/out` 仍不存在。实际复制需要另行授权，在隔离目录核对结果文件 `input/out/plugins/sample/marker.txt` 的内容为 sample。普通缺失路径可能被跳过。

- `--source` 从调用目录解析。上述相对 output、report、清单参数从最终 source 解析，清单内部源路径与导入从各自声明文件定位。例如上述报告在 `input/plan.json`，部署目录在 `input/out`。章节代表目标子目录。Windows 上给模板求值的路径优先用正斜杠，遇到 InvalidEscape 先检查反斜杠。
- `path:` 复制原文，`template:` 才展开模板内变量。`nuget:` 可能访问包源和递归清单。核对 TFM、平台、版本和锁，离线缺包时报告缺失输入。业务清单不重复部署宿主提供的 Core、Web、Plugins、Plugins.Web 基础库。
- 只检查升迁包时，按[归档核对步骤](references/commands.md)读取 `migration.json`，逐个比对 `Steps[].Scripts[].Path` 与归档内的 SQL 内容及源文件顺序。`tar -tf` 只能列目录，切勿执行脚本。
- 原始 `.env`、凭据与报告不进入安装目录。按[部署参数](references/deployer.md)核对命令选项、目标 appsettings.json、source 的 .env 与系统变量。未定义的模板变量先检查显式导入路径。
- 反例：把 `.deployment` 改名为 `.deploy` 不会转换升级语义。发现 delete/remove、覆盖、prune 或外部目标先说明影响。不要对现有目录照搬演练写入命令。
