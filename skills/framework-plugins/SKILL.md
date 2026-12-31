---
name: framework-plugins
description: "Create or troubleshoot Zongsoft business plugins, .plugin manifests, dependencies and nodes. Author .option XML and map option paths to configuration keys. 编写插件选项、绑定配置键、排查插件未发现或节点实例化失败。For stale values in a running host use $hosting. For .deploy copies use $tools."
---

# 从空项目到首次插件调用

用提问者的语言回答。先读业务项目、中央版本文件、锁文件或 `obj/project.assets.json`，核对 SDK 和实际解析的 Core、Plugins 版本。以当前版本的编译结果为准。示例固定了可运行的组合，移植时保留项目自己的版本、命名和配置入口。

先区分创建和排障。既有项目从运行目录开始，只检查出问题的阶段。部署后 DLL 缺失时先核对复制计划。仅一个宿主失败时先比较内容根、进程和已加载程序集。需要独立复现时再运行下例。缺随附文件时列出缺项，只报告实际做过的检查。

## 已有插件的排障边界

- 节点存在时，用 `PluginTree.Find` 定位并单独调用 `UnwrapValue(ObtainMode.Auto)`，检查最内层异常、声明的类型全名、实际加载的程序集及其依赖。先查节点使用的构建器。内置 `object` 由 `Main.plugin` 注册，自定义构建器查实际提供插件。不要把示例依赖照搬给所有节点。
- 容器拥有的共享服务和框架创建的请求作用域交给各自的所有者释放。调用方只释放自己创建并拥有的资源或作用域。不要把解析来的共享服务包在 `using` 中。
- 清单互相依赖时先消除环。将校验器、XSD 和完整依赖集合放入临时目录，再按下方方法检查。`--xsd-only` 只检查结构，完整校验会区分缺失依赖 `missing-plugin` 和依赖环 `dependency-cycle`。

## 最小闭环

将 [assets](assets/Shop.csproj) 所在目录完整复制到新临时目录，包含 [Inventory 子项目](assets/Inventory/Inventory.csproj)和[库存实现](assets/Inventory/Stock.cs)。在副本根目录用 .NET 11 SDK 和 nuget.org 执行。

```sh
dotnet build Shop.csproj
dotnet bin/Debug/net11.0/Shop.dll
```

[入口](assets/Program.cs) 明确以输出目录为内容根。应看到 `site=demo count=1` 并退出。库存插件用不区分大小写的键，宿主只消费字典契约。`ReferenceOutputAssembly="false"` 建立构建顺序，运行时由清单装配 DLL。对照输出的 `plugins/` 检查四件事。

1. 主插件来自已还原包的 `plugins/Main.plugin`。把 [Shop.plugin](assets/Shop.plugin)、[Shop.option](assets/Shop.option) 和 Inventory.dll 放在约定目录。仅加 PackageReference 不会生成业务清单。
2. 说明清单怎样挂载业务类型，即使已提供随附示例也要交代这一步。`Shop.plugin` 的 `manifest` 先声明程序集 `Inventory`，再声明依赖 `Main`。在 `extension path="/Shop"` 下声明 `object name="Inventory" type="Inventory.Stock, Inventory"`，完整节点路径为 `/Shop/Inventory`。宿主还要排除业务子项目源码，避免隐式编入宿主。
3. 选项文件用 `options/option` 和 `path="/Shop"`，检查 `Shop:general:site` 的最终值。按加载器实际入口和导入链核对覆盖顺序，避免把源码目录当内容根。
4. 用 `PluginTree.Find` 定位节点，再以 `ObtainMode.Auto` 取实例。通过 `IDictionary<string, int>` 写入 `sample` 后以 `SAMPLE` 读回，断言值为 `1` 且进程退出码为 `0`。仅枚举到插件或节点不能证明调用成功。服务型插件还需核对程序集注册、服务契约、模块和生命周期，在目标容器解析并调用一次。遇到构建器缺失、服务表达式歧义、共享实例释放或配置键异常时，查阅插件随附的[装配与服务契约](references/plugins.md)。

使用 Core 8.10.0 开发版时，清单中封闭嵌套泛型的 `type` 按 `TypeAlias` 规则书写。每层只写本层声明的实参，用 `+` 连接各层，整条类型名末尾指定一次程序集。泛型实参需要指定程序集时，用 `@` 限定该实参。XML 属性中的尖括号要转义为 `&lt;` 和 `&gt;`。

## 清单预检

随附 XSD 来自插件版本清单指定的 `Zongsoft.Plugins` 包。项目版本不同时，按实际还原版本选取包内的 `schemas/Zongsoft.Plugins.xsd`。将插件内的 [校验器](scripts/Validate.cs) 和 [对应的 XSD](references/schema.xsd) 复制到项目外的同一临时目录。在那里传入部署集合中所有相关清单的实际路径。例如将清单复制过来后运行。

```sh
dotnet run -p:PublishAot=false --file Validate.cs -- schema.xsd Main.plugin Shop.plugin
```

若报 `schema-mismatch`，确认选中的是插件清单的 XSD。只在副本中把依赖 Main 改成 Missing，追加 `--xsd-only` 仍能通过，完整检查应报 `missing-plugin`。缺文件先补齐依赖集合，重名或环先理清生产者。检查器按名称检查集合，不推导目录可见性、挂载顺序或类型兼容性。若漏了 DLL，即使清单通过也要回查输出和加载异常。

业务模块可参考公开的 [Discussions](https://github.com/Zongsoft/discussions/tree/main/src)。需要数据访问时再确定映射、驱动和租户策略。宿主只负责生命周期和装配。分别报告编译、发现、配置与调用结果。
