import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { parse } from 'yaml';
import { marketplace, sources } from '../eng/distribution.mjs';
import { discoverSkills, parseSkill } from '../eng/skill.mjs';
import { root, skillFiles } from '../eng/resources.mjs';
import { sandbox } from '../eng/sandbox.mjs';

test('a single skills checkout builds and locks independently of sibling repositories', () => sandbox(({ dir, run, env }) => {
	env.GIT_ALLOW_PROTOCOL = 'file';
	const project = path.join(dir, 'skills');
	for (const file of ['eng', 'skills', 'shared', 'package.json', 'package-lock.json', 'node_modules/yaml', 'LICENSE', 'versions.json', 'sources.json', '.gitignore'])
		fs.cpSync(path.join(root, file), path.join(project, file), { recursive: true });
	const git = (...args) => run('git', args, project);
	// Mock only the network boundary. The fixture has no XSD file on disk.
	const fixture = '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>';
	const spec = JSON.parse(fs.readFileSync(path.join(project, 'sources.json')));
	for (const p of spec.plugins.filter(p => p.schema))
		p.schema.sha256 = createHash('sha256').update(fixture).digest('hex');
	fs.writeFileSync(path.join(project, 'sources.json'), JSON.stringify(spec, null, 2) + '\n');
	fs.writeFileSync(path.join(project, 'network.mjs'), `
		globalThis.fetch = async url => {
			if (!url.startsWith('https://raw.githubusercontent.com/Zongsoft/Framework/${spec.frameworkCommit}/'))
				throw new RangeError('Unexpected URL');
			if (url.endsWith('Zongsoft.Data.xsd') && process.env.FAILURE === 'missing')
				return new Response('', { status: 404 });
			return new Response(${JSON.stringify(fixture)} + (process.env.FAILURE === 'corrupt' ? ' ' : ''));
		};`);
	const generate = (mode, fail) => run(process.execPath, ['--import', './network.mjs', 'eng/catalog.mjs', mode], project, fail);
	const fixtures = discoverSkills(sources).map(({ name, plugin }) => ({
		...spec.plugins.find(p => p.name === plugin), skill: name
	}));
	const skillRoot = p => path.join(project, 'skills', p.skill);
	const descriptionOf = p => {
		const skill = fs.readFileSync(path.join(skillRoot(p), 'SKILL.md'), 'utf8');
		return parse(skill.split(/^---\r?$/m)[1]).description;
	};
	const packagedSkill = p => path.join('plugins', p.name, 'skills', p.skill);
	const pluginDescription = (p, ...added) => fixtures.filter(f => f.name === p.name)
		.map(f => f.skill).concat(added).sort().map(skill => descriptionOf({ skill })).join(' ');
	const first = fixtures.find(p => fs.existsSync(path.join(skillRoot(p), 'assets/Shop.plugin')));
	const source = path.join(skillRoot(first), 'SKILL.md');
	const schema = path.join(skillRoot(first), 'references/schema.xsd');
	const packaged = path.join(project, 'artifacts/build', packagedSkill(first), 'references/schema.xsd');
	assert(!fs.existsSync(schema));
	const validator = path.join(project, 'shared/Validate.cs');
	const consumers = fixtures.filter(p => p.shared?.['scripts/Validate.cs'] === 'shared/Validate.cs');
	assert.deepEqual([...new Set(consumers.map(p => p.name))].sort(), ['zongsoft', 'zongsoft-data']);
	const sample = 'assets/extra/demo.env.example';
	const excluded = ['assets/extra/.env', 'assets/extra/obj/Demo.cs', 'assets/extra/hidden.bin'];
	fs.mkdirSync(path.join(skillRoot(first), 'assets/extra/obj'), { recursive: true });
	fs.writeFileSync(path.join(skillRoot(first), sample), 'site=demo\r\n');
	for (const file of excluded) fs.writeFileSync(path.join(skillRoot(first), file), '\x00');
	function checkDistributionFiles(output) {
		const license = fs.readFileSync(path.join(project, 'LICENSE'), 'utf8');
		const versions = fs.readFileSync(path.join(project, 'versions.json'));
		const version = JSON.parse(versions).version;
		assert(!fs.existsSync(path.join(project, 'sources.lock.json')));
		assert(!fs.existsSync(path.join(project, marketplace)));
		assert(!fs.existsSync(path.join(project, 'plugins')));
		const dist = output && path.join(project, 'artifacts', output);
		const lock = output && JSON.parse(fs.readFileSync(path.join(dist, 'sources.lock.json')));
		if (output) {
			assert(!fs.existsSync(path.join(dist, 'skills')));
			assert(fs.existsSync(path.join(dist, packagedSkill(first), sample)));
			for (const file of excluded) {
				assert(!fs.existsSync(path.join(dist, packagedSkill(first), file)));
				assert(!lock.files[path.posix.join('plugins', first.name, 'skills', first.skill, file)]);
			}
			const catalog = JSON.parse(fs.readFileSync(path.join(dist, marketplace)));
			assert.equal(catalog.name, spec.marketplace);
			assert.deepEqual(catalog.plugins.map(p => [p.name, p.description, p.source.path]),
				spec.plugins.map(p => [p.name, pluginDescription(p), './plugins/' + p.name]));
			for (const file of [marketplace, 'install.ps1']) {
				const text = fs.readFileSync(path.join(dist, file), 'utf8').replaceAll('\r\n', '\n');
				assert.equal(lock.files[file].sha256, createHash('sha256').update(text).digest('hex'));
			}
		}
		for (const p of fixtures) {
			const base = 'plugins/' + p.name;
			const terms = base + '/skills/' + p.skill + '/LICENSE';
			const versionFile = base + '/versions.json';
			const manifest = base + '/.codex-plugin/plugin.json';
			assert(!fs.existsSync(path.join(skillRoot(p), 'LICENSE')));
			assert(!fs.existsSync(path.join(skillRoot(p), 'versions.json')));
			if (output) {
				for (const file of skillFiles(skillRoot(p))) {
					const input = `skills/${p.skill}/${file}`;
					const target = `${base}/${input}`;
					assert.equal(lock.files[target].source, input);
					assert.deepEqual(fs.readFileSync(path.join(dist, target)), fs.readFileSync(path.join(project, input)));
				}
				const content = fs.readFileSync(path.join(dist, manifest), 'utf8');
				assert.deepEqual(JSON.parse(content), {
					name: p.name, version, description: pluginDescription(p),
					author: { name: 'Zongsoft' }, license: 'MIT', skills: './skills/'
				});
				assert.equal(lock.files[manifest].sha256, createHash('sha256').update(content.replaceAll('\r\n', '\n')).digest('hex'));
				assert(fs.readFileSync(path.join(dist, versionFile)).equals(versions), versionFile);
				const text = fs.readFileSync(path.join(dist, terms), 'utf8');
				assert.equal(text.split(/\r?\n/)[2], spec.notices[p.notice]);
				assert.deepEqual(text.split(/\r?\n/).slice(3), license.split(/\r?\n/).slice(3));
			}
		}
		for (const p of consumers) {
			const copy = path.join(skillRoot(p), 'scripts/Validate.cs');
			assert(!fs.existsSync(copy), `Unexpected shared copy in source: ${copy}`);
			if (output) {
				const target = path.join(dist, packagedSkill(p), 'scripts/Validate.cs');
				assert(fs.readFileSync(target).equals(fs.readFileSync(validator)), target);
			}
		}
	}
	git('init', '-q', '-b', 'main');
	git('config', 'user.email', 'test@example.invalid');
	git('config', 'user.name', 'Fixture');
	git('config', 'url.' + pathToFileURL(project).href + '.insteadOf', 'https://github.com/Zongsoft/skills.git');

	generate('check');
	assert.match(generate('sync'), /marketplace\.json/);
	assert(!fs.existsSync(path.join(project, 'artifacts')));
	checkDistributionFiles();
	assert.match(generate('release', true), /clean, committed/);
	generate('build');
	checkDistributionFiles('build');
	assert.match(generate('sync'), /0 changed/);
	const extra = 'references/nested/added.md';
	const extraSource = path.join(skillRoot(first), extra);
	const extraOutput = path.join(project, 'artifacts/build', packagedSkill(first), extra);
	fs.mkdirSync(path.dirname(extraSource), { recursive: true });
	fs.writeFileSync(extraSource, 'token=simulated1234');
	assert.match(generate('check', true), /Review sensitive content/);
	fs.writeFileSync(extraSource, 'New public example\r\n');
	assert.match(generate('sync'), /references\/nested\/added\.md/);
	generate('build');
	checkDistributionFiles('build');
	assert.equal(fs.readFileSync(extraOutput, 'utf8'), 'New public example\r\n');
	fs.unlinkSync(extraSource);
	fs.appendFileSync(extraOutput, 'Edited copy');
	assert.match(generate('build', true), /modified artifact/);
	assert.match(fs.readFileSync(extraOutput, 'utf8'), /Edited copy/);
	fs.writeFileSync(extraOutput, 'New public example\r\n');
	generate('build');
	assert(!fs.existsSync(extraOutput));
	assert.match(generate('sync'), /0 changed/);
	const config = path.join(project, 'sources.json');
	for (const key of ['schema', 'shared']) {
		const missing = structuredClone(spec);
		delete missing.plugins.find(p => p.name === 'zongsoft')[key];
		fs.writeFileSync(config, JSON.stringify(missing));
		assert.match(generate('check', true), /Missing resource (references\/schema.xsd|scripts\/Validate.cs)/);
	}
	fs.writeFileSync(config, JSON.stringify(spec));
	const west = path.join(project, 'skills/configure-zongsoft-host/assets/sites/web/west/.env.example');
	fs.renameSync(west, west + '.bak');
	assert.match(generate('check', true), /Missing resource .*west/);
	fs.renameSync(west + '.bak', west);
	const legacy = structuredClone(spec);
	legacy.plugins[0].skill = first.skill;
	fs.writeFileSync(config, JSON.stringify(legacy));
	assert.match(generate('check', true), /Set metadata.plugin/);
	const empty = structuredClone(spec);
	empty.plugins.push({ name: 'unused-plugin', notice: 'framework' });
	fs.writeFileSync(config, JSON.stringify(empty));
	assert.match(generate('check', true), /No skills assigned to plugin unused-plugin/);
	const invalid = structuredClone(spec);
	invalid.plugins[0].notice = 'unknown';
	fs.writeFileSync(config, JSON.stringify(invalid));
	assert.match(generate('sync', true), /Invalid copyright notice/);
	const duplicateDescription = structuredClone(spec);
	duplicateDescription.plugins[0].description = 'This duplicate should fail validation.';
	fs.writeFileSync(config, JSON.stringify(duplicateDescription));
	assert.match(generate('check', true), /Set description only in skills/);
	fs.writeFileSync(config, JSON.stringify(spec));
	const original = fs.readFileSync(source, 'utf8');
	for (const [replacement, expected] of [
		['', /Expected metadata.plugin/],
		['  plugin: unknown', /Unknown plugin unknown/],
		['  plugin: zongsoft\r\n  plugin: zongsoft-data', /Invalid YAML/]
	]) {
		fs.writeFileSync(source, original.replace(/^  plugin: .+$/m, replacement));
		assert.match(generate('check', true), expected);
	}
	fs.writeFileSync(source, original.replace(/^name: .+$/m, 'name: wrong-folder'));
	assert.match(generate('check', true), /must match its directory/);
	fs.writeFileSync(source, original);

	// Add and reassign a second skill using only its front matter.
	const added = path.join(project, 'skills', 'another-example');
	fs.mkdirSync(added);
	const note = 'A second skill for testing plugin membership.';
	const originalConfig = fs.readFileSync(config);
	let previous;
	for (const owner of ['zongsoft', 'zongsoft-data']) {
		const header = ['---', 'description: ' + JSON.stringify(note), 'name: another-example', 'metadata:',
			'  plugin: ' + owner, '---', '', '# Another example', '', 'Check the provided example and report its result.', ''];
		fs.writeFileSync(path.join(added, 'SKILL.md'), header.join('\r\n'));
		generate('build');
		const base = path.join(project, 'artifacts/build/plugins', owner);
		const dest = path.join(base, 'skills/another-example');
		const manifest = JSON.parse(fs.readFileSync(path.join(base, '.codex-plugin/plugin.json')));
		const catalog = JSON.parse(fs.readFileSync(path.join(project, 'artifacts/build', marketplace)));
		assert.equal(manifest.description, pluginDescription({ name: owner }, 'another-example'));
		assert.equal(catalog.plugins.find(p => p.name === owner).description, manifest.description);
		for (const file of ['SKILL.md', 'scripts/Validate.cs', 'references/schema.xsd', 'LICENSE'])
			assert(fs.existsSync(path.join(dest, file)), file);
		if (previous) assert(!fs.existsSync(path.join(previous, 'SKILL.md')));
		previous = dest;
	}
	assert.deepEqual(fs.readFileSync(config), originalConfig);
	fs.renameSync(added, path.join(dir, 'removed-example'));
	generate('build');
	assert(!fs.existsSync(path.join(previous, 'LICENSE')));
	checkDistributionFiles('build');
	const replaceDescription = line => fs.writeFileSync(source, original.replace(/^description: .+$/m, () => line));
	for (const line of ['', 'description: ""', 'description: "                             "']) {
		replaceDescription(line);
		assert.match(generate('check', true), /description in skills/);
	}
	const updated = 'Create a "Shop" plugin for Zongsoft: 业务插件与选项。';
	replaceDescription('description: ' + JSON.stringify(updated));
	assert.equal(descriptionOf(first), updated);
	const changes = generate('sync');
	for (const file of [marketplace, 'sources.lock.json', 'plugins/' + first.name + '/.codex-plugin/plugin.json',
		'plugins/' + first.name + '/skills/' + first.skill + '/SKILL.md']) assert(changes.includes(file), file);
	assert.match(changes, /4 changed/);
	generate('build');
	checkDistributionFiles('build');
	assert.match(generate('sync'), /0 changed/);
	const versionsFile = path.join(project, 'versions.json');
	const versions = JSON.parse(fs.readFileSync(versionsFile));
	versions.version = '99.0.0-preview.7';
	versions.packages['Zongsoft.Core'] = '8.7.1';
	fs.writeFileSync(versionsFile, JSON.stringify(versions) + '\r\n');
	assert.match(generate('sync'), /versions\.json/);
	fs.appendFileSync(validator, '\r\n// Shared change\r\n');
	assert.match(generate('sync'), /scripts\/Validate\.cs/);
	fs.appendFileSync(source, '\r\nExample change\r\n');
	generate('sync');
	assert.match(fs.readFileSync(source, 'utf8'), /Example change/);
	checkDistributionFiles();
	assert.match(generate('sync'), /SKILL\.md/);
	assert(!fs.existsSync(schema));
	const oldLock = fs.readFileSync(path.join(project, 'artifacts/build/sources.lock.json'));
	const oldIndex = fs.readFileSync(path.join(project, 'artifacts/build', marketplace));
	env.FAILURE = 'missing';
	assert.match(generate('build', true), /Schema request failed: 404/);
	assert.deepEqual(fs.readFileSync(path.join(project, 'artifacts/build/sources.lock.json')), oldLock);
	assert.deepEqual(fs.readFileSync(path.join(project, 'artifacts/build', marketplace)), oldIndex);
	delete env.FAILURE;
	generate('build');
	checkDistributionFiles('build');
	assert.match(generate('sync'), /0 changed/);
	assert.equal(fs.readFileSync(packaged, 'utf8'), fixture);
	assert(!fs.existsSync(schema));
	env.FAILURE = 'corrupt';
	assert.match(generate('build', true), /XSD checksum mismatch/);
	assert.equal(fs.readFileSync(packaged, 'utf8'), fixture);
	delete env.FAILURE;
	for (const file of [path.join(packagedSkill(consumers[0]), 'scripts/Validate.cs'), 'plugins/zongsoft/.codex-plugin/plugin.json', marketplace, 'install.ps1']) {
		fs.appendFileSync(path.join(project, 'artifacts/build', file), '\r\n// Unexpected edit\r\n');
		assert(generate('sync').includes(file.split(path.sep).join('/')));
		generate('build');
		checkDistributionFiles('build');
	}

	git('add', '.');
	git('commit', '-qm', 'Reviewed fixture');
	generate('release');
	checkDistributionFiles('release');
	const receipt = JSON.parse(fs.readFileSync(path.join(project, 'artifacts/release/sources.lock.json')));
	assert.equal(receipt.sourceCommit, git('rev-parse', 'HEAD').trim());
	assert.equal(receipt.frameworkCommit, sources.frameworkCommit);
	const candidate = () => run(process.execPath, ['--input-type=module', '-e',
		"import { testDistribution } from './eng/catalog.mjs'; console.log(await testDistribution());"], project);
	env.ZONGSOFT_SKILLS_CANDIDATE = '1';
	assert(candidate().includes(path.join('artifacts', 'release')));
	for (const file of [path.join(packagedSkill(consumers[0]), 'scripts/Validate.cs'),
		'plugins/zongsoft/.codex-plugin/plugin.json', marketplace, 'install.ps1', 'sources.lock.json']) {
		const candidateFile = path.join(project, 'artifacts/release', file);
		const clean = fs.readFileSync(candidateFile);
		fs.appendFileSync(candidateFile, '# Changed after build');
		assert.throws(candidate, /Candidate differs/);
		fs.writeFileSync(candidateFile, clean);
	}
	assert(candidate().includes(path.join('artifacts', 'release')));
	delete env.ZONGSOFT_SKILLS_CANDIDATE;
	assert.equal(fs.readFileSync(path.join(project, 'artifacts/release', packagedSkill(first), 'references/schema.xsd'), 'utf8'), fixture);
	assert(!fs.existsSync(schema));
	fs.appendFileSync(source, '\r\nUncommitted\r\n');
	assert.match(generate('sync'), /SKILL\.md/);
	assert.match(generate('release', true), /clean, committed/);
	const duplicate = path.join(skillRoot(consumers[0]), 'scripts/Validate.cs');
	fs.mkdirSync(path.dirname(duplicate), { recursive: true });
	fs.copyFileSync(validator, duplicate);
	assert.match(generate('sync', true), /Duplicate file scripts\/Validate\.cs/);
}));

