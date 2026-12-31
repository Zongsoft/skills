import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { zipSync } from 'fflate';
import { parse } from 'yaml';
import { run, assemble, marketplace, sources, versions } from '../eng/build.js';
import { extractSchema, extractReference, discoverSkills, publishedName, inspect, parseSkill, root, safe, skillFiles, validateReferences } from '../eng/resources.js';

test('validate source inputs without generated metadata', () => run('check'));

test('keep every example package reference aligned with versions.json', () => {
	const seen = new Set();
	for (const [file, text] of assemble().files) {
		if (!file.endsWith('.csproj')) continue;
		for (const [, id, version] of text.matchAll(/<PackageReference\s+Include="([^"]+)"\s+Version="([^"]+)"/g)) {
			assert.equal(version, versions.packages[id], file + ' references ' + id);
			seen.add(id);
		}
	}
	assert.deepEqual(seen, new Set(Object.keys(versions.packages)));
});

test('derive each schema from the configured NuGet package independently of Git revisions', () => {
	const { receipt } = assemble();
	for (const [skill, id] of [['framework-data', 'Zongsoft.Data'], ['framework-plugins', 'Zongsoft.Plugins']]) {
		const key = id.toLowerCase(), version = versions.packages[id];
		const entry = receipt.files['plugins/zongsoft/skills/zongsoft-' + skill + '/references/schema.xsd'];
		assert.deepEqual(entry, { source: `https://api.nuget.org/v3-flatcontainer/${key}/${version}/${key}.${version}.nupkg`,
			...sources.skills[skill].schema, version, path: 'schemas/' + id + '.xsd' });
	}
	const swapped = structuredClone(sources);
	swapped.skills['framework-data'].schema.package = 'Zongsoft.Plugins';
	assert.throws(() => assemble(swapped), /Unexpected schema package/);
});

test('read only the exact NuGet schema member and normalize its text', () => {
	const file = 'schemas/Zongsoft.Data.xsd';
	const xml = '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>';
	const archive = zipSync({ [file]: Buffer.from('\uFEFF' + xml + '\r\n'), 'other.xsd': Buffer.from('ignored') });
	assert.equal(extractSchema(archive, file), xml + '\n');
	assert.throws(() => extractSchema(archive, 'schemas/Zongsoft.Plugins.xsd'), /Missing NuGet schema/);
	assert.throws(() => extractSchema(archive, 'other.xsd'), /Invalid XSD/);
});

test('use short source names and prefix distributed skill names and references exactly once', () => {
	assert.equal(publishedName('a'.repeat(55)).length, 64);
	for (const invalid of ['zongsoft-example', 'a'.repeat(56), 'a_b', 'Example'])
		assert.throws(() => publishedName(invalid), /Invalid short skill name/);
	const { files, receipt } = assemble();
	assert.deepEqual(Object.keys(receipt.commits).sort(), ['framework', 'guidelines', 'hosting', 'tools']);
	const manifest = JSON.parse(files.get('plugins/zongsoft/.codex-plugin/plugin.json'));
	const market = JSON.parse(files.get(marketplace));
	assert.deepEqual(market.plugins.map(p => [p.name, p.description, p.source.path]), [['zongsoft', sources.description, './plugins/zongsoft']]);
	assert.equal(manifest.name, 'zongsoft');
	assert.equal(manifest.description, sources.description);
	assert.equal(manifest.skills, './skills/');
	for (const { name } of discoverSkills()) {
		const target = 'plugins/zongsoft/skills/zongsoft-' + name + '/SKILL.md';
		assert.equal(receipt.files[target].source, 'skills/' + name + '/SKILL.md');
		const header = parse(files.get(target).split('\n---\n')[0]);
		assert.equal(header.name, 'zongsoft-' + name);
		assert.equal(header.metadata?.plugin, undefined);
		assert.notEqual(header.description, manifest.description);
	}
	const app = files.get('plugins/zongsoft/skills/zongsoft-framework-plugins/SKILL.md');
	assert(app.includes('$zongsoft-hosting') && app.includes('$zongsoft-tools'));
	assert(!app.includes('zongsoft-zongsoft-'));
});

test('reject nonportable input and path traversal', () => {
	for (const name of ['../source', 'path/../config', 'AGENTS.md', '.env', '/temp', 'C:/foo', 'a\\b'])
		assert.throws(() => safe(root, name));
	for (const text of ['file:///tmp/a', 'C:\\example\\folder', 'token=simulated1234', '{"api_key": "example123"}'])
		assert.throws(() => inspect('fixture', text));
});

test('validate local and generated paths together before writing', () => {
	const files = new Map([['SKILL.md', '[Guides](references/)'], ['references/nested/guide.md', '[Example](../../assets/)']]);
	const shared = ['assets/Demo.cs'];
	validateReferences('example', files, shared);
	for (const file of ['assets/Demo.cs', 'assets/demo.cs', 'assets/Demo.cs/child.txt'])
		assert.throws(() => validateReferences('example', files, [...shared, file]), /Duplicate file|conflicts with directory/);
	files.set('references/nested/guide.md', '[Absolute](/guide.md)');
	assert.throws(() => validateReferences('example', files, shared), /relative link/);
});

