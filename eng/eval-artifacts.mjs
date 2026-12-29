import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { testDistribution } from './catalog.mjs';
import { versions, hash } from './distribution.mjs';
import { read, root } from './resources.mjs';
import { exampleSkill, sandbox } from './sandbox.mjs';
import { evaluationInput } from './evaluations.mjs';

// Accept a small data language per task. Never execute a suggested command or arbitrary source.
const fences = { option: 'xml', mapping: 'xml', deploy: 'ini', csharp: 'csharp' };
export function extract(kind, answer) {
	assert(Object.hasOwn(fences, kind));
	const matches = [...answer.matchAll(/^```(\w+)[ \t]*\r?\n([\s\S]*?)^\x60{3}[ \t]*\r?$/gm)]
		.filter(m => m[1].toLowerCase() === fences[kind]);
	assert.equal(matches.length, 1);
	const code = matches[0][2].trim();
	assert(code.length && code.length <= 8192);
	if (kind === 'deploy') {
		assert.match(code, /^\[plugins\][ \t]*\r?\n[ \t]*path\s*:\s*(?:\.\/)?Billing\.option(?:\s*=\s*Billing\.option)?$/);
	} else if (kind === 'csharp') {
		const statement = code.replace(/\s+/g, '');
		assert(['if(enabled){if(quantity>0)returnquantity;}return0;',
			'if(enabled){if(quantity>0){returnquantity;}}return0;'].includes(statement));
	} else {
		const xml = code.replace(/^<\?xml version=["']1\.0["'](?: encoding=["']utf-8["'])?\s*\?>/i, '').trim();
		const tags = kind === 'option' ? ['options', 'option', 'general'] :
			['schema', 'mapping', 'container', 'entity', 'key', 'member', 'property'];
		const attrs = kind === 'option' ? ['path', 'site'] :
			['xmlns', 'name', 'table', 'type', 'length', 'nullable', 'alias'];
		assert(xml.startsWith('<') && xml.endsWith('>'));
		for (const token of xml.slice(1, -1).split(/>\s*</)) {
			const tag = /^\/?(\w+)((?:\s+\w+\s*=\s*(?:"[a-z0-9:._/-]+"|'[a-z0-9:._/-]+'))*)\s*\/?$/i.exec(token);
			assert(tag && tags.includes(tag[1]));
			for (const attr of tag[2].matchAll(/(\w+)\s*=/g)) assert(attrs.includes(attr[1]));
		}
	}
	return code;
}

function fixtures({ dir, run }, dist) {
	const config = path.join(dir, 'NuGet.Config');
	const build = ['build', '--no-restore', '--disable-build-servers', '-p:ZongsoftCodeStyleStrict=true'];
	function restore(plugin, project) {
		const source = exampleSkill(path.join(dist, 'plugins', plugin), project + '.csproj');
		const cwd = path.join(dir, project);
		fs.cpSync(path.join(source, 'assets'), cwd, { recursive: true });
		run('dotnet', ['restore', '--configfile', config], cwd);
		if (project === 'Example') run('dotnet', ['msbuild', 'Example.csproj', '-target:PrepareForBuild'], cwd);
		run('dotnet', build, cwd);
		return cwd;
	}
	const app = path.join(restore('zongsoft', 'Shop'), 'bin/Debug/net11.0');
	const data = restore('zongsoft-data', 'Catalog');
	const style = restore('zongsoft-guidelines', 'Example');
	const schema = exampleSkill(path.join(dist, 'plugins/zongsoft-data'), 'Catalog.csproj');
	const validation = path.join(dir, 'validation');
	fs.mkdirSync(validation);
	for (const asset of ['scripts/Validate.cs', 'references/schema.xsd'])
		fs.copyFileSync(path.join(schema, asset), path.join(validation, path.basename(asset)));
	fs.appendFileSync(path.join(data, 'Program.cs'), '\n' + read(path.join(root, 'tests/fixtures/MappingContract.cs')));
	run('dotnet', build, data);
	const deploy = path.join(dir, 'tools', 'dotnet-deploy' + (process.platform === 'win32' ? '.exe' : ''));
	run('dotnet', ['tool', 'install', 'Zongsoft.Tools.Deployer', '--tool-path', path.dirname(deploy),
		'--configfile', config, '--version', versions.tools.Deployer]);
	const sample = read(path.join(style, 'Example.cs'));
	const begin = sample.indexOf('\t\tif(enabled)'), end = sample.indexOf('\n\t}', begin);
	assert(begin > 0 && end > begin);
	fs.copyFileSync(path.join(root, 'tests/fixtures/Count.cs'), path.join(style, 'Program.cs'));
	run('dotnet', [...build, '-p:OutputType=Exe'], style);
	run('dotnet', ['bin/Debug/net11.0/Example.dll'], style);
	return {
		option(code, answer, check) {
			fs.writeFileSync(path.join(app, 'plugins/Shop.option'), code);
			check('Shop.dll', () => assert.match(run('dotnet', ['Shop.dll'], app), /site=amber count=1/));
			check('IConfiguration', () => assert.match(answer, /Shop:general:site/));
		},
		mapping(code, answer, check) {
			const file = path.join(data, 'Catalog.mapping');
			fs.writeFileSync(file, code);
			check('XSD + key references', () => run('dotnet', ['run', '-p:PublishAot=false', '--file',
				'Validate.cs', '--', 'schema.xsd', file], validation));
			check('Catalog.dll + keys + property types', () =>
				assert.match(run('dotnet', ['bin/Debug/net11.0/Catalog.dll'], data), /ProductId,Name/));
			check('Schema', () => assert.match(answer.slice(answer.lastIndexOf('```') + 3), /\bProductId\s*,\s*Name\b/));
		},
		csharp(code, answer, check) {
			const body = code.split(/\r?\n/).map(line => line ? '\t\t' + line : '').join('\n');
			fs.writeFileSync(path.join(style, 'Example.cs'), sample.slice(0, begin) + body + sample.slice(end));
			check('strict build', () => run('dotnet', [...build, '--no-incremental', '-p:OutputType=Exe'], style));
			check('branch results', () => run('dotnet', ['bin/Debug/net11.0/Example.dll'], style));
			check('minimal block', () => assert.equal(code.split('{').length, 2));
		},
		deploy(code, answer, check) {
			const cwd = fs.mkdtempSync(path.join(dir, 'copy-'));
			const source = path.join(cwd, 'source');
			fs.mkdirSync(source);
			const literal = '<options><option path="/Billing"><general site="${site}" /></option></options>';
			fs.writeFileSync(path.join(source, 'Billing.option'), literal);
			fs.writeFileSync(path.join(source, 'Billing.deploy'), code);
			const args = ['--source:source', '--output:out', '--offline:true'];
			check('dry run + report', () => {
				run(deploy, [...args, '--dry-run', '--report:plan.json', 'Billing.deploy'], cwd);
				assert(fs.statSync(path.join(source, 'plan.json')).size);
				assert(!fs.existsSync(path.join(source, 'out')));
			});
			check('literal copy', () => {
				run(deploy, [...args, 'Billing.deploy'], cwd);
				assert.equal(read(path.join(source, 'out/plugins/Billing.option')), literal);
			});
		}
	};
}

