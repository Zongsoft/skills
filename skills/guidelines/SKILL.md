---
name: guidelines
description: "Zongsoft ZS2005 嵌套 if 缺花括号、最小修复、仅返回 C# 方法体或代码块时也使用。Fix Zongsoft.CodeAnalysis ZS and ZSS diagnostics, including ZS2003 spacing, ZS1301, ZS1304 resource accessors and ZS2004. Review strict builds and IDE0049. Excludes unrelated compiler errors, general formatting and runtime failures."
---

# 按诊断修正 C# 代码

读取项目及上层 Directory.Build.props、Directory.Packages.props、.editorconfig 和实际分析器版本。集中管理项目将版本写在 PackageVersion，项目引用用 `PrivateAssets="all"`。构建可能按 `ZongsoftGuidelinesSynchronization` 同步编辑器配置，先检查目标和本地修改。使用支持当前分析器的编译器，保留业务项目的目标框架。

1. 已有项目先看诊断编号、作用范围与当前差异。按[诊断规则及代码示例](references/diagnostics.md)核对触发条件、例外与修复范围。代码已符合规则时保留原样。
2. 需要重现时使用下方临时项目。缺少示例或分析器时标明未重现，保留原始诊断。
3. 在目标项目复验，分别报告编译结果和样式结果。还原失败时说明阻碍，不能据此认定已修复。

## 修复嵌套 if

当外层 `if` 的语句体直接嵌套另一个 `if`，而内层只有一条 `return` 时，ZS2005 最小修复只加一对花括号，包住外层 `if` 的语句体。保留内层单句、`else` 的归属和原有条件。输出前数一下新增的块，内层也加块就超出了修复范围。若后面还有同层语句，按 ZS2003 留空行。重新严格编译并复验各分支。按项目的 `.editorconfig` 缩进。随附严格项目每层用一个真实 Tab 字符，四个空格会触发 IDE0055。只返回方法体时从第 1 列开始，内层 `if` 前一个 Tab，内层 `return` 前两个 Tab。保留右花括号后的空行，不要输出转义文本 `\t`。

```csharp
if(active)
{
	if(amount > 0)
		return amount;
}

return 0;
```

反例是让末尾的 `return` 紧贴右花括号，严格构建会报告 ZS2003。不要给同一结构的 `else` 套用独立语句的分隔规则。需要说明复验方法时，给出下列严格构建命令，并验证各分支的行为。

## 恢复资源访问器

遇到 ZS1304 且缺少生成属性，先核对默认 `.resx` 的键、命名空间和项目原有生成方式。仅补本地化文件可能不会生成属性。使用 `ResXFileCodeGenerator` 的项目可在 Visual Studio 对默认资源文件执行 **Run Custom Tool**，再核对生成的实际属性名和类型。将常量键查询替换为该属性，保留真正的动态键查询。不要手改 `.Designer.cs`，也不要假定普通编译一定会重新生成访问器。

## 重现嵌套控制语句诊断

将 [示例项目](assets/Example.csproj) 和 [示例代码](assets/Example.cs) 复制到临时目录。示例使用 .NET 11 和 nuget.org。进入副本执行。

```sh
dotnet restore Example.csproj
dotnet msbuild Example.csproj -target:PrepareForBuild
dotnet build Example.csproj -p:ZongsoftCodeStyleStrict=true
dotnet format style Example.csproj --no-restore --verify-no-changes --diagnostics IDE0049
```

示例启用了编辑器配置同步。首次在空目录构建时先执行 PrepareForBuild，让下一次项目求值能加载生成的 .editorconfig，避免 IDE0055。将外层 `if(enabled)` 的花括号去掉，使其直接包住另一个 if。严格构建应报 ZS2005。只恢复外层块并重新运行两条命令。IDE0049 需单独检查。业务代码按受影响项目和全部适用 TFM 复验。

- 从首个诊断定位到规则和调用点。涉及异常文案时保留异常类型、参数与占位符，优先复用现有资源。修改资源后核对生成属性，勿手改生成文件。未收录的诊断再查[完整规则表](https://github.com/Zongsoft/Guidelines/blob/main/RULES.zh-Hans.md)。不要通过调低级别、项目级禁用或改生成代码消除告警。
- 实例成员限定和格式问题按[IDE0009、IDE0055 及 ZSS 例外](references/diagnostics.md)复核。遵循项目的 .editorconfig，保留合法普通 using 与外部签名。避免 using 别名，自动修复仅限任务涉及的文件。
- 按 [开发规范](https://github.com/Zongsoft/Guidelines/blob/main/zongsoft.csharp.guidelines.md) 人工复核取消、资源所有权、可见性及契约。说明版本、修改位置、已运行检查和剩余问题。
