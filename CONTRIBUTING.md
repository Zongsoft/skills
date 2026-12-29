# Contribute a skill

[简体中文](CONTRIBUTING.zh-Hans.md) · [User guide](README.md) · [Release process](RELEASING.md)

## Where to edit

Check out this repository, read [AGENTS.md](AGENTS.md) and inspect Git status. Follow the [plugin table](README.md) to the SKILL.md for your task. Edit the skill sources directly. Framework and tool maintainers keep their own development instructions in their repositories.

| Location | Purpose |
| --- | --- |
| `skills/<skill>/` | Skill instructions, assets and references |
| [shared/Validate.cs](shared/Validate.cs) | Shared XML validator for manifests and data mappings |
| [LICENSE](LICENSE) | MIT terms shared by all skills |
| [sources.json](sources.json) | Plugins, copyright notices, shared resources, public XSD paths, revision and hashes |
| [versions.json](versions.json) | Plugin release and sample package and tool versions |
| [.agents/skills](.agents/skills/sync-zongsoft-skills/SKILL.md) | Repository maintenance workflow, separate from distributed skills |
| [eng](eng/) · [tests](tests/) | Build, installation, acceptance and regression checks |

Start with the [template](templates/SKILL.md.in). Give the skill a distinct purpose, an executable example and a realistic failure. Set `name` to the skill directory name and `metadata.plugin` to an existing plugin name from `sources.json`. Maintain `description` only in the `SKILL.md` front matter. Field order is flexible. Use 25 to 1,024 characters describing concrete triggers and boundaries. Avoid XML tags. Double quotes and YAML folded strings with `>-` are supported. Keep the body below 500 lines and provide instructions and checks after the title. For example, add `skills/inspect-orders/SKILL.md` with this header and a Markdown heading after a blank line.

```yaml
---
name: inspect-orders
description: "Inspect order mappings and validate their primary keys. 检查订单映射与主键。"
metadata:
  plugin: zongsoft-data
---
```

The build groups skills by `metadata.plugin` and joins their descriptions in skill name order for the plugin manifest and marketplace index. Each skill receives the plugin’s license, shared resources and schema when configured. Each `shared` entry maps a destination inside the skill to a repository-relative source.

## Automatic file discovery

Every skill requires a root `SKILL.md`. Add files in the directories below without editing `sources.json`. The build scans skills recursively using the [allowlist](eng/resources.mjs) and preserves relative paths.

| Directory | Allowed files |
| --- | --- |
| `assets/` | `.cs`, `.csproj`, `.plugin`, `.option`, `.mapping`, `.deploy`, `.migration`, `.sql`, `.ini`, `.template`, `.txt`, `.md` and sanitized environment examples such as `.env.example` and `test-local.env.example` |
| `references/` | `.md` and `.txt` |
| `scripts/` | `.cs` |

For example, add `references/setup.md` to a skill and run `npm run sync` to review the pending destination. The scanner skips other file types, live environment files, hidden directories and build caches such as `bin/` and `obj/`. Symbolic links, detected sensitive content and collisions with shared resources fail validation. Keep only public material in these directories, use relative or public links and retain attribution. Release builds verify that every included source belongs to the pinned Git commit.

## Local checks

Use Node.js 24+, Git, .NET 11 SDK and PowerShell 7. Install the development dependencies after checkout or a lockfile change. Only authoring and build tools need the YAML parser.

```sh
npm ci --ignore-scripts
npm run sync
npm run check
npm run eval
npm test
npm run build
```

`sync` lists differences between current inputs and the last preview build. Before the first build, it lists all expected outputs. `check` validates sources, declarations and resource references. Link required resources, including generated schemas and scripts, relative to the referring Markdown file. Inline code paths starting with `assets/`, `scripts/` or `references/` resolve from the skill root.

Provide at least five distinct capabilities plus off-target prompts in `tests/evaluations/<skill>/eval.yaml`. Run `npm run eval` to check [evaluation plans](tests/evaluations.md) offline. Regression tests replay scoring examples. Run `npm run eval -- run MODEL` only when you intend to use your signed-in Codex account and its quota. It stages skills in temporary repositories and leaves your installed plugins alone. Use `npm run eval -- resume FILENAME` to resume an interrupted run from the file name in `artifacts/`.

Preview the selected cases with `npm run eval -- --focus`. Replay historical answers offline with `npm run eval -- score artifacts/evaluation-123.json --original`. Use `npm run eval -- run MODEL --focus` for new and disputed cases only. Keep the same selection when resuming or scoring. For blind review, `npm run eval:review -- evaluation-456.json JUDGE_MODEL` uses additional Codex quota. `npm run eval:verify -- evaluation-456.json` tests restricted snippets in temporary .NET projects without model calls. Combine the checks with `npm run eval:results -- evaluation-456.json`. These commands default to one focus round. For other runs, repeat the same `--all`, `--original` or `--cases` selection and `--repeat` count.

Only the build writes `.agents/plugins/marketplace.json` and `sources.lock.json` under `artifacts/build/` or `artifacts/release/`. Marketplace paths are relative to the distribution root. The lock records sources and hashes, including the marketplace index and installer. Commit only source files and leave generated files in `artifacts/`.

The build scans immediate skill directories under `skills/`. Adding a skill to an existing plugin requires no edit to `sources.json`. Each registered plugin must have at least one skill. The build places the discovered files in `plugins/<plugin>/skills/<skill>/` and records the source and destination paths in the lock. Use the current version in `versions.json` for local development and update it when preparing a release. The build writes each plugin manifest to `.codex-plugin/plugin.json` inside the distribution. After updating these fields, run `npm run sync` and `npm run build` before testing installation from `artifacts/build`.

Maintain `LICENSE` and `versions.json` at the repository root. The build copies the version file to each plugin root. It uses each plugin's `notice` key in `sources.json` to select the original copyright line from `notices` and writes it with the shared MIT terms to the skill's `LICENSE`. When adding a skill, verify the attribution and reuse or register its notice.

`build`, `test`, `accept` and `installTest` build the marketplace. Each build downloads the two XSDs from GitHub at the pinned revision and checks their SHA-256 hashes before writing the schemas and shared scripts to the output. Both `zongsoft` and `zongsoft-data` ship with their own `scripts/Validate.cs`. A failed download or mismatch stops the build. Install from `artifacts/build` or a reviewed Git marketplace. The installer reads available plugins from the selected marketplace index and checks all names supplied with `-Plugin` before installing any plugin.

- `npm run accept` runs the [business tasks](tests/evaluations.md) with temporary package caches and nuget.org. Archive checks require tar.
- `npm run installTest` uses the Codex CLI and a temporary Git marketplace to test installation and upgrade. It also checks both installed schemas with .NET 11 and NuGet sources disabled.
- `npm run hosts` fetches a pinned public revision into a temporary directory and builds the three reference hosts.
- `npm run lock` checks the pinned schemas online and reports pending changes. Use `npm run schemas` to refresh framework formats, then review revision and hash changes in `sources.json`. The next build generates the new lock.

For API, configuration, command or example changes, check affected skills and both documentation spaces. Update navigation, terminology and verbatim excerpt pins as needed. Preserve GitBook identifiers and run `npm test` in documentation after changes.
