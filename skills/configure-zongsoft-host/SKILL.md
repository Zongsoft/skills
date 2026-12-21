---
name: configure-zongsoft-host
description: "Choose or diagnose Zongsoft terminal, daemon and Web hosts. Trace effective .option values, content roots, configuration overrides, site isolation, startup and OTLP. 配置仍是旧值、不同宿主结果不一致、站点串配置、环境导入失败。For XML authoring and key binding use build-zongsoft-app. For .deploy commands use deploy-zongsoft."
metadata:
  plugin: zongsoft-hosting
---

# 让同一业务模块在不同宿主运行

先核对应用解析的版本、宿主项目和启动参数、内容根、构建配置、输出路径、运行身份及选中站点。优先使用业务项目已有结构。以下入口可从公开 [hosting](https://github.com/Zongsoft/hosting) 对照，消费项目只需匹配的包和工具。

## 按症状选择检查入口

| 现象 | 首先比较 | 如何判断下一步 |
| --- | --- | --- |
| 首次调用报 MissingMethodException | 实际加载的程序集、还原结果和部署清单 | 见[依赖排查](references/assemblies.md)，先排除旧副本 |
