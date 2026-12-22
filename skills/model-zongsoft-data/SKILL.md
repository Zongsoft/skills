---
name: model-zongsoft-data
description: "Diagnose Zongsoft.Data .mapping keys, DataServiceBase queries, Schema projections, tenant filters and transaction outcomes. 主键成员不存在、查询字段不对、跨站点数据、提交后能否重试。For missing assemblies in one host use configure-zongsoft-host. Excludes EF Core and .migration packaging."
metadata:
  plugin: zongsoft-data
---

# 从映射到查询

先比对项目实际解析的 Core、Data、驱动版本、模型及目标数据库 DDL。新项目用随附项目核对 API。已有项目保留其版本和服务扩展点。不要根据包名猜测服务已注册。

映射或字段问题直接检查下方示例。遇到提交失败、提交响应丢失、回滚、SQLite 写锁竞争与恢复、读取器占用或文件清理问题，再读[事务写入](references/transactions.md)。驱动或连接不可用时停在已验证的阶段。缺少校验资源时列出缺项，保留手工核对结果。

## 判断可以验证的范围

先从业务实体、映射和调用方确认查询条件、预期投影及返回契约。缺少这些信息时列出待确认项，不要把文件名当成实体名，也不要将示例字段当成用户的验收要求。

没有测试数据库时，分别记录映射解析、服务编译、Schema 投影和服务注册的证据。映射能解析、服务能编译仍然不能证明实际查询正确。只有具备获准的隔离数据库后，才能结合实际 DDL、驱动、SQL 执行和预期结果验证过滤、权限与分页。

如果用户提供了带测试容器的框架源码，并授权运行本地数据库，先确认同名 Pod 和端口未被占用，再按对应驱动说明运行 `*-pod.start.cmd`。带容器的驱动通过启动脚本完成建库和就绪检查。检查 `ZONGSOFT_<驱动目录名大写>_TEST_CONNECTION_STRING` 是否覆盖了本地连接，确认只指向可丢弃的测试库。设置 `ZONGSOFT_DATA_TESTS=1` 后按目标框架分别运行用例，用 `*-pod.stop.cmd` 移除本次创建的 Pod。驱动用例通过后，仍需用业务映射核对实际查询。

## 映射与投影重现

复制 [assets](assets/Catalog.csproj) 整个目录到临时位置，使用 .NET 11 SDK 和 nuget.org，从副本根目录执行。

```sh
dotnet run --project Catalog.csproj
```

仅在随附示例中，[程序](assets/Program.cs) 在单独进程加载 [Catalog.mapping](assets/Catalog.mapping)，解析 `Catalog.Product` 的 Schema，预期输出 `ProductId,Name`。若业务只请求名称，则应按实际名称字段断言单字段投影。不要在多请求路径反复写入全局 Mapping.Entities。正式插件由宿主装配元数据和驱动。该示例编译了服务并实际解析投影，没有连接数据库。

1. 核对数据命名空间、container、entity、table、字段类型、空值和键顺序。`key/member` 引用同一实体的简单属性名，列别名和导航属性不能代替它。复合键逐项核对。涉及继承或分片映射时用实际加载器确认合并结果。
2. 把插件内的 [校验器](scripts/Validate.cs)、[对应的 XSD](references/schema.xsd) 及映射复制到项目外的临时目录，运行 `dotnet run -p:PublishAot=false --file Validate.cs -- schema.xsd Catalog.mapping`。若报 `schema-mismatch`，核对命名空间与数据映射 XSD。在副本中只把 key 中的 ProductId 改成 MissingId，追加 `--xsd-only` 通过，完整检查会报 `unknown-key`。`check-inherited-key` 需检查基实体。工具不比较真实 DDL。
3. [ProductService](assets/Products.cs) 通过 `DataServiceBase<Product>` 和 `SelectAsync` 传递条件、字段与取消令牌。服务消费方异步枚举结果。服务需由业务插件注册，校验访问器、连接名、驱动及授权器。站点编号从受信身份取得，在服务的验证或授权路径覆盖查询、写入、导入和其他可调用入口。单个 ListAsync 的条件不能保护继承的其他方法。参考 [Discussions 的业务模块](https://github.com/Zongsoft/discussions/tree/main/src)。
4. Schema 控制操作成员。`*` 选择简单成员，按已映射的导航显式写 `Owner{Id,Name}`。`*,!Cost` 排除 Cost。导航示例仅在模型有对应关系时成立。列表用明确允许的字段，不能用投影代替权限检查。分页与过滤另外传入。

在获准的隔离数据库上再查正常、无结果、跨租户、取消和写入失败路径。分别报告映射加载、投影解析、服务注册与数据库执行证据。
