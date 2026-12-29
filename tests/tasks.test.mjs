import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { stage } from '../eng/eval-codex.mjs';
import { loadSuites } from '../eng/evaluations.mjs';
import { run, testDistribution } from '../eng/catalog.mjs';
import { inspect, safe, root } from '../eng/resources.mjs';
import { exampleSkill, sandbox } from '../eng/sandbox.mjs';

test('validate source inputs without generated metadata', () => run('check'));

test('reject nonportable input and path traversal', () => {
	for (const name of ['../source', 'path/../config', 'AGENTS.md', '.env', '/temp', 'C:/foo', 'a\\b'])
		assert.throws(() => safe(root, name));
	for (const text of ['file:///tmp/a', 'C:\\example\\folder', 'token=simulated1234'])
		assert.throws(() => inspect('fixture', text));
});

const distribution = await testDistribution();
test('distribution includes a pinned marketplace', () => {
	const lock = JSON.parse(fs.readFileSync(path.join(distribution, 'sources.lock.json')));
	assert.match(lock.frameworkCommit, /^[0-9a-f]{40}$/);
	assert(lock.files['.agents/plugins/marketplace.json']);
});

test('model trials keep the baseline empty and stage only distributed skills', () => sandbox(({ dir }) => {
	const before = process.env.CODEX_HOME;
	assert.equal(stage(dir, distribution, 'baseline').size, 0);
	assert(!fs.existsSync(path.join(dir, '.agents')));
	const skills = stage(dir, distribution, 'automatic');
	assert.deepEqual([...skills.keys()].sort(), loadSuites().map(s => s.name).sort());
	const app = path.join(dir, '.agents/skills/build-zongsoft-app');
	for (const file of ['SKILL.md', 'scripts/Validate.cs', 'references/schema.xsd'])
		assert(fs.existsSync(path.join(app, file)));
	assert(!skills.get('build-zongsoft-app').get('SKILL.md').includes('description:'));
	assert(skills.get('model-zongsoft-data').has('references/transactions.md'));
	assert(!skills.get('model-zongsoft-data').has('references/schema.xsd'));
	assert.equal(process.env.CODEX_HOME, before);
}));

test('validate packaged examples and reproduce XSD blind spots', () => sandbox(({ dir, run }) => {
	const resource = (name, file) => {
		const plugin = path.join(distribution, 'plugins', name);
		return path.join(exampleSkill(plugin, name === 'zongsoft' ? 'Shop.plugin' : 'Catalog.mapping'), file);
	};
	const validator = resource('zongsoft', 'scripts/Validate.cs');
	fs.copyFileSync(validator, path.join(dir, 'Program.cs'));
	fs.writeFileSync(path.join(dir, 'Check.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net11.0</TargetFramework><OutputType>Exe</OutputType><Nullable>enable</Nullable></PropertyGroup></Project>');
	run('dotnet', ['build', '--configfile', 'NuGet.Config', '--disable-build-servers']);
	const write = (file, text) => fs.writeFileSync(path.join(dir, file), text);
	const validate = (name, args, fail = false) => run('dotnet', ['bin/Debug/net11.0/Check.dll', resource(name, 'references/schema.xsd'), ...args], dir, fail);
	const plugin = (...args) => validate('zongsoft', ...args);
	const mapping = (...args) => validate('zongsoft-data', ...args);
	const shop = resource('zongsoft', 'assets/Shop.plugin');
	write('main.plugin', '<plugin name="Main" />');
	plugin([shop, 'main.plugin']);
	plugin([shop, '--xsd-only']);
	assert.match(plugin([shop], true), /missing-plugin Main/);
	assert.match(plugin([shop, shop], true), /duplicate-plugin Shop/);
	write('cycle.plugin', '<plugin name="Main"><manifest><dependencies><dependency name="Shop"/></dependencies></manifest></plugin>');
	assert.match(plugin([shop, 'cycle.plugin'], true), /dependency-cycle/);
	const catalog = resource('zongsoft-data', 'assets/Catalog.mapping');
	const xml = fs.readFileSync(catalog, 'utf8');
	mapping([catalog]);
	write('bad.mapping', xml.replace('member name="ProductId"', 'member name="MissingId"'));
	mapping(['bad.mapping','--xsd-only']);
	assert.match(mapping(['bad.mapping'], true), /unknown-key MissingId/);
	write('bad.mapping', xml.replace('type="uint"', 'bad="uint"'));
	assert.match(mapping(['bad.mapping'], true), /invalid-input/);
	write('wrong.xml', '<schema xmlns="urn:unexpected" />');
	for (const flags of [[], ['--xsd-only']]) {
		assert.match(plugin(['bad.mapping', ...flags], true), /schema-mismatch schema/);
		assert.match(mapping(['main.plugin', ...flags], true), /schema-mismatch plugin/);
		assert.match(mapping(['wrong.xml', ...flags], true), /unexpected-root schema/);
	}
	write('dtd.plugin', '<!DOCTYPE plugin [<!ENTITY a "Main">]><plugin name="&a;"/>');
	assert.match(plugin(['dtd.plugin'], true), /invalid-input/);
}));
