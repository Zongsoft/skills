---
name: framework-data
description: "Write and review Zongsoft.Data .mapping files, field constraints and keys. Diagnose DataServiceBase queries, Schema projections, SQL probing, command interception, tenant filters and transaction outcomes. 编写实体映射、核对字段约束、主键成员不存在、查询字段不对、脚本探查、命令拦截、跨站点数据、提交后能否重试。For missing assemblies in one host use $hosting. Excludes EF Core and .migration packaging."
---

# 从映射到查询

先比对项目实际解析的 Core、Data、驱动版本、模型及目标数据库 DDL。新项目用随附项目核对 API。已有项目保留其版本和服务扩展点。不要根据包名猜测服务已注册。

映射或字段问题直接检查下方示例。遇到提交失败、提交响应丢失、回滚、SQLite 写锁竞争与恢复、读取器占用或文件清理问题，再读[事务写入](references/transactions.md)。驱动或连接不可用时停在已验证的阶段。缺少校验资源时列出缺项，保留手工核对结果。

## 编写映射前先确认字段约束

1. 逐字段核对用户要求、模型和表结构。主键的非空约束只适用于键成员。样例中的长度、可空性和默认值不能直接套到业务字段上。
2. 需要补全示例时，**先在 XML 代码块前写一行假设**，列出缺少依据的字段、约束及本次采用的值。即使只要求一个 XML 代码块，也把说明放在块外。所有约束都有依据时省去这行。若用户只允许返回文件内容且关键约束无法确定，先澄清。
3. 再给出映射及所需的 Schema 投影。逐项对照假设和 XML。省略属性时说明所依赖的版本及默认行为。遇到冲突先查证，别把示例选择当成业务要求。

例如，随附样例选用了 `nullable="false"`。复用时可写“`Name` 的可空性未指定，示例暂按非空处理，请按实际表结构确认”。若实际选择了 `nullable="true"`，说明也应写“暂按允许空值处理”。

## 主键、投影与站点隔离

- `key/member.name` 使用逻辑属性名。物理列由 `property.field` 指定。例如 `<member name="OrderId" />` 对应 `<property name="OrderId" field="oid" type="uint" nullable="false" />`。写成 `name="oid"` 会找不到属性，写成 `alias="oid"` 则不符合数据映射 XSD。
- 投影问题优先给出 Schema 表达式。写 C# 时先确认接收者。随附的 [ProductService](assets/Products.cs) 继承 `DataServiceBase<Product>`，使用 `this.SelectAsync(criteria, "ProductId,Name", cancellation)`，调用方异步枚举。不要假定它提供同步 `Select`。另行限制可访问的行和可返回的字段。
- 服务端从受信身份取得站点。查询、更新、删除和 Upsert 匹配时，把站点条件与原条件做 AND。**匹配本站行后也不可把它改属其他站点**。在写入前拒绝异站 `SiteId`，或排除该字段并保留原归属。新增和导入逐行强制设置本站或拒绝冲突。核实继承方法和批量入口是否经过同一验证或授权路径。
- 回归时分别尝试覆盖异站记录、把本站记录改到异站、导入混合站点数据。断言两站归属和未授权行都没变化，并确认本站正常更新仍可执行。

## 区分实体字段和命令参数

- 随附 XSD 来自插件版本清单指定的 `Zongsoft.Data` 包。项目版本不同时，按还原结果选取该包的 `schemas/Zongsoft.Data.xsd`，再验证实际元数据。单凭 `MetadataFile.Load` 成功无法判断属性是否生效。
- Data 8.2.0、8.3.0 和 8.4.0 支持在实体的 `property` 上声明 `precision`、`scale` 和 `nullable`。不要把这三个属性复制到 `command/parameter`。这些版本的校验会拒绝它们，跳过校验时加载器会忽略它们。
- 对支持该契约的 Core 9.0.0 和 Data 9.0.0 开发版，先核对配套 XSD 和 `IDataCommandParameter`，再检查绑定后的精度、标度和空值约束。保留显式的 `0` 和 `false`。驱动是否兑现约束要单独验证。

