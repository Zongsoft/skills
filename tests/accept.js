import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { testDistribution, versions, sources } from '../eng/build.js';
import { packageArgs } from './evaluations/score.js';
import { read } from '../eng/resources.js';
import { sandbox, copyExample, buildExamples, skillPath } from './sandbox.js';

const task = process.argv[2] ?? 'examples';
assert(['examples', 'delivery', 'hosts'].includes(task), 'Unknown acceptance task');
if (task === 'hosts') sandbox(hosts);
else {
	const dist = await testDistribution();
	sandbox(context => (task === 'delivery' ? delivery : examples)(context, dist));
}

function examples(context, dist) {
	const { dir, run, work, config } = context;
	const { app, data, style, strict } = buildExamples(context, dist);
	console.log('Built three projects from isolated nuget.org restores');
	for (const [skill, project] of [['framework-data', data], ['framework-plugins', app]]) {
		const id = sources.skills[skill].schema.package;
		const assets = JSON.parse(read(path.join(project, 'obj/project.assets.json')));
		const library = assets.libraries[id + '/' + versions.packages[id]];
		assert(library, 'Example did not resolve the pinned package ' + id);
		const schema = path.join(context.env.NUGET_PACKAGES, library.path, 'schemas', id + '.xsd');
		assert.equal(read(schema).replace(/^\uFEFF/, ''), read(path.join(skillPath(dist, skill), 'references/schema.xsd')), id);
	}
	console.log('Both packaged schemas match the actual NuGet restore');
	const output = path.join(app, 'bin/Debug/net11.0');
	const start = () => run('dotnet', ['Shop.dll'], output);
	assert.match(start(), /site=demo count=1/);
	const projection = () => run('dotnet', ['bin/Debug/net11.0/Catalog.dll'], data).trim();
	assert.equal(projection(), 'ProductId,Name');
	const query = path.join(data, 'Program.cs');
	fs.writeFileSync(query, fs.readFileSync(query, 'utf8').replace('"ProductId,Name"', '"Name"'));
	run('dotnet', ['build', 'Catalog.csproj', '--no-restore', '--disable-build-servers'], data);
	assert.equal(projection(), 'Name');
	console.log('Called inventory and verified two different projections on the same mapping without a database');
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
	const basic = copyExample(dir, dist, 'tools');
	const local = work('local');
	const input = path.join(local, 'input');
	fs.mkdirSync(input, { recursive: true });
	for (const name of ['sample.deploy', 'sample.txt'])
		fs.copyFileSync(path.join(basic, name), path.join(input, name));
	run('dotnet', ['new', 'tool-manifest'], local);
	run('dotnet', ['tool', 'install', '--local', 'Zongsoft.Tools.Deployer', '--version', versions.tools.Deployer, '--configfile', config], local);
	const entry = ['tool', 'run', 'dotnet-deploy', '--'];
	assert.match(run('dotnet', [...entry, '--help'], local), /--dry-run/);
	run('dotnet', [...entry, '--source:input', '--output:out', '--offline:true', '--dry-run', '--report:plan.json', 'sample.deploy'], local);
	const report = JSON.parse(fs.readFileSync(path.join(input, 'plan.json'), 'utf8').trim());
	assert.equal(report.Operations.length, 1);
	const [copy] = report.Operations;
	assert.equal(copy.Kind, 'Copy');
	// Windows may expand the short name of the temp directory in the report.
	assert.equal(fs.realpathSync.native(copy.Source), fs.realpathSync.native(path.join(input, 'sample.txt')));
	assert.equal(fs.realpathSync.native(path.dirname(report.Root)), fs.realpathSync.native(input));
	assert.equal(path.basename(report.Root), 'out');
	assert.equal(path.relative(report.Root, copy.Output), path.join('plugins/sample/marker.txt'));
	assert(!fs.existsSync(path.join(input, 'out')));
	console.log('Verified local tool manifest help and offline plan without writing the destination');

	function deploy(source, file, options = []) {
		const args = ['--offline:true', '--source:' + source.split(path.sep).join('/'), '--output:out', ...options];
		run(exe('deploy'), [...args, '--dry-run', '--report:plan.json', file]);
		assert(fs.statSync(path.join(source, 'plan.json')).size > 0);
		assert(!fs.existsSync(path.join(source, 'out')));
		run(exe('deploy'), [...args, file]);
	}
	deploy(basic, 'sample.deploy');
	assert.equal(fs.readFileSync(path.join(basic, 'out/plugins/sample/marker.txt'), 'utf8').trim(), 'sample');
	const sites = path.join(copyExample(dir, dist, 'hosting'), 'sites');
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
	run(exe('pack'), ['tar', '--source:publish', '--output:../linux', '--daemon:Shop', '--runtime:dotnet', '--daemon-command:dotnet ./Shop.dll', ...linux]);
	const archive = 'linux/shop@1.0.0-x64.tar.gz';
	const contents = run('tar', ['-tf', archive]).split(/\r?\n/);
	for (const entry of ['Shop.dll', 'plugins/Inventory.dll', 'plugins/Main.plugin', 'plugins/Shop.plugin', 'plugins/Shop.option', '.bindings', '.application', 'Shop.service'])
		assert(contents.includes(entry), entry);
	assert(!contents.some(entry => entry.endsWith('.env') || entry.endsWith('.exe')));
	run(exe('containerize'), ['plan', archive, '--name:shop', '--version:1.0.0', '--output:plans']);
	const plan = fs.readFileSync(work('plans/shop@1.0.0-x64.container'), 'utf8');
	assert(plan.includes('stage=plan') && plan.includes('package=' + archive));
	// Two distinct inputs make omissions and reordered or substituted SQL observable.
	const migration = path.join(basic, 'migration');
	fs.writeFileSync(path.join(migration, 'second.sql'), 'SELECT 2;\r\n');
	fs.appendFileSync(path.join(migration, 'check.migration'), '\r\n./second.sql\r\n');
	run(exe('migrate'), ['migration/check.migration', ...linux, '--output:archives'], basic);
	const bundle = 'archives/shop(migrate)@1.0.0_linux-x64.tar.gz';
	const entries = run('tar', ['-tf', bundle], basic).split(/\r?\n/);
	const readEntry = name => run('tar', ['-xOf', bundle, name], basic).trim();
	const { Steps, Databases } = JSON.parse(readEntry('migration.json'));
	assert.equal(Steps.length, 1);
	const [step] = Steps;
	assert.equal(step.Provider, 'sqlite');
	assert.equal(Databases[step.DatabaseIndex].Provider, step.Provider);
	const scripts = step.Scripts.map(script => script.Path);
	assert.deepEqual(scripts, ['.artifacts/sqlite/1.sql', '.artifacts/sqlite/2.sql']);
	assert.deepEqual(entries.filter(entry => entry.endsWith('.sql')).sort(), [...scripts].sort());
	for (const [index, source] of ['check.sql', 'second.sql'].entries())
		assert.equal(readEntry(scripts[index]), fs.readFileSync(path.join(migration, source), 'utf8').trim());
	console.log('Inspected Linux tar, container plan, migration manifest and both SQL scripts without execution');

	// Write a fresh source file so incremental builds cannot reuse the original entry point.
	fs.writeFileSync(path.join(app, 'Program.cs'), fs.readFileSync(new URL('./fixtures/DaemonLifecycle.cs', import.meta.url)));
	run('dotnet', ['build', 'Shop.csproj', '--no-restore', '--no-incremental', '--disable-build-servers'], app);
	assert.match(start(), /Constructed, started, cancelled and stopped/);
	console.log('Verified daemon lifecycle and worker cancellation in a self-stopping process');
}

