---
name: model-zongsoft-data
description: "Diagnose Zongsoft.Data .mapping keys, DataServiceBase queries, Schema projections, tenant filters and transaction outcomes. 主键成员不存在、查询字段不对、跨站点数据、提交后能否重试。For missing assemblies in one host use configure-zongsoft-host. Excludes EF Core and .migration packaging."
metadata:
  plugin: zongsoft-data
---

# 从映射到查询

先比对项目实际解析的 Core、Data、驱动版本、模型及目标数据库 DDL。已有项目保留其版本和服务扩展点。不要根据包名猜测服务已注册。

遇到提交失败、回滚、读取器占用或文件清理问题，再读[事务写入](references/transactions.md)。驱动或连接不可用时停在已验证的阶段。缺少校验资源时列出缺项，保留手工核对结果。