## 核对实际执行的命令

先确认项目所用的 Zongsoft.Core 和 Zongsoft.Data 包已提供 `IDataInterceptor`。开发版可向 `accessor.Interceptors` 登记实例，或向 `/Workbench/Data/Interceptors` 挂载全局组件。共享访问器上的登记影响并发请求。全局先进入，访问器后进入，结束时逆序通知。两处登记同一个实例只调用一次。通过 `context.Context` 关联一次操作的命令，把单条命令的状态放在 `context.Parameters`。

- 在 `OnExecutingAsync` 中登记同步 `context.OnReady(...)`，核对驱动收到的命令文本与绑定值。仅记录必要且已脱敏的信息。
- 在 `OnFetchingAsync` 调用 `await context.Reader.GetFieldsAsync(cancellation)` 取得当前字段。会话读取器使用驱动的列转换方法，保留顺序和重名列，结果不回写 Procedure，勿移动或关闭读取器。零行仍可有列。延迟查询须实际枚举并释放，提前退出时检查 `Statistics.IsExhausted`。耗时可分别看 `Statistics.Duration.Execution` 和 `Fetching`。
- 命令成功后仍要核实事务结果。检查日志回调自身的故障，回调抛错会影响调用方。

## 判断可以验证的范围

先从业务实体、映射和调用方确认查询条件、预期投影及返回契约。缺少这些信息时列出待确认项，不要把文件名当成实体名，也不要将示例字段当成用户的验收要求。

没有测试数据库时，分别记录映射解析、服务编译、Schema 投影和服务注册的证据。映射能解析、服务能编译仍然不能证明实际查询正确。只有具备获准的隔离数据库后，才能结合实际 DDL、驱动、SQL 执行和预期结果验证过滤、权限与分页。

如果用户提供了带测试容器的框架源码，并授权运行本地数据库，先确认同名 Pod 和端口未被占用，再按对应驱动说明运行 `*-pod.start.cmd`。带容器的驱动通过启动脚本完成建库和就绪检查。检查 `ZONGSOFT_<驱动目录名大写>_TEST_CONNECTION_STRING` 是否覆盖了本地连接，确认只指向可丢弃的测试库。设置 `ZONGSOFT_DATA_TESTS=1` 后按目标框架分别运行用例，用 `*-pod.stop.cmd` 移除本次创建的 Pod。驱动用例通过后，仍需用业务映射核对实际查询。

使用开发版 `Zongsoft.Data` 9.0.0 时，由宿主按配置解析连接设置驱动和数据驱动，向仓储传入命名访问器 `IDataAccessor`。文件目录与开库限制留在宿主配置入口。切换驱动时核实实际来源、表和视图、排序规则、事务隔离及更新行数的含义。

开发版 Core 9.0.0 与 Data 9.0.0 使用实例映射。先看 `schema.name` 选择哪套映射，再看 `container.name` 确定实体与命令的命名空间。访问器按显式 `DataAccessOptions.Mapping`、逻辑同名映射、所属集合默认映射的顺序选择。用 `accessor.Mapping` 核对实体和命令，用 `accessor.Schema` 解析投影。指定名称时先判空，`Mapping.Get(name)` 和 `LoaderCollection.GetMapping(name)` 不替未知名称选默认映射。分库时使用 `TryGetAccessor` 严格匹配连接组。独立读取可用 `new Mapping.LoaderCollection(new MetadataFileLoader(directory))`，首次查找时装配全部来源。属性不能跨映射复用。用 `GetTarget()` 查找导航的最终实体，核对锚点、字典与模型填充、单值导航补键是否一致。`Foreign` 指向直接关联的实体，约束字段须是对应主表或从表的单值属性。`port` 冒号后只写当前实体直接声明的一个属性，每级跳跃单独声明。复合关联的每个锚点均从同一主实体出发，禁止锚点循环。单表更新和集合更新不支持跨跳跃写入。多表更新单值导航时，逐级核对可写性。

