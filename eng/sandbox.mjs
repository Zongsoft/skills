import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Test fixtures select an example by its asset, independently of directory order.
export function exampleSkill(plugin, asset) {
	const directory = path.join(plugin, 'skills');
	const matches = fs.readdirSync(directory).filter(skill => fs.existsSync(path.join(directory, skill, 'assets', asset)));
	if (matches.length !== 1) throw Error(`Expected one skill with example ${asset} in ${path.basename(plugin)}`);
	return path.join(directory, matches[0]);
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
	fs.writeFileSync(path.join(dir, 'NuGet.Config'), '<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>');
	function run(command, args, cwd = dir, failure = false) {
		const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', timeout: 240000, windowsHide: true });
		if (result.error) throw result.error;
		const output = result.stdout + result.stderr;
		if (result.status === null || (result.status === 0) === failure)
			throw Error(`${command} ${args[0]} exited ${result.status}\n${output.slice(-2400)}`);
		return output;
	}
	try {
		task({ dir, env, run });
	} finally {
		fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 500 });
	}
}
