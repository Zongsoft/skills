---
name: deploy-zongsoft
description: "Plan or debug Zongsoft.Tools .deploy file copies, template rendering, --dry-run, NuGet assets, tar, .migration and container plans. 选项文件漏复制、模板没有展开、预演报告路径、打包与升迁。For runtime .option overrides use configure-zongsoft-host. Excludes framework .deployment and SDK NuGet packing."
metadata:
  plugin: zongsoft-tools
---

# 在隔离目录验证工具输入

读取业务仓库的工具清单和实际 `dotnet tool list`、`dotnet tool list --global` 或指定工具路径。记录解析版本并核对对应可执行文件的 `--help`。避免把新源码中的选项写给旧工具。按 [命令与交付物](references/commands.md) 区分用途。

1. 确认输入格式与目标范围。框架的 `.deployment` 由 upgrader 生成，交给进程外的 `Zongsoft.Upgrading.Deployer` 读取。站点隔离和方案导入失败时先定位具体站点。
2. 本地工具从工具清单所在目录运行 `dotnet tool run dotnet-deploy -- --help`。独立安装到临时 tools 时，以下命令中的程序名换成 `./tools/dotnet-deploy`。若帮助缺少参数，停止执行并说明版本差异。
3. 缺少示例、包或源文件时列出缺项。计划失败时先修正输入并重新预演，禁止直接改成在线模式或跳过预演。报告实际使用的版本、计划、产物和未执行的动作。

## 一次可复现的复制

将 [sample.deploy](assets/sample.deploy) 和 [sample.txt](assets/sample.txt) 放到新建工作目录的 input 子目录。使用支持以下参数的 Deployer，从工作目录执行。

```sh
dotnet-deploy --source:input --output:out --offline:true --dry-run --report:plan.json sample.deploy
dotnet-deploy --source:input --output:out --offline:true sample.deploy
```

第一条只生成 `input/plan.json`，不创建 out。确认计划仅含样本复制再执行第二条。结果为 `input/out/plugins/sample/marker.txt`，内容为 sample。取证时核对文件内容，普通缺失路径可能被跳过。

- `--source` 从调用目录解析。上述相对 output、report、清单参数从最终 source 解析，清单内部源路径与导入从各自声明文件定位。例如上述报告在 `input/plan.json`，部署目录在 `input/out`。章节代表目标子目录。Windows 上给模板求值的路径优先用正斜杠，遇到 InvalidEscape 先检查反斜杠。
- `path:` 复制原文，`template:` 才展开模板内变量。`nuget:` 可能访问包源和递归清单。核对 TFM、平台、版本和锁，离线缺包时报告缺失输入。业务清单不重复部署宿主提供的 Core、Web、Plugins、Plugins.Web 基础库。
- 原始 `.env`、凭据与报告不进入安装目录。核对命令选项、目标 appsettings.json、source 的 .env 与系统变量。未定义的模板变量先检查显式导入路径。
- 反例：把 `.deployment` 改名为 `.deploy` 不会转换升级语义。发现 delete/remove、覆盖、prune 或外部目标先说明影响。不要对现有目录照搬演练写入命令。