同一模块的实体和关联优先放在同一份映射中。先用实体投影、关联、条件更新和批量写入表达操作。并发写入把键和预期版本放在同一更新条件中，检查影响行数。跨表读取要求同一时点时，核对实际生成的语句数和隔离级别。使用视图时检查筛选条件能否利用各基表的索引。只有实体操作无法表达所需语义时才考虑命名命令，逐个验证目标驱动脚本和缺少脚本时的行为。

开发版 Core 9.0.0 可用 `Condition.Expression.Parse` 一次解析查询模板，再用 `Bind(Zongsoft.Collections.Parameters)` 重复绑定。核对 `Terms` 的字段和参数引用，在解析阶段选择忽略行为。聚合名使用标识符。直接比较时核对左右空参数，`=`、`!=` 将空值置于右侧。参数全部被忽略时结果可为空，授权条件独立施加。`Criteria.Transform` 继续处理条件模型及键值语法。后台任务用 `ToString("X")` 或框架 JSON 保存绑定结果，保留单项 AND、OR 分组。区分逻辑非 `!Enabled` 和按位取反 `~Flags`，旧代码用 `~Operand` 表示逻辑非时改用 `!Operand`。`BETWEEN (100~500)` 中的 `~` 只分隔边界。查询和更新时按字段、常量及 `CAST` 判断类型，`&`、`|` 对布尔值执行逻辑运算，对整数执行按位运算，禁止混用两种类型。用 `+` 拼接字符串。ClickHouse 用位运算函数，Influx 驱动不支持按位取反，SQLite 驱动不支持 `^`。TDengine 的 `~` 和 `^` 要求服务端 3.4.5.0 或更高版本。TDengine 测试镜像为 `tdengine/tsdb:3.4.4.2`，逻辑非只用于谓词，筛选布尔字段可用 `Enabled = false`。`Operand.Count()` 和 `Operand.Count("*")` 均写为 `#COUNT(*)`，普通筛选中可用 `#COUNT(* WHERE Enabled = true)` 限定独立计数范围。`#COUNT(Details.* WHERE Canceled = false)` 统计每条主记录的未取消明细，空字段不影响行数。用 `Operand.AggregateOperand.HasWildcard` 区分通配符行计数和字段聚合。行计数忽略 `DISTINCT`，去重计数须指定字段。独立聚合和分组投影的 `DataAggregate.HasWildcard` 识别空名称、`*` 和一层直接导航的 `Details.*`。非计数聚合必须指定字段。`CountAsync<Sale>("Details.*", criteria)` 统计筛选后主记录匹配的所有明细，`Grouping.Group("StoreId").Count("Details.*")` 分组输出 `DetailsCount`。核对复合关联键、主从约束、无匹配补零及多个导航计数时主表合计值不变。用 `DataAggregate.Sum("Details.Amount")` 和 `Grouping.Group("StoreId").Average("Details.Price")` 聚合一层直接集合导航的字段。平均和去重按最终业务分组计算，`Count("Details.Price")` 仅计非空价格。多导航分开汇总，核对可空分组键、分组别名筛选、分页总数与当页结果。`SELECT DISTINCT` 的分页总数按完整投影去重。核对 SQL Server 整数平均值的小数部分、ClickHouse 空值与零值的区分，以及 `CAST(#COUNT(Details.*) AS Int32)` 的标量子查询。`HAVING` 中的 `#COUNT(*)` 只统计当前组，不接受关联路径或内部筛选。Data 9.0.0 的关联聚合限一层，验证关联键、约束、聚合自身过滤和驱动生成的查询。参见[条件与操作元](https://github.com/Zongsoft/documentation/blob/main/zh/framework/data/conditions-and-operands.md)。

使用配套 Data 9.0.0 的开发版驱动时，核对宿主与插件实际加载的底层库。Npgsql 11.0.0 不支持 `Multiplexing`，.NET 10 宿主还须满足日志和依赖注入抽象包 11.0.0 的最低要求。SqlClient 8.0.0 的连接池等待和登录共用超时。DuckDB 2.0.1 访问缺失表会使事务失效，确认回滚后再重试。SQLite 检查目标架构的 `e_sqlite3` 仅由 `SQLite` 3.55.0 提供。

开发版 `Zongsoft.Data.ClickHouse` 3.4.0 配套 Data 9.0.0 和 `ClickHouse.Driver` 1.7.0。先确认相关子查询可用，再查无匹配的导航计数是否为零、空分组键能否回连、样本不足的方差是否为空。`Paging.Page` 分开取总数和当页，需使用稳定排序，写入并发时两次读取可能不一致。仅取片段用 `Paging.Limit`。窗口函数和数组筛选用 `driver="ClickHouse"` 的只读脚本，按 `{cities:Array(String)}` 绑定 `string[]` 输入，使用单结果集。长参数默认通过 HTTP 表单提交，排查代理时核对 `UseFormDataParameters`。参见 [ClickHouse 查询](https://github.com/Zongsoft/documentation/blob/main/zh/framework/data/drivers/clickhouse.md)。

需要浏览映射或检查脚本模式时，先核对实际构建是否包含 `IDataAccessor.Explorer`。开发版 Core 9.0.0、Data 9.0.0 与配套驱动提供此契约。用 GetTablaturesAsync 和 GetProceduresAsync 列出逻辑对象。命名命令完整声明参数，按名称读取时由驱动补充首个结果集。每个已配置驱动在 Probers 中均有一个探查器。按方言完整声明动态脚本参数，核对名称、别名和顺序。ProbeAsync 仅使用声明和原生元数据，不执行脚本。确认只读时用 ProbeAsync(DataCommandMutability.None, script, parameters, cancellation)。Procedure.Mutability 保留声明，null 表示未知。Script(prober.Driver, script, procedure) 要求变化性已知，未知时抛出 ArgumentException。明确变化性后也可用 Script(prober.Driver, mutability, script, procedure.Parameters)。Result 为 null 表示未知，空集合表示没有表格结果。检查参数别名、字段重名及默认值。普通和严格绑定均优先使用声明类型，只有未声明和普通 DataType.Object 才按非空实参推断。Strict 还校验名称、方向、长度和空值限制，并按声明转换标量。检查批量写入和关联写入的目标字段类型，避免把实体默认长度当作输入大小限制。MySQL、ClickHouse、Influx 和 TDengine 保留声明和变化性，Result 为 null。MySQL 文本命令不能混用命名参数与裸问号，命令构建只检查声明，调用方须核对实际占位符。

使用 Core 9.0.0 开发版验证封闭泛型模型的 JSON 往返时，同时核对 `ModelDescriptor.Type` 和成员的 `Type`。`TypeAlias` 用 `+` 连接嵌套类型，每层只列本层声明的实参。保留模型及每个实参各自的程序集后缀。

核对复合主键时，按 XML 的 key/member 或 SetKey 声明顺序检查数据服务的键值绑定，名称忽略大小写。分文件定义分别校验后合并。IDataEntity.SetKey 每次替换完整主键，空参清除，忽略无效成员。已绑定映射的实体不能把属性转给其他实体。实体属性的 IsPrimaryKey 只读，删除属性后即使重登同名属性也需重新声明主键。Core 9.0.0 开发版通过 [Model(Key = [nameof(Store), nameof(Id)])] 按逻辑名声明主键，键成员不可空且可排序。手工给 ModelDescriptor.Key 赋值时使用 Properties 中的单值属性实例，只更新成员和顺序。模型属性 IsPrimaryKey 只读。ToEntity、ToTablature 和 JSON 的名称数组保持主键顺序。服务描述器优先采用映射主键，模型缺少任一键成员时返回空主键，无映射时保留类型声明。合并同一实体的映射定义时，保留原有主键顺序并追加新成员。ToTablature 采用继承链中最近声明的成员并引用最终字段。模型跳跃关联须有可解析的目标。命名命令探查和执行优先匹配默认驱动，否则按脚本登记顺序匹配已配置驱动。选定驱动没有探查能力时返回映射参数和未知结果。没有参数的脚本可用 ProbeAsync(mutability, script, cancellation)。DataType.Get(typeof(byte[])) 对应 Binary，byte[][] 为二进制值数组。

核对脚本探查结果时，用同一驱动完成登记和绑定。位置参数按声明顺序匹配。动态探查可补充 Object 的具体类型及相容类型未指定的长度、精度、标度和可空性。检查显式 0、false 和空默认值，避免覆盖调用方声明。命名映射应自行提供准确的 Alias，SQLite 和 Influx 的物理名称区分大小写。PostgreSQL 使用传入的完整参数声明获取结果字段，保留数组和原生类型。SQL Server 参数推断失败时提供声明，只有结果无法静态确定时才接受 Result 为 null。DuckDB 原生结果列类型无效时保留参数并返回未知结果。ClickHouse 参数的长度、精度和标度由定义者声明。TDengine 只读文本查询用 None 声明变化性。不要扫描或改写 SQL 猜测参数，也不要执行脚本取样。需要真实结果字段时，在获准执行的查询中使用 `OnFetchingAsync`。

## 映射与投影重现

复制 [assets](assets/Catalog.csproj) 整个目录到临时位置，使用 .NET 11 SDK 和 nuget.org，从副本根目录执行。

```sh
dotnet run --project Catalog.csproj
```

仅在随附示例中，[程序](assets/Program.cs) 在单独进程加载 [Catalog.mapping](assets/Catalog.mapping)，解析 `Catalog.Product` 的 Schema，预期输出 `ProductId,Name`。若业务只请求名称，则应按实际名称字段断言单字段投影。示例的包版本见 [Catalog.csproj](assets/Catalog.csproj)，使用开发版 Core 和 Data 9.0.0 时，创建独立的 `var mapping = new Mapping();`，把实体加入 `mapping.Entities`，再用 `new SchemaParser(mapping)` 解析投影。数据服务和操作上下文通过 `Accessor` 取得访问器。正式插件由宿主装配元数据和驱动。该示例编译了服务并实际解析投影，没有连接数据库。

1. 对照随附的[实体定义和映射审查清单](references/data.md)检查命名空间、字段和主键。复合键逐项核对成员名，避免误用列别名或导航属性。涉及继承或分片映射时用实际加载器确认合并结果。
2. 把插件内的 [校验器](scripts/Validate.cs)、[对应的 XSD](references/schema.xsd) 及映射复制到项目外的临时目录，运行 `dotnet run -p:PublishAot=false --file Validate.cs -- schema.xsd Catalog.mapping`。若报 `schema-mismatch`，核对命名空间与数据映射 XSD。在副本中只把 key 中的 ProductId 改成 MissingId，追加 `--xsd-only` 通过，完整检查会报 `unknown-key`。`check-inherited-key` 需检查基实体。工具不比较真实 DDL。
3. [ProductService](assets/Products.cs) 通过 `DataServiceBase<Product>` 和 `SelectAsync` 传递条件、字段与取消令牌。服务消费方异步枚举结果。服务需由业务插件注册，校验访问器、连接名、驱动及授权器。单个 `ListAsync` 的条件不能保护继承的其他方法。参考 [Discussions 的业务模块](https://github.com/Zongsoft/discussions/tree/main/src)。
4. 按[Schema 表达式语法](references/data.md)核对投影。存在相应字段和导航时，分别用 `*,!Cost` 和 `Owner{Id,Name}` 核对排除项和嵌套成员。列表用明确允许的字段，不能用投影代替权限检查。分页与过滤另外传入。

在获准的隔离数据库上再查正常、无结果、跨租户、取消和写入失败路径。分别报告映射加载、投影解析、服务注册与数据库执行证据。
