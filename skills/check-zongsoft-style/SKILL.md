---
name: check-zongsoft-style
description: "Fix Zongsoft.CodeAnalysis ZS and ZSS diagnostics such as ZS2005, ZS1301 and ZS2004. Review Zongsoft C# style, strict builds and IDE0049. 嵌套 if 缺花括号、异常文案、代码规范检查。Excludes unrelated compiler errors, general formatting and runtime failures."
metadata:
  plugin: zongsoft-guidelines
---

# 按诊断修正 C# 代码

读取项目及上层 Directory.Build.props、Directory.Packages.props、.editorconfig 和实际分析器版本。集中管理项目将版本写在 PackageVersion，项目引用用 `PrivateAssets="all"`。构建可能按 `ZongsoftGuidelinesSynchronization` 同步编辑器配置，先检查目标和本地修改。使用支持当前分析器的编译器，保留业务项目的目标框架。

1. 已有项目先看诊断编号、作用范围与当前差异。按[诊断速查](references/diagnostics.md)选择最小改动。代码已符合规则时保留原样。
2. 需要重现时使用下方临时项目。缺少示例或分析器时标明未重现，保留原始诊断。
3. 在目标项目复验，分别报告编译结果和样式结果。还原失败时说明阻碍，不能据此认定已修复。

## 重现嵌套控制语句诊断

将 [示例项目](assets/Example.csproj) 和 [示例代码](assets/Example.cs) 复制到临时目录。示例使用 .NET 11 和 nuget.org。进入副本执行。

```sh
dotnet restore Example.csproj
dotnet msbuild Example.csproj -target:PrepareForBuild
dotnet build Example.csproj -p:ZongsoftCodeStyleStrict=true
dotnet format style Example.csproj --no-restore --verify-no-changes --diagnostics IDE0049
```

示例启用了编辑器配置同步。首次在空目录构建时先执行 PrepareForBuild，让下一次项目求值能加载生成的 .editorconfig，避免 IDE0055。将外层 `if(enabled)` 的花括号去掉，使其直接包住另一个 if。严格构建应报 ZS2005。只恢复外层块并重新运行两条命令。IDE0049 需单独检查。业务代码按受影响项目和全部适用 TFM 复验。

- 从首个诊断定位到规则和调用点。按 [规则表](https://github.com/Zongsoft/Guidelines/blob/main/RULES.zh-Hans.md) 核对匹配版本、例外和修复范围。不要通过调低级别、项目级禁用或改生成代码消除告警。
- Tab 和 CRLF，文件范围命名空间，避免 using 别名。实例成员用 `this.`，私有字段直接访问。保留既有编码、合法普通 using 与外部签名。自动修复仅限任务涉及的文件，检查差异。
- 按 [开发规范](https://github.com/Zongsoft/Guidelines/blob/main/zongsoft.csharp.guidelines.md) 人工复核取消、资源所有权、可见性及契约。说明版本、修改位置、已运行检查和剩余问题。
