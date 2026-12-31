import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { versions } from '../eng/build.js';
import { publishedName } from '../eng/resources.js';

export function skillPath(dist, name) {
	return path.join(dist, 'plugins/zongsoft/skills', publishedName(name));
}

export function copyExample(dir, dist, name, folder = 'example-' + name) {
	const target = path.join(dir, folder);
	const skill = skillPath(dist, name);
	fs.cpSync(path.join(skill, 'assets'), target, { recursive: true });
	return target;
}

export function buildExamples({ dir, run, config }, dist) {
	const app = copyExample(dir, dist, 'framework-plugins');
	const data = copyExample(dir, dist, 'framework-data');
	const style = copyExample(dir, dist, 'guidelines');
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
	return { app, data, style, strict };
}

export function sandbox(task) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zs-skills-'));
	const env = {
		...process.env,
		CODEX_HOME: path.join(dir, 'codex'),
		DOTNET_CLI_HOME: path.join(dir, 'cli'),
		DOTNET_NOLOGO: '1',
		DOTNET_CLI_TELEMETRY_OPTOUT: '1',
		NUGET_PACKAGES: path.join(dir, 'packages'),
		NUGET_HTTP_CACHE_PATH: path.join(dir, 'http'),
		GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'),
		GIT_CONFIG_NOSYSTEM: '1',
		GIT_TERMINAL_PROMPT: '0'
	};
	fs.mkdirSync(env.CODEX_HOME);
	const work = name => path.join(dir, name);
	const config = work('NuGet.Config');
	fs.writeFileSync(config, '<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>');
	function run(command, args, cwd = dir, failure = false) {
		const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout: 240000, windowsHide: true });
		if (result.error) throw result.error;
		const output = result.stdout + result.stderr;
		if (result.status === null || (result.status === 0) === failure)
			throw Error(`${command} ${args[0]} exited ${result.status}\n${output.slice(-2400)}`);
		return output;
	}
	try {
		task({ dir, env, run, work, config });
	} finally {
		fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 500 });
	}
}
