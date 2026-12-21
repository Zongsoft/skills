import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { sandbox } from './sandbox.mjs';

// Public reference host fixture. Read only Git objects, never local environment files.
const commit = '4f68307f4f1a6a88f6c43f33c8e8e370588260f2';
sandbox(({ dir, run, env }) => {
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
});
