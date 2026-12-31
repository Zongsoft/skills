import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { zipSync } from 'fflate';
import { parse } from 'yaml';
import { marketplace, sources, testDistribution } from '../eng/build.js';
import { extractReference, hash, discoverSkills, root, skillFiles } from '../eng/resources.js';
import { stage } from './evaluations/codex.js';
import { skillPath, sandbox } from './sandbox.js';

test('a single skills checkout builds and locks independently of sibling repositories', () => sandbox(({ dir, run, env }) => {
	env.GIT_ALLOW_PROTOCOL = 'file';
	const project = path.join(dir, 'skills');
	for (const file of ['eng', 'skills', 'shared', 'package.json', 'package-lock.json', 'node_modules/yaml', 'node_modules/fflate', 'LICENSE', 'versions.json', 'sources.json', '.gitignore'])
		fs.cpSync(path.join(root, file), path.join(project, file), { recursive: true });
	const git = (...args) => run('git', args, project);
	// Mock only the network boundary. The fixture has no XSD file on disk.
	const fixture = '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>';
	const spec = JSON.parse(fs.readFileSync(path.join(project, 'sources.json')));
	const documents = {}, archives = {};
	const baseline = JSON.parse(fs.readFileSync(path.join(project, 'versions.json'))).packages;
	for (const [name, skill] of Object.entries(spec.skills)) {
		const repo = name.split('-')[0];
		const github = repo === 'framework' ? 'Framework' : repo;
		const base = 'https://raw.githubusercontent.com/Zongsoft/' + github + '/' + spec.commits[repo] + '/';
		if (skill.schema) {
			const id = skill.schema.package, key = id.toLowerCase(), version = baseline[id];
			const bytes = zipSync({ ['schemas/' + id + '.xsd']: Buffer.from(fixture) });
			skill.schema.packageSha256 = hash(bytes);
			skill.schema.sha256 = hash(fixture);
			archives['https://api.nuget.org/v3-flatcontainer/' + key + '/' + version + '/' + key + '.' + version + '.nupkg'] = Buffer.from(bytes).toString('base64');
		}
		for (const reference of Object.values(skill.references)) {
			const body = ['# Setup', 'Read AGENTS.md', ...reference.sections.flatMap(s => ['### ' + s, 'Example ' + s]), '## End', 'Not for distribution'].join('\n');
			documents[base + reference.path] = body;
			reference.sourceSha256 = hash(body);
			reference.sha256 = hash(extractReference(body, reference, spec.commits[repo], repo));
		}
	}
	fs.writeFileSync(path.join(project, 'sources.json'), JSON.stringify(spec, null, 2) + '\n');
	fs.writeFileSync(path.join(project, 'network.js'), `
		const documents = ${JSON.stringify(documents)};
		const archives = ${JSON.stringify(archives)};
		globalThis.fetch = async url => {
			if (Object.hasOwn(archives, url)) {
				if (process.env.FRAMEWORK_PIN || process.env.REFRESH) throw new RangeError('Git refresh contacted NuGet');
				if (process.env.FAILURE === 'missing') return new Response('', { status: 404 });
				const bytes = Buffer.from(archives[url], 'base64');
				if (process.env.FAILURE === 'corrupt') bytes[0] ^= 1;
				return new Response(bytes);
			}
			if (process.env.SCHEMAS_ONLY) throw new RangeError('Schema refresh contacted GitHub');
			if (process.env.REFRESH) {
				const expected = 'https://raw.githubusercontent.com/Zongsoft/hosting/' + process.env.REFRESH + '/README.zh-Hans.md';
				if (url !== expected) throw new RangeError('Unexpected refresh URL');
				return new Response(documents['https://raw.githubusercontent.com/Zongsoft/hosting/${spec.commits.hosting}/README.zh-Hans.md'] + ' ');
			}
			if (process.env.FRAMEWORK_PIN) url = url.replace('/Framework/' + process.env.FRAMEWORK_PIN + '/', '/Framework/${spec.commits.framework}/');
			if (!Object.hasOwn(documents, url)) throw new RangeError('Unexpected URL');
			const tamper = process.env.FAILURE === 'reference' && url.endsWith('/RULES.zh-Hans.md');
			return new Response(documents[url] + (tamper ? ' ' : ''));
		};`);
	const generate = (mode, fail, ...args) => run(process.execPath, ['--import', './network.js', 'eng/build.js', mode, ...args], project, fail);
	const fixtures = discoverSkills().map(s => s.name);
	const skillRoot = name => path.join(project, 'skills', name);
	const expand = text => fixtures.reduce((text, id) => text.replaceAll('$' + id, '$zongsoft-' + id), text);
	const packagedSkill = name => 'plugins/zongsoft/skills/zongsoft-' + name;
	const first = 'framework-plugins';
	const source = path.join(skillRoot(first), 'SKILL.md');
	const schema = path.join(skillRoot(first), 'references/schema.xsd');
	const packaged = path.join(project, 'artifacts/build', packagedSkill(first), 'references/schema.xsd');
	assert(!fs.existsSync(schema));
	const validator = path.join(project, 'shared/Validate.cs');
	const sample = 'assets/extra/demo.env.example';
	const excluded = ['assets/extra/.env', 'assets/extra/obj/Demo.cs', 'assets/extra/hidden.bin'];
	fs.mkdirSync(path.join(skillRoot(first), 'assets/extra/obj'), { recursive: true });
	fs.writeFileSync(path.join(skillRoot(first), sample), 'site=demo\r\n');
	for (const file of excluded) fs.writeFileSync(path.join(skillRoot(first), file), '\x00');
	function checkDistributionFiles(output) {
		for (const file of ['sources.lock.json', marketplace, 'plugins'])
			assert(!fs.existsSync(path.join(project, file)));
		for (const name of fixtures)
			for (const file of ['LICENSE', 'versions.json', 'scripts/Validate.cs'])
				assert(!fs.existsSync(path.join(skillRoot(name), file)));
		if (!output) return;

		const dist = path.join(project, 'artifacts', output);
		const base = 'plugins/zongsoft';
		const read = file => fs.readFileSync(path.join(dist, file), 'utf8');
		const lock = JSON.parse(read('sources.lock.json'));
		assert.deepEqual(fs.readdirSync(dist).sort(), ['.agents', 'LICENSE', 'plugins', 'sources.lock.json']);
		assert.deepEqual(fs.readdirSync(path.join(dist, 'plugins')), ['zongsoft']);
		assert.deepEqual(fs.readdirSync(path.join(dist, base, 'skills')).sort(), fixtures.map(n => 'zongsoft-' + n));
		assert(fs.existsSync(path.join(dist, packagedSkill(first), sample)));
		for (const file of excluded) {
			assert(!fs.existsSync(path.join(dist, packagedSkill(first), file)));
			assert(!lock.files[packagedSkill(first) + '/' + file]);
		}
		const catalog = JSON.parse(read(marketplace));
		assert.equal(catalog.name, spec.marketplace);
		assert.deepEqual(catalog.plugins.map(p => [p.name, p.description, p.source.path]),
			[['zongsoft', spec.description, './plugins/zongsoft']]);
		const manifest = base + '/.codex-plugin/plugin.json';
		const versions = fs.readFileSync(path.join(project, 'versions.json'), 'utf8');
		assert.equal(read(base + '/versions.json'), versions);
		assert.deepEqual(JSON.parse(read(manifest)), {
			name: 'zongsoft', version: JSON.parse(versions).version, description: spec.description,
			author: { name: 'Zongsoft' }, license: 'MIT', skills: './skills/'
		});
		for (const [file, entry] of Object.entries(lock.files))
			assert.equal(entry.sha256, hash(read(file).replaceAll('\r\n', '\n')), file);

		const license = fs.readFileSync(path.join(project, 'LICENSE'), 'utf8');
		for (const name of fixtures) {
			const folder = packagedSkill(name);
			const config = spec.skills[name] ?? {};
			const notice = spec.notices[config.notice];
			assert.equal(read(folder + '/LICENSE'), notice ? license.replace(/^Copyright .+$/m, () => notice) : license);
			for (const file of skillFiles(skillRoot(name))) {
				const input = 'skills/' + name + '/' + file;
				const target = folder + '/' + file;
				assert.equal(lock.files[target].source, input);
				const actual = read(target);
				const original = fs.readFileSync(path.join(project, input), 'utf8');
				if (file === 'SKILL.md') {
					const [, from, content] = original.split(/^---\r?$/m);
					const [, header, body] = actual.split(/^---\r?$/m);
					const fields = parse(from);
					assert.deepEqual(parse(header), { ...fields, name: 'zongsoft-' + name, description: expand(fields.description) });
					assert.equal(body, expand(content));
				} else assert.equal(actual, file.startsWith('references/') && file.endsWith('.md') ? expand(original) : original);
			}
			for (const file of ['scripts/Validate.cs', 'references/schema.xsd'])
				assert.equal(fs.existsSync(path.join(dist, folder, file)), !!config.schema);
			if (config.schema) assert.equal(read(folder + '/scripts/Validate.cs'), fs.readFileSync(validator, 'utf8'));
			assert.deepEqual(Object.keys(lock.files).filter(f => f.startsWith(folder + '/') && lock.files[f].sections).sort(),
				Object.keys(config.references ?? {}).map(id => folder + '/references/' + id + '.md').sort());
		}
	}
	git('init', '-q', '-b', 'main');
	git('config', 'user.email', 'test@example.invalid');
	git('config', 'user.name', 'Fixture');
	git('config', 'url.' + pathToFileURL(project).href + '.insteadOf', 'https://github.com/Zongsoft/skills.git');

	generate('check');
	assert.match(generate('sources', true, 'tools', 'hosting'), /Unexpected command arguments/);
	assert.match(generate('sync'), /marketplace\.json/);
	assert(!fs.existsSync(path.join(project, 'artifacts')));
	checkDistributionFiles();
	assert.match(generate('release', true), /clean, committed/);
	generate('build');
	checkDistributionFiles('build');
	assert.match(generate('sync'), /0 changed/);
	// Old previews may contain retired files. Never prune an edited copy.
	const build = path.join(project, 'artifacts/build');
	const lockFile = path.join(build, 'sources.lock.json');
	const old = JSON.parse(fs.readFileSync(lockFile));
	const retired = 'plugins/zongsoft-data/';
	for (const [file, source] of [['.codex-plugin/plugin.json', 'sources.json'], ['versions.json', 'versions.json']]) {
		const target = path.join(build, retired, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, '{}');
		old.files[retired + file] = { source, sha256: hash('{}') };
	}
	const legacy = path.join(build, 'install.ps1');
	old.files['install.ps1'] = { source: 'eng/install.ps1', sha256: hash('original') };
	fs.writeFileSync(lockFile, JSON.stringify(old));
	fs.writeFileSync(legacy, 'edited');
	assert.match(generate('build', true), /modified artifact: install\.ps1/);
	assert.equal(fs.readFileSync(legacy, 'utf8'), 'edited');
	fs.writeFileSync(legacy, 'original');
	const retiredVersion = path.join(build, retired, 'versions.json');
	fs.appendFileSync(retiredVersion, 'edited');
	assert.match(generate('build', true), /modified artifact/);
	assert(fs.existsSync(path.join(build, retired, '.codex-plugin/plugin.json')));
	fs.writeFileSync(retiredVersion, '{}');
	generate('build');
	assert(!fs.existsSync(legacy));
	assert(!fs.existsSync(path.join(build, retired)));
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
	const missing = structuredClone(spec);
	delete missing.skills[first].schema;
	fs.writeFileSync(config, JSON.stringify(missing));
	assert.match(generate('check', true), /Missing resource (references\/schema.xsd|scripts\/Validate.cs)/);
	fs.writeFileSync(config, JSON.stringify(spec));
	const west = path.join(project, 'skills/hosting/assets/sites/web/west/.env.example');
	fs.renameSync(west, west + '.bak');
	assert.match(generate('check', true), /Missing resource .*west/);
	fs.renameSync(west + '.bak', west);
	const invalid = structuredClone(spec);
	invalid.skills.unknown = {};
	fs.writeFileSync(config, JSON.stringify(invalid));
	assert.match(generate('check', true), /Unknown skill in sources.json/);
	delete invalid.skills.unknown;
	invalid.skills[first].notice = 'unknown';
	fs.writeFileSync(config, JSON.stringify(invalid));
	assert.match(generate('check', true), /Unexpected upstream resource/);
	fs.writeFileSync(config, JSON.stringify(spec));
	const original = fs.readFileSync(source, 'utf8');
	fs.writeFileSync(source, original.replace(/^name: .+$/m, 'name: wrong-folder'));
	assert.match(generate('check', true), /must match its directory/);
	fs.writeFileSync(source, original);

	// A local skill without external resources needs no entry in sources.json.
	const added = skillRoot('another-example');
	fs.mkdirSync(added);
	const header = ['---', 'description: Check a local example with $guidelines.', 'name: another-example', '---',
		'', '# Another example', '', 'Use $guidelines to check the example. Keep $live and ordinary guidelines.', ''];
	fs.writeFileSync(path.join(added, 'SKILL.md'), header.join('\r\n'));
	generate('build');
	const dest = path.join(project, 'artifacts/build', packagedSkill('another-example'));
	assert.deepEqual(fs.readdirSync(dest).sort(), ['LICENSE', 'SKILL.md']);
	const published = fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8');
	assert(published.includes('Use $zongsoft-guidelines to check the example. Keep $live and ordinary guidelines.'));
	assert.deepEqual(JSON.parse(fs.readFileSync(config)), spec);
	fs.renameSync(added, path.join(dir, 'removed-example'));
	generate('build');
	assert(!fs.existsSync(dest));
	checkDistributionFiles('build');
	const replaceDescription = line => fs.writeFileSync(source, original.replace(/^description: .+$/m, () => line));
	for (const line of ['', 'description: ""', 'description: "                             "']) {
		replaceDescription(line);
		assert.match(generate('check', true), /description in skills/);
	}
	replaceDescription('description: ' + 'a'.repeat(1010) + ' $guidelines');
	assert.match(generate('check', true), /Published description too long/);
	const updated = 'Create a "Shop" plugin for Zongsoft: 业务插件与选项。';
	replaceDescription('description: ' + JSON.stringify(updated));
	const changes = generate('sync');
	assert(changes.includes(packagedSkill(first) + '/SKILL.md') && changes.includes('sources.lock.json'));
	assert.match(changes, /2 changed/);
	assert.doesNotMatch(changes, /marketplace\.json|plugin\.json/);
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
	const excerpt = path.join(project, 'artifacts/build', packagedSkill(first), 'references/plugins.md');
	const previousExcerpt = fs.readFileSync(excerpt, 'utf8');
	assert.match(previousExcerpt, /Example 易混淆契约/);
	assert.doesNotMatch(previousExcerpt, /AGENTS|scaffolding|Not for distribution/);
	env.FAILURE = 'reference';
	assert.match(generate('build', true), /Markdown checksum mismatch: guidelines/);
	assert.equal(fs.readFileSync(excerpt, 'utf8'), previousExcerpt);
	assert.deepEqual(fs.readFileSync(path.join(project, 'artifacts/build/sources.lock.json')), oldLock);
	delete env.FAILURE;
	const bad = structuredClone(spec);
	bad.skills[first].references.plugins.sha256 = '0'.repeat(64);
	fs.writeFileSync(config, JSON.stringify(bad));
	assert.match(generate('build', true), /Excerpt checksum mismatch/);
	fs.writeFileSync(config, JSON.stringify(spec));
	const conflict = path.join(skillRoot(first), 'references/plugins.md');
	fs.mkdirSync(path.dirname(conflict), { recursive: true });
	fs.writeFileSync(conflict, 'Do not overwrite');
	assert.match(generate('check', true), /Duplicate file references\/plugins.md/);
	fs.unlinkSync(conflict);
	env.FAILURE = 'missing';
	assert.match(generate('build', true), /Upstream request failed: 404/);
	assert.deepEqual(fs.readFileSync(path.join(project, 'artifacts/build/sources.lock.json')), oldLock);
	assert.deepEqual(fs.readFileSync(path.join(project, 'artifacts/build', marketplace)), oldIndex);
	delete env.FAILURE;
	generate('build');
	checkDistributionFiles('build');
	assert.match(generate('sync'), /0 changed/);
	assert.equal(fs.readFileSync(packaged, 'utf8'), fixture);
	assert(!fs.existsSync(schema));
	env.FAILURE = 'corrupt';
	assert.match(generate('build', true), /NuGet package checksum mismatch/);
	delete env.FAILURE;
	const stale = structuredClone(spec);
	stale.skills[first].schema.sha256 = '0'.repeat(64);
	fs.writeFileSync(config, JSON.stringify(stale));
	assert.match(generate('build', true), /XSD checksum mismatch/);
	env.SCHEMAS_ONLY = '1';
	generate('schemas');
	delete env.SCHEMAS_ONLY;
	assert.deepEqual(JSON.parse(fs.readFileSync(config)), spec);
	assert.equal(fs.readFileSync(packaged, 'utf8'), fixture);
	for (const file of [path.join(packagedSkill(first), 'scripts/Validate.cs'), 'plugins/zongsoft/.codex-plugin/plugin.json', marketplace]) {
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
	assert.deepEqual(receipt.commits, sources.commits);
	const candidate = () => run(process.execPath, ['--input-type=module', '-e',
		"import { testDistribution } from './eng/build.js'; console.log(await testDistribution());"], project);
	env.ZONGSOFT_SKILLS_CANDIDATE = '1';
	assert(candidate().includes(path.join('artifacts', 'release')));
	for (const file of [path.join(packagedSkill(first), 'scripts/Validate.cs'),
		'plugins/zongsoft/.codex-plugin/plugin.json', marketplace, 'sources.lock.json']) {
		const candidateFile = path.join(project, 'artifacts/release', file);
		const clean = fs.readFileSync(candidateFile);
		fs.appendFileSync(candidateFile, '# Changed after build');
		assert.throws(candidate, /Candidate differs/);
		fs.writeFileSync(candidateFile, clean);
	}
	assert(candidate().includes(path.join('artifacts', 'release')));
	const buildScript = path.join(project, 'eng/build.js');
	const reviewed = fs.readFileSync(buildScript);
	fs.appendFileSync(buildScript, '\n// Changed during acceptance\n');
	assert.throws(candidate, /clean, committed/);
	fs.writeFileSync(buildScript, reviewed);
	assert(candidate().includes(path.join('artifacts', 'release')));
	delete env.ZONGSOFT_SKILLS_CANDIDATE;
	assert.equal(fs.readFileSync(path.join(project, 'artifacts/release', packagedSkill(first), 'references/schema.xsd'), 'utf8'), fixture);
	assert(!fs.existsSync(schema));
	fs.appendFileSync(source, '\r\nUncommitted\r\n');
	assert.match(generate('sync'), /SKILL\.md/);
	assert.match(generate('release', true), /clean, committed/);
	// A source refresh must neither contact nor change the other repositories.
	assert.match(generate('sources', true, 'other'), /Unknown source repository/);
	git('config', '--add', 'url.' + pathToFileURL(project).href + '.insteadOf', 'https://github.com/Zongsoft/Framework.git');
	env.FRAMEWORK_PIN = git('rev-parse', 'HEAD').trim();
	for (const id of ['framework', 'Framework']) {
		const report = generate('sources', false, id);
		assert.match(report, /framework\/Zongsoft\.Data/);
		assert.doesNotMatch(report, /hosting\/|guidelines\/|tools\//);
		assert.deepEqual(JSON.parse(fs.readFileSync(config)), spec);
	}
	git('config', '--add', 'url.' + pathToFileURL(project).href + '.insteadOf', 'https://github.com/Zongsoft/hosting.git');
	env.REFRESH = env.FRAMEWORK_PIN;
	delete env.FRAMEWORK_PIN;
	generate('sources', false, 'hosting');
	const refreshed = JSON.parse(fs.readFileSync(config));
	assert.deepEqual(refreshed.commits, { ...spec.commits, hosting: env.REFRESH });
	for (const [name, before] of Object.entries(spec.skills)) {
		const after = refreshed.skills[name];
		if (name === 'hosting') assert.notEqual(after.references.hosting.sha256, before.references.hosting.sha256);
		else assert.deepEqual(after, before);
	}
	delete env.REFRESH;
	fs.writeFileSync(config, JSON.stringify(spec));
	const duplicate = path.join(skillRoot(first), 'scripts/Validate.cs');
	fs.mkdirSync(path.dirname(duplicate), { recursive: true });
	fs.copyFileSync(validator, duplicate);
	assert.match(generate('sync', true), /Duplicate file scripts\/Validate\.cs/);
}));

test('reject linked skill resources', () => sandbox(({ dir }) => {
	const skill = path.join(dir, 'example');
	fs.mkdirSync(path.join(skill, 'references'), { recursive: true });
	fs.writeFileSync(path.join(skill, 'SKILL.md'), 'Example');
	const outside = path.join(dir, 'external');
	fs.mkdirSync(outside);
	fs.symlinkSync(outside, path.join(skill, 'references', 'external'), process.platform === 'win32' ? 'junction' : 'dir');
	assert.throws(() => skillFiles(skill), /Links are forbidden/);
}));

const distribution = await testDistribution();
test('distribution includes a pinned marketplace', () => {
	const lock = JSON.parse(fs.readFileSync(path.join(distribution, 'sources.lock.json')));
	assert.deepEqual(lock.commits, sources.commits);
	assert(lock.files['.agents/plugins/marketplace.json']);
	for (const { name } of discoverSkills()) {
		const references = sources.skills[name]?.references ?? {};
		for (const [id, ref] of Object.entries(references)) {
			const key = 'plugins/zongsoft/skills/zongsoft-' + name + '/references/' + id + '.md';
			const entry = lock.files[key];
			const text = fs.readFileSync(path.join(distribution, key), 'utf8').replaceAll('\r\n', '\n');
			assert.equal(hash(text), entry.sha256);
			assert.equal(entry.sourceSha256, ref.sourceSha256);
			const [, repo, pin, file] = entry.source.match(/^https:\/\/raw\.githubusercontent\.com\/Zongsoft\/(\w+)\/([0-9a-f]{40})\/(.+)$/);
			assert.equal(pin, lock.commits[repo.toLowerCase()]);
			assert.equal(file, ref.path);
			assert(text.includes('https://github.com/Zongsoft/' + repo + '/blob/' + pin + '/' + file));
			assert.deepEqual([...text.matchAll(/^## (.+)$/gm)].map(m => m[1]), ref.sections);
			assert.doesNotMatch(text, /AGENTS\.md|^---$|<a id=|\]\((?!https:\/\/)/m);
			assert(!fs.existsSync(path.join(root, 'skills', name, 'references', id + '.md')));
		}
	}
});

test('model trials keep the baseline empty and stage only distributed skills', () => sandbox(({ dir }) => {
	const before = process.env.CODEX_HOME;
	assert.equal(stage(dir, distribution, 'baseline').size, 0);
	assert(!fs.existsSync(path.join(dir, '.agents')));
	const skills = stage(dir, distribution, 'automatic');
	assert.deepEqual([...skills.keys()].sort(), discoverSkills().map(s => 'zongsoft-' + s.name).sort());
	const app = path.join(dir, '.agents/skills/zongsoft-framework-plugins');
	for (const file of ['SKILL.md', 'scripts/Validate.cs', 'references/schema.xsd'])
		assert(fs.existsSync(path.join(app, file)));
	assert(!skills.get('zongsoft-framework-plugins').get('SKILL.md').includes('description:'));
	assert(skills.get('zongsoft-framework-data').has('references/transactions.md'));
	assert(skills.get('zongsoft-framework-data').has('references/data.md'));
	assert(skills.get('zongsoft-framework-plugins').has('references/plugins.md'));
	assert(skills.get('zongsoft-hosting').has('references/hosting.md'));
	assert(skills.get('zongsoft-guidelines').has('references/diagnostics.md'));
	for (const tool of ['deployer', 'packager', 'migrator', 'containerizer'])
		assert(skills.get('zongsoft-tools').has('references/' + tool + '.md'));
	assert(!skills.get('zongsoft-framework-data').has('references/schema.xsd'));
	assert.equal(process.env.CODEX_HOME, before);
}));

test('validate packaged examples and reproduce XSD blind spots', () => sandbox(({ dir, run }) => {
	const resource = (name, file) => path.join(skillPath(distribution, name), file);
	const validator = resource('framework-plugins', 'scripts/Validate.cs');
	fs.copyFileSync(validator, path.join(dir, 'Program.cs'));
	fs.writeFileSync(path.join(dir, 'Check.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net11.0</TargetFramework><OutputType>Exe</OutputType><Nullable>enable</Nullable></PropertyGroup></Project>');
	run('dotnet', ['build', '--configfile', 'NuGet.Config', '--disable-build-servers']);
	const write = (file, text) => fs.writeFileSync(path.join(dir, file), text);
	const validate = (name, args, fail = false) => run('dotnet', ['bin/Debug/net11.0/Check.dll', resource(name, 'references/schema.xsd'), ...args], dir, fail);
	const plugin = (...args) => validate('framework-plugins', ...args);
	const mapping = (...args) => validate('framework-data', ...args);
	const shop = resource('framework-plugins', 'assets/Shop.plugin');
	write('main.plugin', '<plugin name="Main" />');
	plugin([shop, 'main.plugin']);
	plugin([shop, '--xsd-only']);
	assert.match(plugin([shop], true), /missing-plugin Main/);
	assert.match(plugin([shop, shop], true), /duplicate-plugin Shop/);
	write('cycle.plugin', '<plugin name="Main"><manifest><dependencies><dependency name="Shop"/></dependencies></manifest></plugin>');
	plugin([shop, 'cycle.plugin', '--xsd-only']);
	assert.match(plugin([shop, 'cycle.plugin'], true), /dependency-cycle/);
	const catalog = resource('framework-data', 'assets/Catalog.mapping');
	const xml = fs.readFileSync(catalog, 'utf8');
	mapping([catalog]);
	// The pinned Data package accepts decimal facets on fields, not on command parameters.
	const facets = 'precision="18" scale="2" nullable="false"';
	write('decimal.mapping', xml.replace('</entity>', '<property name="Amount" type="decimal" ' + facets + '/></entity>'));
	mapping(['decimal.mapping']);
	for (const attribute of ['', ...facets.split(' ')]) {
		const command = '<command name="Pay"><parameter name="Amount" type="decimal" ' + attribute + '/></command>';
		write('command.mapping', xml.replace('</container>', command + '</container>'));
		if (attribute) assert.match(mapping(['command.mapping', '--xsd-only'], true), /invalid-input/);
		else mapping(['command.mapping']);
	}
	const field = xml.replace('<property name="ProductId"', '<property name="ProductId" field="oid"');
	assert.notEqual(field, xml);
	write('column.mapping', field);
	mapping(['column.mapping']);
	write('bad.mapping', field.replace('field="oid"', 'alias="oid"'));
	assert.match(mapping(['bad.mapping', '--xsd-only'], true), /invalid-input/);
	write('bad.mapping', field.replace('member name="ProductId"', 'member name="oid"'));
	mapping(['bad.mapping', '--xsd-only']);
	assert.match(mapping(['bad.mapping'], true), /unknown-key oid/);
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
