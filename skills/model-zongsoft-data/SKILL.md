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

开发版 Core 8.10.0 与 Data 8.5.0 使用实例映射。先看 `schema.name` 选择哪套映射，再看 `container.name` 确定实体与命令的命名空间。访问器按显式 `DataAccessOptions.Mapping`、逻辑同名映射、所属集合默认映射的顺序选择。用 `accessor.Mapping` 核对实体和命令，用 `accessor.Schema` 解析投影。指定名称时先判空，`Mapping.Get(name)` 和 `LoaderCollection.GetMapping(name)` 不替未知名称选默认映射。分库时使用 `TryGetAccessor` 严格匹配连接组。独立读取可用 `new Mapping.LoaderCollection(new MetadataFileLoader(directory))`，首次查找时装配全部来源。属性不能跨映射复用。用 `GetTarget()` 查找导航的最终实体，核对锚点、字典与模型填充、单值导航补键是否一致。`Foreign` 指向直接关联的实体，约束字段须是对应主表或从表的单值属性。`port` 冒号后只写当前实体直接声明的一个属性，每级跳跃单独声明。复合关联的每个锚点均从同一主实体出发，禁止锚点循环。单表更新和集合更新不支持跨跳跃写入。多表更新单值导航时，逐级核对可写性。

开发版 Core 8.10.0 可用 `Condition.Expression.Parse` 一次解析查询模板，再用 `Bind(Zongsoft.Collections.Parameters)` 重复绑定。核对 `Terms` 的字段和参数引用，在解析阶段选择忽略行为。聚合名使用标识符。直接比较时核对左右空参数，`=`、`!=` 将空值置于右侧。参数全部被忽略时结果可为空，授权条件独立施加。`Criteria.Transform` 继续处理条件模型及键值语法。后台任务用 `ToString("X")` 或框架 JSON 保存绑定结果，保留单项 AND、OR 分组。区分逻辑非 `!Enabled` 和按位取反 `~Flags`，旧代码用 `~Operand` 表示逻辑非时改用 `!Operand`。`BETWEEN (100~500)` 中的 `~` 只分隔边界。查询和更新时按字段、常量及 `CAST` 判断类型，`&`、`|` 对布尔值执行逻辑运算，对整数执行按位运算，禁止混用两种类型。用 `+` 拼接字符串。ClickHouse 用位运算函数，Influx 驱动不支持按位取反，SQLite 驱动不支持 `^`。TDengine 的 `~` 和 `^` 要求服务端 3.4.5.0 或更高版本。TDengine 测试镜像为 `tdengine/tsdb:3.4.4.2`，逻辑非只用于谓词，筛选布尔字段可用 `Enabled = false`。`Operand.Count()` 和 `Operand.Count("*")` 均写为 `#COUNT(*)`，普通筛选中可用 `#COUNT(* WHERE Enabled = true)` 限定独立计数范围。`#COUNT(Details.* WHERE Canceled = false)` 统计每条主记录的未取消明细，空字段不影响行数。用 `Operand.AggregateOperand.HasWildcard` 区分通配符行计数和字段聚合。行计数忽略 `DISTINCT`，去重计数须指定字段。独立聚合和分组投影的 `DataAggregate.HasWildcard` 识别空名称、`*` 和一层直接导航的 `Details.*`。非计数聚合必须指定字段。`CountAsync<Sale>("Details.*", criteria)` 统计筛选后主记录匹配的所有明细，`Grouping.Group("StoreId").Count("Details.*")` 分组输出 `DetailsCount`。核对复合关联键、主从约束、无匹配补零及多个导航计数时主表合计值不变。用 `DataAggregate.Sum("Details.Amount")` 和 `Grouping.Group("StoreId").Average("Details.Price")` 聚合一层直接集合导航的字段。平均和去重按最终业务分组计算，`Count("Details.Price")` 仅计非空价格。多导航分开汇总，核对可空分组键、分组别名筛选、分页总数与当页结果。`SELECT DISTINCT` 的分页总数按完整投影去重。核对 SQL Server 整数平均值的小数部分、ClickHouse 空值与零值的区分，以及 `CAST(#COUNT(Details.*) AS Int32)` 的标量子查询。`HAVING` 中的 `#COUNT(*)` 只统计当前组，不接受关联路径或内部筛选。Data 8.5.0 的关联聚合限一层，验证关联键、约束、聚合自身过滤和驱动生成的查询。参见[条件与操作元](https://github.com/Zongsoft/documentation/blob/main/zh/framework/data/conditions-and-operands.md)。

开发版 `Zongsoft.Data.ClickHouse` 3.4.0 配套 Data 8.5.0 和 `ClickHouse.Driver` 1.7.0。先确认相关子查询可用，再查无匹配的导航计数是否为零、空分组键能否回连、样本不足的方差是否为空。`Paging.Page` 分开取总数和当页，需使用稳定排序，写入并发时两次读取可能不一致。仅取片段用 `Paging.Limit`。窗口函数和数组筛选用 `driver="ClickHouse"` 的只读脚本，按 `{cities:Array(String)}` 绑定 `string[]` 输入，使用单结果集。长参数默认通过 HTTP 表单提交，排查代理时核对 `UseFormDataParameters`。参见 [ClickHouse 查询](https://github.com/Zongsoft/documentation/blob/main/zh/framework/data/drivers/clickhouse.md)。

## 映射与投影重现

复制 [assets](assets/Catalog.csproj) 整个目录到临时位置，使用 .NET 11 SDK 和 nuget.org，从副本根目录执行。

```sh
dotnet run --project Catalog.csproj
```

仅在随附示例中，[程序](assets/Program.cs) 在单独进程加载 [Catalog.mapping](assets/Catalog.mapping)，解析 `Catalog.Product` 的 Schema，预期输出 `ProductId,Name`。若业务只请求名称，则应按实际名称字段断言单字段投影。示例固定使用 Core 8.7.0 和 Data 8.2.0，静态映射写法只适用于该示例的包版本。正式插件由宿主装配元数据和驱动。该示例编译了服务并实际解析投影，没有连接数据库。

1. 核对数据命名空间、container、entity、table、字段类型、空值和键顺序。`key/member` 引用同一实体的简单属性名，列别名和导航属性不能代替它。复合键逐项核对。涉及继承或分片映射时用实际加载器确认合并结果。
2. 把插件内的 [校验器](scripts/Validate.cs)、[对应的 XSD](references/schema.xsd) 及映射复制到项目外的临时目录，运行 `dotnet run -p:PublishAot=false --file Validate.cs -- schema.xsd Catalog.mapping`。若报 `schema-mismatch`，核对命名空间与数据映射 XSD。在副本中只把 key 中的 ProductId 改成 MissingId，追加 `--xsd-only` 通过，完整检查会报 `unknown-key`。`check-inherited-key` 需检查基实体。工具不比较真实 DDL。
3. [ProductService](assets/Products.cs) 通过 `DataServiceBase<Product>` 和 `SelectAsync` 传递条件、字段与取消令牌。服务消费方异步枚举结果。服务需由业务插件注册，校验访问器、连接名、驱动及授权器。站点编号从受信身份取得，在服务的验证或授权路径覆盖查询、写入、导入和其他可调用入口。单个 ListAsync 的条件不能保护继承的其他方法。参考 [Discussions 的业务模块](https://github.com/Zongsoft/discussions/tree/main/src)。
4. Schema 控制操作成员。`*` 选择简单成员，按已映射的导航显式写 `Owner{Id,Name}`。`*,!Cost` 排除 Cost。导航示例仅在模型有对应关系时成立。列表用明确允许的字段，不能用投影代替权限检查。分页与过滤另外传入。

在获准的隔离数据库上再查正常、无结果、跨租户、取消和写入失败路径。分别报告映射加载、投影解析、服务注册与数据库执行证据。