test('scan only distributable skill files in deterministic order', () => sandbox(({ dir }) => {
	const skill = path.join(dir, 'example');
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
	const outside = path.join(dir, 'external');
	fs.mkdirSync(outside);
	fs.symlinkSync(outside, path.join(skill, 'references', 'external'), process.platform === 'win32' ? 'junction' : 'dir');
	assert.throws(() => skillFiles(skill), /Links are forbidden/);
}));

test('skill metadata accepts reordered YAML, rejects duplicates, long descriptions and empty instructions', () => {
	const plugins = new Set(['zongsoft']);
	const sample = (description, markdown = '# Title\n\nValidate the sample.') => [
		'---', 'metadata:', '  plugin: zongsoft', 'description: ' + description, 'name: example', '---', '', markdown
	].join('\n');
	const parse = source => parseSkill('example', source, plugins);
	assert.equal(parse(sample('>-\n  Diagnose startup errors and\n  verify the repair.')).description,
		'Diagnose startup errors and verify the repair.');
	assert.equal(parse(sample('a'.repeat(1024))).description.length, 1024);
	for (const value of ['a'.repeat(1025), 'Diagnose errors involving Vector<T>', 'false', '[]'])
		assert.throws(() => parse(sample(value)), /Invalid description/);
	const description = 'Inspect the sample and check for errors.';
	for (const text of ['# Only a heading', '# Heading\n\n## Empty', '# Heading\n' + 'Test.\n'.repeat(499)])
		assert.throws(() => parse(sample(description, text)), /title and instructions/);
	assert.throws(() => parse(sample(description + '\nname: duplicate')), /Invalid YAML/);
});