async function verify(input, ...options) {
	const { file, plan, records, sourceHash, planHash } = evaluationInput(input, options);
	assert(plan.some(t => t.task.artifact), 'No artifact tasks selected');
	const dist = await testDistribution();
	const rows = [];
	sandbox(context => {
		const checks = fixtures(context, dist);
		for (const { id, task: { artifact } } of plan) {
			if (!artifact) continue;
			const output = records.get(id).output;
			const row = { id, artifact, passed: [], failed: null };
			let stage = 'extract';
			function check(name, fn) {
				stage = name;
				const result = fn();
				row.passed.push(name);
				return result;
			}
			try {
				const code = check(stage, () => extract(artifact, output));
				checks[artifact](code, output, check);
			} catch (error) {
				if (error.code && error.code !== 'ERR_ASSERTION') throw error;
				row.failed = stage;
				row.diagnostics = [...new Set(error.message.match(/\b(?:IDE|ZS|CS)\d{4}\b|unexpected-root|unknown-key|schema-mismatch/g) ?? [])];
			}
			rows.push(row);
			console.log(id, row.failed ? 'failed ' + row.failed : 'passed');
		}
	});
	const report = { sourceHash, planHash, versions, distribution: hash(read(path.join(dist, 'sources.lock.json'))), rows };
	fs.writeFileSync(file.replace(/\.json$/, '-verification.json'), JSON.stringify(report, null, 2));
	if (rows.some(r => r.failed && !r.id.endsWith('/baseline'))) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await verify(...process.argv.slice(2));