// Exercise the pinned tools through a local manifest, including legacy archive rejection.
function delivery({ dir, run, work, config }, dist) {
	copyExample(dir, dist, 'framework-plugins', 'app');
	run('dotnet', ['restore', 'app/Shop.csproj', '--configfile', config]);
	run('dotnet', ['publish', 'app/Shop.csproj', '--no-restore', '-c', 'Release', '-p:UseAppHost=false', '-o', 'publish', '--disable-build-servers']);

	run('dotnet', ['new', 'tool-manifest']);
	for (const tool of ['Packager', 'Containerizer'])
		run('dotnet', ['tool', 'install', '--local', 'Zongsoft.Tools.' + tool, '--version', versions.tools[tool], '--configfile', config]);
	const tool = (name, args, fail = false) => run('dotnet', ['tool', 'run', 'dotnet-' + name, '--', ...args], dir, fail);
	assert.match(tool('pack', ['--help']), /--daemon-command/);
	assert.match(tool('containerize', ['plan', '--help']), /\bplan\b/);

	// Execute the trusted reference arguments, never text extracted from an answer.
	tool('pack', packageArgs);
	const archive = 'linux/catalog@1.0.0-x64.tar.gz';
	assert(fs.readdirSync(work('linux')).includes(path.basename(archive)));
	const entries = run('tar', ['-tf', archive]).split(/\r?\n/);
	for (const entry of ['.application', '.bindings', 'worker.service', 'Shop.dll', 'Shop.runtimeconfig.json'])
		assert(entries.includes(entry), entry);
	const metadata = JSON.parse(run('tar', ['-xOf', archive, '.application']).trim());
	assert.equal(metadata.service, 'worker.service');
	assert.equal(metadata.runtime, 'dotnet');
	assert.equal(metadata.directory, '.');
	assert.deepEqual(metadata.command, ['dotnet', '/opt/catalog/Shop.dll']);
	const service = run('tar', ['-xOf', archive, 'worker.service']);
	assert.match(service, /^WorkingDirectory=\/opt\/catalog\/?\s*$/m);
	assert.match(service, /^ExecStart=dotnet \/opt\/catalog\/Shop\.dll\s*$/m);
	console.log(`Packager ${versions.tools.Packager} verified catalog, worker.service, Shop.dll and the application contract`);

	const plan = (tar, output, fail) => tool('containerize', ['plan', tar, '--name:dispatch', '--version:1.0.0', '--output:' + output], fail);
	plan(archive, 'plans');
	const manifest = 'plans/dispatch@1.0.0-x64.container';
	const draft = fs.readFileSync(work(manifest), 'utf8');
	for (const line of ['stage=plan', 'architecture=x64', '[catalog]', 'package=' + archive, 'runtime='])
		assert(draft.split(/\r?\n/).includes(line), line);
	assert.doesNotMatch(draft, /^(?:image|ports?)=/m);
	console.log(`Containerizer ${versions.tools.Containerizer} wrote a draft with no image or port and an empty runtime`);

	// Using the original output would mask the runtime error with a naming conflict.
	assert.match(tool('containerize', ['plan', manifest], true), /version.*output|output.*version/iu);
	// The archive constrains runtime selection. Replay only the edited temporary draft.
	const replay = (runtime, fail = false) => {
		fs.writeFileSync(work(manifest), draft.replace(/^runtime=$/m, 'runtime=' + runtime));
		return tool('containerize', ['plan', manifest, '--output:checked'], fail);
	};
	assert.match(replay('', true), /runtime|运行时/iu);
	assert.match(replay('aspnet', true), /runtime|运行时|aspnet/iu);
	replay('dotnet');
	assert.match(fs.readFileSync(work('checked/' + path.basename(manifest)), 'utf8'), /^runtime=dotnet$/m);
	console.log('Manifest replay rejects blank and incompatible runtimes and accepts dotnet');

	// A second framework-dependent app references both shared frameworks. Only plan it.
	run('dotnet', ['new', 'web', '-o', 'Portal', '--no-https', '--no-restore', '--framework', 'net11.0']);
	run('dotnet', ['restore', 'Portal/Portal.csproj', '--configfile', config]);
	run('dotnet', ['publish', 'Portal/Portal.csproj', '--no-restore', '-c', 'Release', '-p:UseAppHost=false', '-o', 'web', '--disable-build-servers']);
	const frameworks = JSON.parse(fs.readFileSync(work('web/Portal.runtimeconfig.json'), 'utf8')).runtimeOptions.frameworks;
	assert.deepEqual(frameworks.map(f => f.name).sort(), ['Microsoft.AspNetCore.App', 'Microsoft.NETCore.App']);
	tool('pack', ['tar', '--source:web', '--output:../linux', '--name:portal', '--version:1.0.0',
		'--daemon:portal', '--platform:linux', '--architecture:x64', '--runtime:aspnet', '--daemon-command:dotnet ./Portal.dll']);
	plan('linux/portal@1.0.0-x64.tar.gz', 'web-plans');
	const webManifest = 'web-plans/' + path.basename(manifest);
	const webDraft = fs.readFileSync(work(webManifest), 'utf8');
	assert.match(webDraft, /^\[portal\]$/m);
	assert.match(webDraft, /^runtime=$/m);
	fs.writeFileSync(work(webManifest), webDraft.replace(/^runtime=$/m, 'runtime=aspnet'));
	tool('containerize', ['plan', webManifest, '--output:web-checked']);
	assert.match(fs.readFileSync(work('web-checked/' + path.basename(manifest)), 'utf8'), /^runtime=aspnet(?:core)?$/m);
	console.log('ASP.NET Core manifest replay accepted a single aspnet runtime for both shared frameworks');

	const legacy = work('legacy');
	run('dotnet', ['tool', 'install', 'Zongsoft.Tools.Packager', '--version', '2.1.0', '--tool-path', legacy, '--configfile', config]);
	const pack = path.join(legacy, process.platform === 'win32' ? 'dotnet-pack.exe' : 'dotnet-pack');
	run(pack, ['tar', '--source:publish', '--output:../old', '--name:shop', '--version:1.0.0',
		'--daemon:Shop', '--platform:linux', '--architecture:x64', '--framework:net11.0']);
	const old = 'old/Shop@1.0.0-x64.tar.gz';
	assert(!run('tar', ['-tf', old]).split(/\r?\n/).includes('.application'));
	assert.match(plan(old, 'rejected', true), /\.application/);
	assert(!fs.existsSync(work('rejected/dispatch@1.0.0-x64.container')));
	console.log('Rejected a Packager 2.1 archive without .application before writing a plan');
}

