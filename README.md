# Zongsoft Agent Skills

[简体中文](README.zh-Hans.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

Install the `zongsoft` plugin once to get five skills for your business repository. Use your .NET SDK, the packages your project resolves and published .NET tools. You can work without checking out the framework or tool repositories.

## Install the plugin

Choose one way to add the Zongsoft marketplace. If you already have it, go straight to installing the plugin.

- **Local preview**. Run `codex plugin marketplace add .` in the complete marketplace directory supplied by your team. Keep that directory in place.
- **From source**. In the repository root, run `npm ci --ignore-scripts`, then `npm run build`, then `codex plugin marketplace add ./artifacts/build`.
- **Git marketplace**. Once the team publishes the distribution branches, run `codex plugin marketplace add Zongsoft/skills --ref stable`. Replace `stable` with `preview` for a preview or with a published tag to pin a version.

In the Codex plugin directory, select the Zongsoft Agent Skills marketplace and install `zongsoft`. You can also install it and check the result from the CLI.

```sh
codex plugin add zongsoft@zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

Start a new chat in the business repository and try this task.

> Use the installed hosting skill to render two sites in a temporary directory. Check that changing one leaves the other intact. Show how to trace a missing variable without starting any service.

To request a skill explicitly, type its installed name with `$`, for example `$zongsoft-hosting`.

| Installed skill | Use it for |
| --- | --- |
| [zongsoft-framework-plugins](skills/framework-plugins/SKILL.md) | Bootstrap a host and load a business assembly, .plugin and .option |
| [zongsoft-framework-data](skills/framework-data/SKILL.md) | Check .mapping keys and data service projections |
| [zongsoft-hosting](skills/hosting/SKILL.md) | Select a host, isolate sites, trace configuration and telemetry |
| [zongsoft-tools](skills/tools/SKILL.md) | Preview .deploy and identify package and migration tools |
| [zongsoft-guidelines](skills/guidelines/SKILL.md) | Reproduce ZS diagnostics and check IDE0049 |

Each skill has its own instructions, examples and activation criteria. Zongsoft business plugins run inside the application host. Native Codex agent definitions live separately in `.codex/agents/*.toml`.

The build downloads the `Zongsoft.Data` and `Zongsoft.Plugins` packages pinned in [versions.json](versions.json) from nuget.org. It checks the hashes of both packages and their XML schemas. The [source manifest](sources.json) separately pins documentation from `framework`, `hosting`, `tools` and `guidelines`. Installed skills can check XML and look up mappings, plugin and host behavior, tool options and diagnostic rules offline. If your project resolves a different version, validate against the schema in that package. Mixing plugin and mapping schemas produces `schema-mismatch`. See [Contributing](CONTRIBUTING.md) for details.

## Version and update policy

If you tried the earlier five-plugin preview, disable the old specialist plugins before installing `zongsoft`.

If you track a Git branch, run the following commands to update the marketplace and check the installation. Start a new chat after updating.

```sh
codex plugin marketplace upgrade zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

[Versions](versions.json) records the example baseline. The standalone examples use .NET 11. Check resolved dependencies, SDK and actual tool help before adapting them. Review generated files and plans before writing to any existing environment.

[Codex plugins](https://developers.openai.com/plugins/build/plugins) · [Agent skills](https://developers.openai.com/codex/skills/) · [dotnet/skills](https://github.com/dotnet/skills) · [Hosting](https://github.com/Zongsoft/hosting) · [Discussions](https://github.com/Zongsoft/discussions)
