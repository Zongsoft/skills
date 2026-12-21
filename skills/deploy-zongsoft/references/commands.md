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

`--lockFile` 记录解析结果，`--locked` 按对应版本的帮助核对锁。使用 `--previous` 和 `--prune` 前核对归属和将要移除的文件。不要将报告原文转发到外部。分别记录计划、文件核对、归档检查、目标运行和回滚证据。

## 只制作与检查

使用全新的工作目录。将 [升迁示例](../assets/migration/check.migration) 所在的 migration 目录完整复制到这里。示例只打包[一条 SELECT 语句](../assets/migration/check.sql)，[sqlite.ini](../assets/migration/sqlite.ini) 中的绝对路径表示虚构的 Linux 目标，制作机无需创建数据库。

```sh
dotnet-migrate migration/check.migration --name:shop --version:1.0.0 --platform:linux --architecture:x64 --output:archives
tar -tf "archives/shop(migrate)@1.0.0_linux-x64.tar.gz"
```

Migrator 2.1.0 应包含 migration.json、.artifacts/sqlite/1.sql 和执行器。不要运行启动脚本。相对数据库路径可能导致参数检查失败。

已有 Shop.csproj 示例或等效的业务项目时，可用 Packager 和 Containerizer 3.0.0 或更高版本验证交付目录。将下列名称和入口换成项目实际值。示例使用框架依赖部署，发布目录在项目外。`dotnet-pack` 的相对输出以 source 为基准。

```sh
dotnet publish app/Shop.csproj -c Release -p:UseAppHost=false -o publish
dotnet-pack tar --source:publish --output:../linux --name:shop --version:1.0.0 --daemon:Shop --platform:linux --architecture:x64 --runtime:dotnet "--daemon-command:dotnet ./Shop.dll"
tar -tf linux/shop@1.0.0-x64.tar.gz
dotnet-containerize plan linux/shop@1.0.0-x64.tar.gz --name:shop --version:1.0.0 --output:plans
```

检查 `Shop.dll`、`Shop.runtimeconfig.json`、插件清单、业务 DLL 和 `.bindings`。包名取自 `--name:shop`，`--daemon:Shop` 选择 `Shop.service`。安装根的 `.application` 记录主服务、工作目录、命令和运行要求。旧包缺少该文件时先重新制包。

核对草稿的 stage、architecture 和包路径。将 `[shop]` 中的空 `runtime=` 补为 `runtime=dotnet`，包内声明只限制选择范围。容器化交付使用独立的 `migration#N`，不要给应用包传 `--migration`。检查通过只能说明包和计划可生成。目标主机还需相应运行时、适用的本机依赖、经审查的服务配置和独立运行验收。