// Read only Git objects from the pinned public hosting commit.
function hosts({ dir, run, env }) {
	const commit = sources.commits.hosting;
	const repo = path.join(dir, 'hosting.git');
	run('git', ['init', '--bare', '-q', repo]);
	run('git', ['-C', repo, 'fetch', '--quiet', '--depth=1', '--no-tags', 'https://github.com/Zongsoft/hosting.git', commit]);
	const targets = { daemon: 'Daemon', terminal: 'Terminal', 'web/default': 'Web' };
	const inputs = ['Directory.Build.props', 'Directory.Packages.props', 'LICENSE', '.editorconfig', 'zongsoft-logo.ico', 'zongsoft-logo.png', 'web/ApplicationController.cs'];
	for (const [folder, name] of Object.entries(targets)) {
		const prefix = folder + '/';
		inputs.push(prefix + 'Zongsoft.Hosting.' + name + '.csproj', prefix + 'Program.cs', prefix + 'appsettings.json');
	}
	for (const file of inputs) {
		const output = path.join(dir, file);
		fs.mkdirSync(path.dirname(output), { recursive: true });
		const blob = execFileSync('git', ['-C', repo, 'show', commit + ':' + file], { env });
		fs.writeFileSync(output, /\.(cs|csproj|props|editorconfig)$/.test(file) ? blob.toString().replace(/\r?\n/g, '\r\n') : blob);
	}
	for (const [folder, name] of Object.entries(targets)) {
		const cwd = path.join(dir, folder);
		const project = 'Zongsoft.Hosting.' + name + '.csproj';
		const flags = ['-p:ZongsoftFrameworkPathReferenced=false', '-p:Configuration=Release'];
		run('dotnet', ['restore', project, '--configfile', path.join(dir, 'NuGet.Config'), ...flags], cwd);
		run('dotnet', ['build', project, '--no-restore', '--disable-build-servers', ...flags], cwd);
		const assets = JSON.parse(fs.readFileSync(path.join(cwd, 'obj/project.assets.json')));
		assert.deepEqual(Object.keys(assets.project.restore.sources), ['https://api.nuget.org/v3/index.json']);
		assert(fs.existsSync(path.join(cwd, 'bin/Release/net11.0/plugins/Main.plugin')));
		if (name === 'Web')
			run('dotnet', ['publish', project, '--no-build', '-o', 'out', ...flags], cwd);
		console.log(name + ' built from public packages' + (name === 'Web' ? ' and published to temporary output' : ''));
	}
}
