# Contribute a skill

[简体中文](CONTRIBUTING.zh-Hans.md) · [User guide](README.md) · [Release process](RELEASING.md)

## Where to edit

Read [AGENTS.md](AGENTS.md) and check Git status. Use the [skill table](README.md) to open the relevant `SKILL.md`. Only this checkout is needed. Upstream repositories keep their own contributor instructions.

| Location | Purpose |
| --- | --- |
| `skills/<skill>/` | Skill instructions, assets and references |
| [shared/Validate.cs](shared/Validate.cs) | Shared XML validator for manifests and data mappings |
| [LICENSE](LICENSE) | MIT terms shared by all skills |
| [sources.json](sources.json) | Marketplace name, plugin summary, per-skill notices and pinned public resources |
| [versions.json](versions.json) | Plugin release and sample package and tool versions |
| [.agents/skills](.agents/skills/sync-skills/SKILL.md) | Repository maintenance workflow, separate from distributed skills |
| [eng/build.js](eng/build.js) | npm command entry point, marketplace assembly, source lock and release checks |
| [eng/resources.js](eng/resources.js) | Skill discovery, resource allowlist, link checks and pinned upstream downloads |
| [tests](tests/) | Regression tests, acceptance, installation and upgrade tests, temporary environments |
| [tests/evaluations](tests/evaluations/README.md) | Skill scenarios, evaluation runner and scoring rules |

Start with the [template](skills/SKILL.md.in). Match `name` to the directory. Give the skill a distinct purpose, an executable example and a realistic failure. Describe when to use it in 25 to 1,024 characters, including any expanded skill names. Avoid XML tags. Quoted and folded YAML strings are supported. Keep the body below 500 lines, with a title followed by instructions and checks. For example, `skills/orders-inspect/SKILL.md` could start with this header.

```yaml
---
name: orders-inspect
description: "Inspect order mappings and validate their primary keys. 检查订单映射与主键。"
---
```

Use a short name of up to 55 characters without the `zongsoft-` prefix. Put the domain first, as in `framework-plugins` or `framework-data`. Refer to a skill as `$framework-plugins` in the description, body or local Markdown references. The build adds `zongsoft-` to the installed directory, the `name` field and references to known skills, so `$framework-plugins` becomes `$zongsoft-framework-plugins`. The plugin ID stays the same.

The build scans `skills/` and packages every skill in `plugins/zongsoft/skills/zongsoft-<skill>/`. A new skill with only local assets needs no registration. The marketplace and plugin manifest share the top-level `description` in `sources.json`. Each skill keeps its own description in `SKILL.md`.

## Automatic file discovery

Every skill requires a root `SKILL.md`. Add files in the directories below without editing `sources.json`. The build scans skills recursively using the [allowlist](eng/resources.js) and preserves relative paths.

| Directory | Allowed files |
| --- | --- |
| `assets/` | `.cs`, `.csproj`, `.plugin`, `.option`, `.mapping`, `.deploy`, `.migration`, `.sql`, `.ini`, `.template`, `.txt`, `.md` and sanitized environment examples such as `.env.example` and `test-local.env.example` |
| `references/` | `.md` and `.txt` |
| `scripts/` | `.cs` |

For example, add `references/setup.md` to a skill and run `npm run sync` to review the pending destination. The scanner skips other file types, live environment files, hidden directories and build caches such as `bin/` and `obj/`. Symbolic links, detected sensitive content and collisions with shared resources fail validation. Keep only public material in these directories, use relative or public links and retain attribution. Release builds verify that every included source belongs to the pinned Git commit.

## Daily checks

The project requires Node.js 22.16 or later. CI uses Node.js 24. Run `npm ci --ignore-scripts` after checkout or a dependency change, then use `npm test` for daily work. It checks skills, the plugin manifest, resources, links and paths offline in this checkout. No sibling repositories, evaluation suites, .NET SDK or Codex installation are required. Pushes and pull requests run the same checks.

Use `npm run check` for source validation alone. Use `npm run sync` to compare the inputs with the last preview. It lists all outputs before the first build. Resolve relative links from the referring document and inline paths starting with `assets/`, `scripts/` or `references/` from the skill root.

