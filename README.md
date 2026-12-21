# Zongsoft Agent Skills

[简体中文](README.zh-Hans.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

Build and troubleshoot a Zongsoft application from its business repository. The Codex marketplace bundles examples, checks and guidance for published packages. Keep your own SDK, project dependencies and tool versions. No framework or tooling checkout is needed.

## Try the local preview

Use a Codex CLI with `codex plugin add`. Run the following command in the team’s complete marketplace directory with PowerShell 7 and keep that directory as the local marketplace. From a source checkout, run `npm ci --ignore-scripts` followed by `npm run build` and then `./eng/install.ps1 -Source ./artifacts/build`.

```powershell
./install.ps1 -Source .
```

The installer defaults to every plugin in the selected marketplace index. For a subset, use `./install.ps1 -Source . -Plugin zongsoft,zongsoft-hosting`. For a Git source, it reads the index Codex checked out for the selected branch or tag.

You can also install plugins directly with the CLI from the marketplace directory.

```sh
codex plugin marketplace add .
codex plugin add zongsoft@zongsoft-agent-skills
codex plugin add zongsoft-hosting@zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

Start a new chat in the business repository and try this task.

> Use the installed hosting skill to render two sites in a temporary directory. Check that changing one leaves the other intact. Show how to trace a missing variable without starting any service.

| Plugin | Skill | Use it for |
| --- | --- | --- |
| zongsoft | [build-zongsoft-app](skills/build-zongsoft-app/SKILL.md) | Bootstrap a host and load a business assembly, .plugin and .option |
| zongsoft-data | [model-zongsoft-data](skills/model-zongsoft-data/SKILL.md) | Check .mapping keys and data service projections |
| zongsoft-hosting | [configure-zongsoft-host](skills/configure-zongsoft-host/SKILL.md) | Select a host, isolate sites, trace configuration and telemetry |
| zongsoft-tools | [deploy-zongsoft](skills/deploy-zongsoft/SKILL.md) | Preview .deploy and identify package and migration tools |
| zongsoft-guidelines | [check-zongsoft-style](skills/check-zongsoft-style/SKILL.md) | Reproduce ZS diagnostics and check IDE0049 |

Each skill ships once. `zongsoft` covers application and plugin authoring. Install specialists alongside it as needed. A Codex skill guides a task. A Zongsoft business plugin runs in the host. Native Codex agent definitions in `.codex/agents/*.toml` are managed separately.

The [source manifest](sources.json) pins the public Framework revision, paths and hashes. The build downloads the schemas from GitHub and verifies them before copying them into the marketplace. Installed plugins can check XML offline. Use the schema bundled with the corresponding skill. Mixing manifest and mapping schemas produces `schema-mismatch`. See [Contributing](CONTRIBUTING.md) for the repository layout and update commands.

## Version and update policy

The local preview is independent of remote availability. Once your team publishes the built marketplace to a reviewed Git channel, register it from a fresh profile with `codex plugin marketplace add Zongsoft/skills --ref stable` or select `preview`. For reproducibility select a published release tag. Install selected plugins as above. To refresh a tracking branch, run the commands below and start a new chat. For a local marketplace, register the replacement directory and reinstall from it.

```sh
codex plugin marketplace upgrade zongsoft-agent-skills
codex plugin list --marketplace zongsoft-agent-skills
```

[Versions](versions.json) records the example baseline. The standalone examples use .NET 11. Check resolved dependencies, SDK and actual tool help before adapting them. Review generated files and plans before writing to any existing environment.

[Codex plugins](https://developers.openai.com/plugins/build/plugins) · [Agent skills](https://developers.openai.com/codex/skills/) · [dotnet/skills](https://github.com/dotnet/skills) · [Hosting](https://github.com/Zongsoft/hosting) · [Discussions](https://github.com/Zongsoft/discussions)
