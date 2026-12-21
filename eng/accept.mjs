import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { testDistribution } from './catalog.mjs';
import { versions } from './distribution.mjs';
import { exampleSkill, sandbox } from './sandbox.mjs';

const dist = await testDistribution();
sandbox(({ dir, env, run }) => {
	const work = name => path.join(dir, name);
	function copyExample(plugin, asset) {
		const target = work(plugin);
		const skill = exampleSkill(path.join(dist, 'plugins', plugin), asset);
		fs.cpSync(path.join(skill, 'assets'), target, { recursive: true });
		return target;
	}
	const config = work('NuGet.Config');
	const app = copyExample('zongsoft', 'Shop.csproj');
	const data = copyExample('zongsoft-data', 'Catalog.csproj');
	const style = copyExample('zongsoft-guidelines', 'Example.csproj');
	const strict = '-p:ZongsoftCodeStyleStrict=true';
	for (const [cwd, project] of [[app, 'Shop'], [data, 'Catalog'], [style, 'Example']]) {
		run('dotnet', ['restore', project + '.csproj', '--configfile', config], cwd);
		if (project === 'Example') run('dotnet', ['msbuild', 'Example.csproj', '-target:PrepareForBuild'], cwd);
		run('dotnet', ['build', project + '.csproj', '--no-restore', strict, '--disable-build-servers'], cwd);
		const assets = JSON.parse(fs.readFileSync(path.join(cwd, 'obj/project.assets.json')));
		assert.deepEqual(Object.keys(assets.project.restore.sources), ['https://api.nuget.org/v3/index.json']);
		for (const [id, version] of Object.entries(versions.packages))
			if (id in assets.project.frameworks['net11.0'].dependencies) assert(assets.libraries[id + '/' + version], id);
	}
	console.log('Built three projects from isolated nuget.org restores');
	const output = path.join(app, 'bin/Debug/net11.0');
	const start = () => run('dotnet', ['Shop.dll'], output);
	assert.match(start(), /site=demo count=1/);
	assert.match(run('dotnet', ['bin/Debug/net11.0/Catalog.dll'], data), /ProductId,Name/);
	console.log('Loaded business DLL, called inventory, parsed mapping and projection');
	run('dotnet', ['format', 'style', 'Example.csproj', '--no-restore', '--verify-no-changes', '--diagnostics', 'IDE0049'], style);
	const file = path.join(style, 'Example.cs');
	const good = fs.readFileSync(file, 'utf8');
	const bad = good.replace(/\t\t\{\r?\n\t\t\tif/, '\t\t\tif').replace(/\r?\n\t\t\}\r?\n/, '\n');
	assert.notEqual(bad, good);
	fs.writeFileSync(file, bad);
	const check = ['build', '--no-restore', strict, '--disable-build-servers'];
	assert.match(run('dotnet', check, style, true), /ZS2005/);
	fs.writeFileSync(file, good);
	run('dotnet', check, style);
	console.log('Reproduced ZS2005, repaired and rebuilt. IDE0049 verified');
	const bin = work('tools');
	const exe = command => path.join(bin, 'dotnet-' + command + (process.platform === 'win32' ? '.exe' : ''));
	for (const [tool, command] of Object.entries({ Deployer: 'deploy', Packager: 'pack', Migrator: 'migrate', Containerizer: 'containerize' })) {
		const version = versions.tools[tool];
		run('dotnet', ['tool', 'install', 'Zongsoft.Tools.' + tool, '--tool-path', bin, '--configfile', config, '--version', version]);
		const help = run(exe(command), ['--help']);
		assert(help.includes(command) && help.includes('--'), command);
		console.log(`${tool} ${version} installed and help verified`);
	}
	const basic = copyExample('zongsoft-tools', 'sample.deploy');
	function deploy(source, file, options = []) {
		const args = ['--offline:true', '--source:' + source.split(path.sep).join('/'), '--output:out', ...options];
		run(exe('deploy'), [...args, '--dry-run', '--report:plan.json', file]);
		assert(fs.statSync(path.join(source, 'plan.json')).size > 0);
		assert(!fs.existsSync(path.join(source, 'out')));
		run(exe('deploy'), [...args, file]);
	}
	deploy(basic, 'sample.deploy');
	assert.equal(fs.readFileSync(path.join(basic, 'out/plugins/sample/marker.txt'), 'utf8').trim(), 'sample');
	const sites = path.join(copyExample('zongsoft-hosting', 'sites/web/site.deploy'), 'sites');
	for (const file of ['web/east/.env','web/west/.env','profiles/demo/.env','profiles/demo/test-local.env']) {
		const input = path.join(sites, file);
		fs.copyFileSync(input + '.example', input);
	}
	for (const site of ['east', 'west'])
		deploy(path.join(sites, 'web', site), '../site.deploy', ['--environment:test','--network:local']);
	for (const site of ['east', 'west']) {
		const out = path.join(sites, 'web', site, 'out');
		const option = path.join(out, 'plugins/Shop.option');
		assert(fs.readFileSync(option, 'utf8').includes(`site="${site}" region="lab"`));
		assert.deepEqual(fs.readdirSync(out, { recursive: true }).sort(), ['plugins', path.join('plugins','Shop.option')]);
		fs.copyFileSync(option, path.join(output, 'plugins/Shop.option'));
		assert(start().includes(`site=${site} count=1`));
	}
	const east = path.join(sites, 'web/east/out/plugins/Shop.option');
	const west = path.join(sites, 'web/west');
	const original = fs.readFileSync(east);
	const args = ['--offline:true', '--source:web/west', '--environment:test', '--output:out'];
	const failed = run(exe('deploy'), [...args, '--network:absent', '--dry-run', '../site.deploy'], sites, true);
	assert.match(failed, /MissingVariable|region/i);
	const envFile = path.join(west, '.env');
	fs.writeFileSync(envFile, fs.readFileSync(envFile, 'utf8').replace('site=west', 'site=west2'));
	for (const options of [['--dry-run'], []])
		run(exe('deploy'), [...args, '--network:local', ...options, '../site.deploy'], sites);
	assert.match(fs.readFileSync(path.join(west, 'out/plugins/Shop.option'), 'utf8'), /site="west2"/);
	assert.deepEqual(fs.readFileSync(east), original);
	console.log('Verified dry runs, offline copy, two site reloads, missing network and west-only update');

	run('dotnet', ['publish', 'Shop.csproj', '-c', 'Release', '--no-restore', '-p:UseAppHost=false', '-o', work('publish')], app);
	const linux = ['--name:shop', '--version:1.0.0', '--platform:linux', '--architecture:x64'];
	run(exe('pack'), ['tar', '--source:publish', '--output:../linux', '--daemon:Shop', '--framework:net11.0', ...linux]);
	const archive = 'linux/Shop@1.0.0-x64.tar.gz';
	const contents = run('tar', ['-tf', archive]).split(/\r?\n/);
	for (const entry of ['Shop.dll', 'plugins/Inventory.dll', 'plugins/Main.plugin', 'plugins/Shop.plugin', 'plugins/Shop.option', '.bindings'])
		assert(contents.includes(entry), entry);
	assert(!contents.some(entry => entry.endsWith('.env') || entry.endsWith('.exe')));
	run(exe('containerize'), ['plan', archive, '--name:shop', '--version:1.0.0', '--output:plans']);
	const plan = fs.readFileSync(work('plans/shop@1.0.0-x64.container'), 'utf8');
	assert(plan.includes('stage=plan') && plan.includes('package=' + archive));
	run(exe('migrate'), ['migration/check.migration', ...linux, '--output:archives'], basic);
	const migration = run('tar', ['-tf', 'archives/shop(migrate)@1.0.0_linux-x64.tar.gz'], basic);
	assert(migration.includes('migration.json') && migration.includes('.artifacts/sqlite/1.sql'));
	console.log('Inspected Linux tar, container plan and migration archive without execution');
});