## Optional builds and checks

Use `npm run build` to preview the marketplace. Run `npm run test:integration` with Git and the .NET 11 SDK to check builds, source locks, skill staging and XML examples in temporary directories. Select offline evaluation and integration independently in a manual [CI run](.github/workflows/ci.yml).

Only the build writes `.agents/plugins/marketplace.json` and `sources.lock.json` under `artifacts/build/` or `artifacts/release/`. Marketplace paths are relative to the distribution root. The lock records the sources and hashes of the marketplace index, plugin files and licenses. Commit only source files and leave generated files in `artifacts/`.

Maintain `versions.json` and `LICENSE` at the repository root. The build copies the version file once into `plugins/zongsoft/` and generates its `.codex-plugin/plugin.json`. Keep the current version during development. For skills with external resources or historical attribution, add a `skills` entry in `sources.json` keyed by the short name. Its `notice` selects the copyright line for the bundled MIT license. For each `schema.package`, the build downloads the exact version in `versions.json` from nuget.org and verifies `packageSha256` against the raw package. It reads only `schemas/<package-id>.xsd` in memory, removes any UTF-8 BOM, normalizes CRLF to LF and verifies `sha256`. The skill includes `references/schema.xsd` and the validator from `shared/Validate.cs`. The lock records the package URL, version, member path and both hashes.

When changing the baseline, align the example package references and run `npm run schemas`. Review the package origins and new hashes, then use `npm run accept` to compare the schemas with the packages restored by the examples. The refresh only updates checksums for the two packages. A normal build stops on a mismatch. Investigate the cause before accepting new hashes.

- `npm run accept` runs the [business tasks](tests/evaluations/README.md) with temporary package caches and nuget.org. Archive checks require tar.
- `npm run installTest` uses the Codex CLI in isolated `CODEX_HOME` directories to install the plugin from a local directory and a temporary Git marketplace. It checks Git marketplace upgrades and validates both installed schemas offline with .NET 11.
- `npm run hosts` builds the three reference hosts in a temporary directory at the same `hosting` commit that `sources.json` pins for the documentation.
- `npm run lock` verifies the pinned schemas, upstream documents and excerpts online and reports pending changes.
- `npm run accept:delivery` checks packaging and container delivery plans separately.
- `npm run eval` checks [evaluation plans](tests/evaluations/README.md) offline. `npm run test:eval` exercises scoring and replay. When adding evaluations, cover at least five capabilities and off-target prompts in `tests/evaluations/<skill>.yaml`. Start live answers and blind reviews explicitly. Each uses your signed-in Codex account and quota.

## Upstream references

In [sources.json](sources.json), `commits` pins a public revision under each lowercase source ID `framework`, `hosting`, `tools` and `guidelines`. In each skill's `references`, the key names the generated file, `path` selects the public document and `sections` lists level 2–4 headings in order. List each subsection separately to include it. The build checks `sourceSha256` for the input and `sha256` for the excerpt as UTF-8 with LF line endings. The lock records the source URL, headings and hashes. Missing or duplicate sections, checksum failures and local file collisions stop the build.

| Skill | Public source | Generated files under `references/` |
| --- | --- | --- |
| framework-plugins, framework-data | Framework module SKILL.md files | `plugins.md`, `data.md` |
| hosting | Chinese hosting README | `hosting.md` |
| tools | Chinese README for each tool | `deployer.md`, `packager.md`, `containerizer.md`, `migrator.md` |
| guidelines | Chinese guidelines rule catalog | `diagnostics.md` |

Keep workflows, business examples and relative links here. Maintain technical rules upstream and leave excerpts out of the source tree. Use `npm run sources -- tools` to refresh only tools from public main. Substitute `hosting`, `guidelines` or `framework` as needed. Omit the name to refresh documentation from all four repositories. This preserves the NuGet and XSD pins. Review version applicability, changed sections, links and attribution after building. Refreshes leave the plugin version unchanged and require no adjacent checkouts.

Only update documentation pages, navigation, terminology and excerpts when explicitly asked to synchronize repositories. Report that work separately. Other repositories' status and checks never gate commits here.
