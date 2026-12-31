---
name: sync-skills
description: "Maintain skill sources and marketplace metadata in Zongsoft/skills. 仅在维护本仓库的使用者技能、共享资源或市场时使用，其他项目的日常开发和提交无需触发。"
---

# 维护领域技能

1. 阅读本仓库的 AGENTS.md 和 sources.json，检查已有 Git 差异。跨仓库同步仅在用户明确要求时执行，单独报告受阻项，不影响任何仓库的本地检查或提交。
2. 直接编辑 `skills/<技能>/`，按模板填写与目录同名的 `name` 和独立的 `description`。所有技能随 `zongsoft` 插件分发，历史署名和外部资源按技能短名配置。用相对链接引用必需资源。新增资源按 `eng/resources.js` 白名单放入 assets、references 或 scripts。共享校验器只在 `shared/Validate.cs` 维护。
3. 首次检出或依赖变更后执行 `npm ci --ignore-scripts`。日常运行 `npm test`。用 `npm run sync` 按需查看分发差异。需要市场时运行 `npm run build`，检查插件清单、署名、市场索引和来源锁。保留根目录的许可证与版本号，准备发布或用户明确要求时再调整版本。
4. 按需维护 `tests/evaluations/<技能>.yaml`。离线评测、集成验收与候选验证分别按 [贡献说明](../../../CONTRIBUTING.zh-Hans.md) 和 [发布说明](../../../RELEASING.md) 启动。仅在用户明确要求时调用真实模型。未经授权不提交、推送或发布。
