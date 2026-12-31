import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { testDistribution, sources, versions } from '../eng/build.js';
import { inventory, discoverSkills } from '../eng/resources.js';
import { sandbox } from './sandbox.js';

const dist = await testDistribution();
const skills = discoverSkills().map(s => s.published);
const market = sources.marketplace;
const pluginId = 'zongsoft@' + market;

sandbox(({ dir, env, run }) => {
	env.GIT_ALLOW_PROTOCOL = 'file';
	const repo = path.join(dir, 'market');
	fs.cpSync(dist, repo, { recursive: true });
	assert.equal(JSON.parse(run('codex', ['plugin', 'marketplace', 'list', '--json'])).marketplaces.length, 0);
	run('codex', ['plugin', 'marketplace', 'add', '.'], repo);
	run('codex', ['plugin', 'add', pluginId]);
	const list = JSON.parse(run('codex', ['plugin', 'list', '--marketplace', market, '--json']));
	assert.deepEqual(list.installed.map(p => p.pluginId), [pluginId]);
	console.log('Installed ' + pluginId + ' from a local marketplace');
});

sandbox(({ dir, env, run }) => {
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
	run('codex', ['plugin', 'marketplace', 'add', url, '--ref', 'preview']);
	run('codex', ['plugin', 'add', pluginId]);
	const { installed, available } = list();
	assert.equal(available.length, 0);
	assert.deepEqual(installed.map(p => [p.name, p.enabled, p.version]), [['zongsoft', true, versions.version]]);
	const plugin = path.join(repo, 'plugins/zongsoft');
	const cache = path.join(env.CODEX_HOME, 'plugins/cache', market, 'zongsoft');
	const current = path.join(cache, versions.version);
	assert(fs.realpathSync.native(current).startsWith(fs.realpathSync.native(env.CODEX_HOME) + path.sep));
	assert.deepEqual(fs.readdirSync(path.join(current, 'skills')).sort(), skills);
	for (const file of inventory(plugin))
		assert(fs.readFileSync(path.join(current, file)).equals(fs.readFileSync(path.join(plugin, file))), file);
	console.log('One installed plugin with ' + skills.length + ' skills matches the distribution');

	fs.writeFileSync(path.join(dir, 'NuGet.Config'), '<configuration><packageSources><clear/></packageSources></configuration>');
	for (const [name, asset] of [['zongsoft-framework-plugins', 'Shop.plugin'], ['zongsoft-framework-data', 'Catalog.mapping']]) {
		const skill = path.join(current, 'skills', name);
		const work = path.join(dir, 'checks', name);
		fs.mkdirSync(work, { recursive: true });
		fs.copyFileSync(path.join(skill, 'scripts/Validate.cs'), path.join(work, 'Validate.cs'));
		fs.copyFileSync(path.join(skill, 'references/schema.xsd'), path.join(work, 'schema.xsd'));
		const args = [path.join(skill, 'assets', asset)];
		if (asset === 'Shop.plugin') {
			fs.writeFileSync(path.join(work, 'Main.plugin'), '<plugin name="Main" />');
			args.unshift('Main.plugin');
		}
		const result = run('dotnet', ['run', '-p:PublishAot=false', '--file', 'Validate.cs', '--', 'schema.xsd', ...args], work);
		assert.match(result, /XSD \+ references OK/);
		console.log(name + ' validated offline from the installed package');
	}

	const next = '99.0.0-preview.1';
	const entry = 'plugins/zongsoft/.codex-plugin/plugin.json';
	const manifest = JSON.parse(fs.readFileSync(path.join(repo, entry)));
	manifest.version = next;
	fs.writeFileSync(path.join(repo, entry), JSON.stringify(manifest));
	const file = 'skills/zongsoft-framework-plugins/SKILL.md';
	fs.appendFileSync(path.join(plugin, file), '\nFixture upgrade\n');
	git('commit', '-qam', 'Update fixture');
	run('codex', ['plugin', 'marketplace', 'upgrade', market]);
	assert(list().installed.some(p => p.name === 'zongsoft' && p.enabled && p.version === next));
	assert.deepEqual(fs.readdirSync(path.join(cache, next, 'skills')).sort(), skills);
	assert.match(fs.readFileSync(path.join(cache, next, file), 'utf8'), /Fixture upgrade/);
	console.log('Git marketplace upgrade changed the installed version and skill content');
});
