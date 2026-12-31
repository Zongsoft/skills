# 双站点演练与交付检查

本例使用 Zongsoft.Tools.Deployer 8.1.0。先检查 `dotnet-deploy --help`。将技能内 `assets/sites` 整个目录复制到新的空工作区，保留点文件。核对[东站](../assets/sites/web/east/.env.example)、[西站](../assets/sites/web/west/.env.example)、[共享方案](../assets/sites/profiles/demo/.env.example)、[组合变量](../assets/sites/profiles/demo/test-local.env.example)、[站点清单](../assets/sites/web/site.deploy)和[模板](../assets/sites/shared/Shop.option.template)都在副本中。在副本的 sites 根目录执行以下 PowerShell 命令。设置临时工具目录的 PATH 时仅作用于本次进程。

```powershell
foreach($name in 'web/east/.env','web/west/.env','profiles/demo/.env','profiles/demo/test-local.env') {
	Copy-Item -LiteralPath "$name.example" -Destination $name
}
foreach($site in 'east','west') {
	$options = @("--source:web/$site", '--output:out', '--environment:test', '--network:local', '--offline:true')
	dotnet-deploy @options --dry-run --report:plan.json ../site.deploy
	if($LASTEXITCODE) { throw 'Plan failed' }
	dotnet-deploy @options ../site.deploy
	if($LASTEXITCODE) { throw 'Render failed' }
	[xml]$result = Get-Content -Raw "web/$site/out/plugins/Shop.option"
	if($result.options.option.general.site -ne $site -or $result.options.option.general.region -ne 'lab') {
		throw 'Unexpected site or region'
	}
}
```

每站只自动读取其 source 直属 .env。站点文件先定义 scheme，再导入 `../../profiles/${scheme}/.env`。方案按命令传入的 environment 和 network 导入 `test-local.env`。不要依赖父文件中的环境键在嵌套导入时可见。`../site.deploy` 由 source 定位，内部的 `../shared/Shop.option.template` 由清单所在目录定位。两次渲染共用模板，输出相互独立。不得将 .env、计划、缓存或密钥打入交付物。

反例：选择一个没有对应组合文件的环境，导入可能跳过，模板引用缺失的 region 会令计划失败。若只报告 MissingVariable 和位置，先按清单行号定位模板，在模板内按提示偏移检查附近的变量。这里缺失的是 region，回查方案选中的组合文件。核对输入和展开顺序后再生成，不用生产配置填空。

## 从目录到交付物

- 每站固定应用、站点、版本、TFM、平台与架构。构建输出和最终部署目录分开核验。Web 站点分别配置服务身份、监听、代理目标、对外入口和日志标签。若两个站点复用同一进程，先确认宿主提供相应的隔离机制。
- 打包以核验过的目录为输入。打包工具是 `dotnet-pack`。检查归档内文件、安装根、权限、依赖及生命周期脚本。制作 tar、deb、rpm 与在目标系统安装分别记录。
- 升迁描述使用 `.migration`，单独制作升迁产物。核对版本方向、数据备份、幂等性、回滚条件、执行身份与维护窗口。不要把制作归档等同于执行数据库迁移。
- 使用 Packager 和 Containerizer 3.0.0 及以上版本时，核对安装根 `.application` 和主服务。`--daemon` 只选择服务，包名由应用名称决定。旧归档缺少 `.application` 时用兼容的 Packager 从发布目录重新制包。纯后台包的 `plan` 草稿可能没有镜像标签和端口映射，须结合站点入口与运行要求确认缺项。包的运行时要求只限定选择范围，草稿仍可能留下 `runtime=`。按入口的 `.runtimeconfig.json` 在组件节显式填写 `runtime=dotnet` 或 `runtime=aspnet`（依赖 ASP.NET Core 时），通过 `libraries` 补充原生库，独立原生程序可省略 `runtime`。升迁通过 `migration#N` 单独声明。
- 容器包先按已安装帮助选择 `dotnet-containerize plan`，列出镜像来源、架构、持久卷与站点端口。制作、导入和启动分别授权。Compose 服务和 Pod 共用主机端口时避免同时运行；容器内 localhost 只指本机网络命名空间。避免固定容器 IP。
- 对观测链路逐段检查应用发出、Collector 接收、后端入库和查询。接收端监听与出站目标独立配置，按站点区分 service.name 和实例。没有获准的后端时只验配置，不宣称遥测已送达。
- 切换版本前对照目录清单与回滚包。涉及真实环境时单独确认目标和允许的操作。此演练仅在新临时目录渲染文件，不执行安装、升迁、升级或容器操作。