test('scan only distributable skill files in deterministic order', t => {
	const skill = fs.mkdtempSync(path.join(os.tmpdir(), 'zs-skill-'));
	t.after(() => fs.rmSync(skill, { recursive: true, force: true }));
	const write = name => {
		const file = path.join(skill, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, 'Example');
	};
	const expected = ['SKILL.md', 'assets/a/b/Demo.cs', 'assets/.env.example', 'assets/demo.env.example',
		'assets/A.option.template', 'references/more/guide.md', 'scripts/Check.cs'];
	for (const file of [
		'notes.md', 'AGENTS.md', 'scratch/guide.md', 'assets/AGENTS.md', 'assets/.env', 'assets/.env.local',
		'assets/private.env', 'assets/private.env.txt', 'assets/.git/config.md', 'assets/.hidden.txt', 'assets/key.pem',
		'assets/app.dll', 'assets/bin/Generated.cs', 'assets/demo/obj/AssemblyInfo.cs', 'assets/node_modules/a/file.md',
		'assets/out/report.txt', 'references/schema.xsd', 'references/Example.cs', 'scripts/draft.md'
	]) write(file);
	assert.throws(() => skillFiles(skill), /Missing SKILL.md/);
	for (const file of expected) write(file);
	assert.deepEqual(skillFiles(skill), expected.sort());
});

test('skill metadata accepts reordered YAML, rejects duplicates, long descriptions and empty instructions', () => {
	const sample = (description, markdown = '# Title\n\nValidate the sample.') => [
		'---', 'description: ' + description, 'name: example', '---', '', markdown
	].join('\n');
	const parse = source => parseSkill('example', source);
	assert.equal(parse(sample('>-\n  Diagnose startup errors and\n  verify the repair.')).description,
		'Diagnose startup errors and verify the repair.');
	assert.equal(parse(sample('a'.repeat(1024))).description.length, 1024);
	for (const value of ['𠀀'.repeat(24), 'a'.repeat(1025), 'Diagnose errors involving Vector<T>', 'false', '[]'])
		assert.throws(() => parse(sample(value)), /Invalid description/);
	const description = 'Inspect the sample and check for errors.';
	for (const text of ['# Only a heading', '# Heading\n\n## Empty', '# Heading\n' + 'Test.\n'.repeat(499)])
		assert.throws(() => parse(sample(description, text)), /title and instructions/);
	assert.throws(() => parse(sample(description + '\nname: duplicate')), /Invalid YAML/);
});

test('extract only reviewed sections, allowing fenced examples but no checkout dependencies', () => {
	const entry = { path: 'Zongsoft.Plugins/SKILL.md', sections: ['Contract'] };
	const extract = body => extractReference(body, entry, 'a'.repeat(40));
	const fixture = '## Setup\nRead AGENTS.md\n### Contract\n[Main](plugins/Main.plugin)\n~~~text\n### Example\n~~~\n## Tests\nLocal only';
	const result = extract(fixture);
	assert(result.includes('Zongsoft.Plugins/plugins/Main.plugin)') && result.includes('### Example'));
	assert.doesNotMatch(result, /Local only|AGENTS/);
	assert.throws(() => extract('### Changed\nExample'), /Missing or empty/);
	assert.throws(() => extract(fixture + '\n### Contract\nExample'), /Duplicate section/);
	assert.throws(() => extract('### Contract\n[Source](src/File.cs)'), /Missing resource/);
	assert.throws(() => extract('### Contract\nRead AGENTS.md'), /Repository-only/);
	assert.throws(() => extract('### Contract\n~~~xml'), /Unclosed/);
	assert.throws(() => extract('### Contract\ntoken=simulated1234'), /Review sensitive content/);
});

test('excerpt boundaries honor indented headings and optional closing hashes', () => {
	const entry = { path: 'Zongsoft.Data/SKILL.md', sections: ['Contract'] };
	const text = '  ## Contract ##\nFor consumers\n   ### Internal\nUnselected content';
	const extract = body => extractReference(body, entry, 'a'.repeat(40));
	assert.match(extract(text), /For consumers\n$/);
	assert.throws(() => extract(text + '\n###\tContract\nOther text'), /Duplicate section/);
});

test('pin document links, preserve fenced examples and leave out unselected subsections', () => {
	const ref = { path: 'packager/README.zh-Hans.md', sections: ['Host', 'C#'] };
	const commit = 'b'.repeat(40);
	const base = 'https://github.com/Zongsoft/tools/blob/' + commit + '/';
	const text = ['## Host', '[Runtime](#runtime)', '[Next](../containerizer/README.zh-Hans.md)',
		'<a id="next"></a>', '### Omitted', 'Local setup', '#### C#', '~~~text', '### Host', '`README.zh-Hans.md`', '~~~'].join('\n');
	const result = extractReference(text, ref, commit, 'tools');
	assert(result.includes(base + ref.path + '#runtime'));
	assert(result.includes(base + 'containerizer/README.zh-Hans.md'));
	assert(result.includes('### Host\n`README.zh-Hans.md`'));
	assert.doesNotMatch(result, /Local setup|<a id=/);
	assert.throws(() => extractReference(text.replace('../containerizer', '../../other'), ref, commit, 'tools'), /outside repository/);
});
