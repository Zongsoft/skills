import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { testDistribution } from './catalog.mjs';
import { sources, versions, marketplace } from './distribution.mjs';
import { inventory } from './resources.mjs';
import { exampleSkill, sandbox } from './sandbox.mjs';

const dist = await testDistribution();
sandbox(({ dir, env, run }) => {
	// A smaller, renamed market catches hard-coded names and default plugin lists.
	env.GIT_ALLOW_PROTOCOL = 'file';
	const repo = path.join(dir, 'market');
	fs.cpSync(dist, repo, { recursive: true });
	const index = path.join(repo, marketplace);
	const catalog = JSON.parse(fs.readFileSync(index));
	catalog.name = 'fixture-market';
	catalog.plugins = catalog.plugins.slice(0, 1);
	const entry = catalog.plugins[0];
	entry.name = 'fixture-plugin';
	const file = path.join(repo, entry.source.path, '.codex-plugin/plugin.json');
	const manifest = JSON.parse(fs.readFileSync(file));
	manifest.name = entry.name;
	fs.writeFileSync(file, JSON.stringify(manifest));
	const install = ['-NoProfile', '-File', './install.ps1', '-Source', '.'];
	fs.writeFileSync(index, JSON.stringify({ ...catalog, plugins: [] }));
	assert.match(run('pwsh', install, repo, true), /empty marketplace index/);
	fs.writeFileSync(index, JSON.stringify(catalog));
	assert.match(run('pwsh', [...install, '-Plugin', 'unknown'], repo, true), /Unknown plugin/);
	assert.equal(JSON.parse(run('codex', ['plugin', 'marketplace', 'list', '--json'])).marketplaces.length, 0);
	run('pwsh', install, repo);
	const list = JSON.parse(run('codex', ['plugin', 'list', '--marketplace', catalog.name, '--json']));
	assert.deepEqual(list.installed.map(p => p.pluginId), ['fixture-plugin@fixture-market']);
	console.log('Local installer follows the index and rejects empty or unknown selections');
});

sandbox(({ dir, env, run }) => {
	const market = sources.marketplace;
	const repo = path.join(dir, 'market');
	const git = (...args) => run('git', args, repo);
	const cli = (...args) => JSON.parse(run('codex', ['plugin', ...args, '--json']));
	const list = () => cli('list', '--marketplace', market, '--available');
	fs.cpSync(dist, repo, { recursive: true });
	git('init', '-q', '-b', 'preview');
	git('config', 'user.name', 'Local Fixture');
	git('config', 'user.email', 'fixture@example.invalid');
	git('config', 'core.autocrlf', 'false');
	git('add', '.');
	git('commit', '-qm', 'Fixture');
	// Codex sees a Git source. Git is restricted to local file transport for this test.
	const url = 'https://example.invalid/fixture/skills.git';
	env.GIT_ALLOW_PROTOCOL = 'file';
	git('config', '--global', 'url.' + pathToFileURL(repo).href + '.insteadOf', url);
	const install = ['-NoProfile', '-File', path.join(dist, 'install.ps1'), '-Source', url, '-Ref', 'preview'];
	run('pwsh', [...install, '-Plugin', sources.plugins[0].name]);
	const selected = list();
	assert.deepEqual(selected.installed.map(p => p.name), [sources.plugins[0].name]);
	assert.deepEqual([...selected.installed, ...selected.available].map(p => p.name).sort(), sources.plugins.map(p => p.name).sort());
	run('pwsh', install);
	const installed = list().installed;
	// A new SDK home, empty NuGet cache and no package sources catch implicit restores.
	fs.writeFileSync(path.join(dir, 'NuGet.Config'), '<configuration><packageSources><clear/></packageSources></configuration>');
	for (const p of sources.plugins) {
		assert(installed.some(item => item.enabled && item.name === p.name && item.version === versions.version));
		const installedPath = path.join(env.CODEX_HOME, 'plugins/cache', market, p.name, versions.version);
		assert(fs.realpathSync.native(installedPath).startsWith(fs.realpathSync.native(env.CODEX_HOME) + path.sep));
		const source = path.join(repo, 'plugins', p.name);
		if (p.schema) {
			const skill = exampleSkill(installedPath, p.name === 'zongsoft' ? 'Shop.plugin' : 'Catalog.mapping');
			const work = path.join(dir, 'checks', p.name);
			fs.mkdirSync(work, { recursive: true });
			fs.copyFileSync(path.join(skill, 'scripts/Validate.cs'), path.join(work, 'Validate.cs'));
			fs.copyFileSync(path.join(skill, 'references/schema.xsd'), path.join(work, 'schema.xsd'));
			const args = p.name === 'zongsoft'
				? ['Main.plugin', path.join(skill, 'assets/Shop.plugin')]
				: [path.join(skill, 'assets/Catalog.mapping')];
			if (p.name === 'zongsoft') fs.writeFileSync(path.join(work, 'Main.plugin'), '<plugin name="Main" />');
			const result = run('dotnet', ['run', '-p:PublishAot=false', '--file', 'Validate.cs', '--', 'schema.xsd', ...args], work);
			assert.match(result, /XSD \+ references OK/);
			console.log(`${p.name} validated offline from the installed package`);
		}
		for (const file of inventory(source))
			assert(fs.readFileSync(path.join(installedPath, file)).equals(fs.readFileSync(path.join(source, file))), file);
	}
	assert.equal(list().installed.filter(p => p.enabled).length, sources.plugins.length);
	console.log('Discovered, installed and compared all plugin files');
	const next = '99.0.0-preview.1';
	const entry = 'plugins/zongsoft/.codex-plugin/plugin.json';
	const manifest = JSON.parse(fs.readFileSync(path.join(repo, entry)));
	manifest.version = next;
	fs.writeFileSync(path.join(repo, entry), JSON.stringify(manifest));
	const plugin = path.join(repo, 'plugins/zongsoft');
	const file = path.relative(plugin, path.join(exampleSkill(plugin, 'Shop.plugin'), 'SKILL.md'));
	fs.appendFileSync(path.join(plugin, file), '\nFixture upgrade\n');
	git('commit', '-qam', 'Update fixture');
	run('codex', ['plugin', 'marketplace', 'upgrade', market]);
	assert(list().installed.some(p => p.name === 'zongsoft' && p.enabled && p.version === next));
	const cache = path.join(env.CODEX_HOME, 'plugins/cache', market, 'zongsoft', next, file);
	assert.match(fs.readFileSync(cache, 'utf8'), /Fixture upgrade/);
	console.log('Git marketplace upgrade changed the installed version and skill content');
});
