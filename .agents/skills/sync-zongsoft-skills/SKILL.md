---
name: sync-zongsoft-skills
description: "Maintain the Zongsoft marketplace after API, configuration, tool or example changes. 维护本仓库的技能、共用资源与双语文档。For maintainers of this distribution only."
---

# 维护领域技能

1. 读本仓库 AGENTS.md 和 sources.json，记录已有 Git 差异。若涉及外部 API 或配置变化，再检查相关仓库规则和实际发布版本。
2. 按类型、命令、配置键和文件扩展名检索 skills、shared、tests 与中英文文档。直接编辑 `skills/<技能>/`，按模板在 SKILL.md 文件头写入与目录同名的 `name`，在 `metadata.plugin` 填写 sources.json 中的插件名。构建自动扫描并按归属分组，同一插件可以包含多个技能。构建后检查分发目录中的 `plugins/<插件>/skills/<技能>/`。共享校验器只在 `shared/Validate.cs` 维护。新增技能内资源按 `eng/resources.mjs` 白名单放入 assets、references 或 scripts，自动扫描，无需逐个登记。共用文件在各插件的 `shared` 映射中指定目标路径，构建时才复制到分发目录。无需在框架或工具仓库增设使用者技能。
3. 为必需资源写相对链接。更新示例、反例和 tests/evaluations/<技能>/eval.yaml，区分离线校验、回放与真实模型评测。按影响同步 documentation 的 zh/、en/、导航、术语及摘录。逐字摘录固定到公开提交和真实行号。文档变更在 documentation 运行 `npm test`，无变化说明依据。
4. 只在根目录维护 LICENSE 和 versions.json。核对 sources.json 中每个插件的名称和 `notice` 对应的原版权署名。插件描述按技能名顺序合并各 SKILL.md 文件头的 `description`，构建后核对插件清单和市场索引。日常开发保持版本号，准备发布或用户要求时再调整。初次检出执行 `npm ci --ignore-scripts`。运行 `npm run eval`、`npm run sync`、`npm run check` 和 `npm test`，用 `sync` 离线查看与上次预览的差异。只在构建产物中核对市场索引、来源锁和安装脚本读取的插件列表。按影响运行 `npm run accept`、`npm run installTest`、`npm run hosts`。按贡献说明核对公开 XSD 的固定引用。插件中的 `.codex-plugin/plugin.json`、许可、版本文件、共享脚本和 XSD 只在构建时写入。
5. 区分本地预览与已锁定的公开提交。汇报验证阶段和未覆盖范围。未经用户授权不提交、推送或发布。
