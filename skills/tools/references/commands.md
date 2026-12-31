# 选择正确的可执行文件

使用业务项目锁定的版本。独立演练可在空工作目录安装一个已发布的 Deployer，使用限定路径调用，避免改变全局工具。

```sh
dotnet tool install Zongsoft.Tools.Deployer --tool-path ./tools --version 8.1.0
./tools/dotnet-deploy --help
```

| 输入和目标 | 入口 | 计划或检查 |
| --- | --- | --- |
| INI 风格 .deploy 复制和渲染 | Zongsoft.Tools.Deployer · dotnet-deploy | --dry-run、--offline、--report。报告会写盘，不能假定计划没有任何副作用 |
| 已核对的应用目录 | Zongsoft.Tools.Packager · dotnet-pack | 先用 --help 核对 tar、deb、rpm、--platform 与 --output。`dotnet pack` 是 SDK 的 NuGet 打包命令 |
| .migration 升迁输入 | Zongsoft.Tools.Migrator · dotnet-migrate | 核对名称、版本、目标平台和架构。按该版本工作目录定位，执行器另验 |
| 组件或 .container | Zongsoft.Tools.Containerizer · dotnet-containerize | 先核对 plan，明确离线资源、镜像、端口和挂载。run 会操作容器 |
| 框架升级包中的 .deployment | Framework upgrading | 按升级程序的版本和清单核对，不交给 tools 的复制器 |

按[部署选项](deployer.md)核对解析锁和上次报告。使用 `--prune` 前核对归属和将要移除的文件。不要将报告原文转发到外部。分别记录计划、文件核对、归档检查、目标运行和回滚证据。

## 只制作与检查

以下命令假设对应程序已在 PATH 中。使用工具清单时，替换工具入口，例如 `dotnet tool run dotnet-migrate -- migration/check.migration`，后续选项不变。指定目录时用对应的程序路径。

使用全新的工作目录。将 [升迁示例](../assets/migration/check.migration) 所在的 migration 目录完整复制到这里。示例只打包[一条 SELECT 语句](../assets/migration/check.sql)，[sqlite.ini](../assets/migration/sqlite.ini) 中的绝对路径表示虚构的 Linux 目标，制作机无需创建数据库。

```sh
dotnet-migrate migration/check.migration --name:shop --version:1.0.0 --platform:linux --architecture:x64 --output:archives
archive="archives/shop(migrate)@1.0.0_linux-x64.tar.gz"
tar -tf "$archive"
tar -xOf "$archive" migration.json
tar -xOf "$archive" .artifacts/sqlite/1.sql
```

Migrator 的归档核对步骤如下。只在本地查看已授权内容，避免输出真实配置与敏感 SQL。相对数据库路径可能导致参数检查失败。

1. 按[输入展开顺序](migrator.md)从原始 `.migration` 整理每个数据库的有序脚本清单。用 `tar -tf` 确认归档包含执行器、`migration.json` 和 SQL 条目。
2. 用 `tar -xOf` 将指定条目读到标准输出。按 `migration.json` 的 `Steps` 顺序，用 `DatabaseIndex` 对应 `Databases`，逐项核查 `Scripts[].Path`。脚本可能被重新编号，示例中的 `check.sql` 在包中是 `.artifacts/sqlite/1.sql`。
3. 按清单中的每个实际路径读取脚本，对照原文件内容、数量、顺序和目标数据库。发现缺失、重复、多余或顺序不符就报告差异。只看文件名或数量不能证明完整。不要运行启动脚本、执行器或 SQL。

已有 Shop.csproj 示例或等效的业务项目时，可用 Packager 和 Containerizer 3.0.0 或更高版本验证交付目录。将下列名称和入口换成项目实际值。示例使用框架依赖部署，发布目录在项目外。`dotnet-pack` 的相对输出以 source 为基准。

```sh
dotnet publish app/Shop.csproj -c Release -p:UseAppHost=false -o publish
dotnet-pack tar --source:publish --output:../linux --name:shop --version:1.0.0 --daemon:Shop --platform:linux --architecture:x64 --runtime:dotnet "--daemon-command:dotnet ./Shop.dll"
tar -tf linux/shop@1.0.0-x64.tar.gz
dotnet-containerize plan linux/shop@1.0.0-x64.tar.gz --name:shop --version:1.0.0 --output:plans
```

检查 `Shop.dll`、`Shop.runtimeconfig.json`、插件清单、业务 DLL 和 `.bindings`。包名取自 `--name:shop`，`--daemon:Shop` 选择 `Shop.service`。安装根的 `.application` 记录主服务、工作目录、命令和运行要求。若旧包缺少安装根的 `.application`，请从原发布目录用 Packager 3.0 重新制包。

只读检查 [应用交接文件](packager.md) 时，`service` 是安装根内的相对路径，例如 `Shop.service`。`command` 是按顺序排列的参数数组，在上述 Linux 示例中，命令行输入 `dotnet ./Shop.dll`，生成的参数为 `["dotnet","/opt/shop/Shop.dll"]`。交接文件的 `directory` 是相对于安装根的规范路径，本例为 `.`。服务文件使用 `WorkingDirectory=/opt/shop`，`ExecStart=dotnet /opt/shop/Shop.dll`。将目录解析到安装位置再比对，不能要求两个原始字段的字符串相同。包名、服务标识、服务文件路径和入口分别核对。命令行里的整段引号用于传参，核验 JSON 时逐个比对数组元素。

可用 `tar -xOf linux/shop@1.0.0-x64.tar.gz .application` 只读核对 `service`、`directory` 和 `command`，再比对主服务的 `WorkingDirectory` 和 `ExecStart`。例如仅将 `--name` 改为 `billing`、`--daemon` 改为 `scheduler`，保留显式启动命令，归档为 `billing@1.0.0-x64.tar.gz`，服务为 `scheduler.service`，入口仍是 `Shop.dll`。交付名由 `plan --name` 单独指定。

核对 `plans/shop@1.0.0-x64.container` 的 `stage=plan`、架构和包路径。后台服务可能没有镜像标签或端口映射。查部署选定的镜像来源、应用绑定和端口发布策略，未要求对外监听时无需猜测端口。

本例包内声明了 `--runtime:dotnet`，草稿仍可留下 `runtime=`。包内声明限制可选运行时，不能代替清单中的选择。只看计划时报告缺项即可。获准补全清单后，按 `Shop.runtimeconfig.json` 在 `[shop]` 填写 `runtime=dotnet`，再用 `dotnet-containerize plan plans/shop@1.0.0-x64.container --output:checked` 复核。`checked` 是相对于最终 source 的新目录，沿用原输出可能遇到同名冲突。不要省略 `plan`，否则会进入制作流程。依赖 ASP.NET Core 的另一个应用应在自己的组件节选择兼容的 `runtime=aspnet`。

需要升迁时按[容器交接规则](containerizer.md)检查独立归档和启动脚本。检查通过只能说明包和计划可生成。目标主机还需相应运行时、适用的本机依赖、经审查的服务配置和独立运行验收。
