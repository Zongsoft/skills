import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import {
	root, read, hash, safe, inspect, inventory, discoverSkills, skillFiles, validateReferences,
	readSources, upstreamFiles, sourceUrl, fetchResources, remoteHead
} from './resources.js';

const format = value => JSON.stringify(value, null, 2) + '\n';
export const sources = readSources();
const versionText = read(safe(root, 'versions.json'));
export const versions = JSON.parse(versionText);
export const marketplace = '.agents/plugins/marketplace.json';

// Plan every output and its checksum without downloading or writing any files.
export function assemble(config = sources) {
	assert.equal(config.marketplace, 'zongsoft-agent-skills');
	assert.match(versions.version, /^\d+\.\d+\.\d+(-preview\.\d+)?$/);
	for (const [section, keys] of [
		['packages', ['Zongsoft.Core', 'Zongsoft.Plugins', 'Zongsoft.Data', 'Zongsoft.CodeAnalysis', 'Microsoft.Extensions.Hosting']],
		['tools', ['Deployer', 'Packager', 'Migrator', 'Containerizer']]
	]) {
		for (const name of keys) assert.match(versions[section]?.[name] ?? '', /^\d+\.\d+\.\d+$/, `Missing or invalid baseline for ${name}`);
	}
	const inputs = new Set(['sources.json', 'versions.json', 'LICENSE', 'package.json', 'package-lock.json',
		'eng/build.js', 'eng/resources.js']);
	const output = new Map();
	const receipt = { version: versions.version, commits: { ...config.commits }, files: {} };
	function distribute(dest, source, text, notice) {
		assert(!output.has(dest), `Duplicate destination ${dest}`);
		inspect(dest, text);
		inputs.add(source);
		output.set(dest, text);
		receipt.files[dest] = { source, notice, sha256: hash(text) };
	}
	const license = read(safe(root, 'LICENSE'));
	assert.match(license, /^MIT License\n\nCopyright \(c\) [^\n]+\n\n/);
	distribute('LICENSE', 'LICENSE', license);

	const skills = discoverSkills();
	const names = new Map(skills.map(skill => [skill.name, skill.published]));
	for (const name of Object.keys(config.skills))
		assert(names.has(name), 'Unknown skill in sources.json: ' + name);
	// Expand known skill references without changing ordinary words or shell variables.
	const expand = text => text.replace(/\$([\w-]+)/g, (match, name) => names.has(name) ? '$' + names.get(name) : match);
	const resources = [];
	const base = 'plugins/zongsoft';
	for (const skill of skills) {
		const spec = config.skills[skill.name] ?? {};
		const generated = upstreamFiles(skill.name, spec, versions.packages);
		const skillDir = 'skills/' + skill.name;
		const folder = base + '/skills/' + skill.published;
		const description = expand(skill.description);
		assert([...description].length <= 1024, 'Published description too long: ' + skill.name);
		const header = stringify({ ...skill.header, name: skill.published, description }, { lineWidth: 0 });
		const body = '---\n' + header + '---\n' + expand(skill.content);
		const files = new Map();
		const entries = skillFiles(safe(root, skillDir)).map(file => [file, skillDir + '/' + file]);
		if (spec.schema) entries.push(['scripts/Validate.cs', 'shared/Validate.cs']);
		for (const [file, source] of entries) {
			assert(!files.has(file), 'Duplicate file ' + file);
			let text = file === 'SKILL.md' ? body : read(safe(root, source));
			if (file.startsWith('references/') && file.endsWith('.md')) text = expand(text);
			files.set(file, text);
			distribute(folder + '/' + file, source, text);
		}
		let terms = license;
		if (spec.notice) {
			const notice = config.notices[spec.notice];
			assert.match(notice, /^Copyright \(c\) [^\r\n]+$/, 'Invalid copyright notice for ' + skill.name);
			terms = license.replace(/^Copyright \(c\) .+$/m, () => notice);
		}
		files.set('LICENSE', terms);
		distribute(folder + '/LICENSE', 'LICENSE', terms, spec.notice);
		for (const [file, resource] of generated) {
			const { repo, entry, nuget } = resource;
			const target = folder + '/' + file;
			resources.push({ target, ...resource });
			receipt.files[target] = nuget ?? {
				source: sourceUrl(repo, config.commits[repo], entry.path),
				sections: entry.sections, sourceSha256: entry.sourceSha256, sha256: entry.sha256
			};
		}
		validateReferences(skill.name, files, generated.keys());
	}

	const { description } = config;
	assert(typeof description === 'string' && description.trim(), 'Missing plugin description');
	const plugin = { name: 'zongsoft', description };
	distribute(base + '/versions.json', 'versions.json', versionText);
	distribute(base + '/.codex-plugin/plugin.json', 'sources.json', format({
		...plugin, version: versions.version, author: { name: 'Zongsoft' }, license: 'MIT', skills: './skills/'
	}));
	distribute(marketplace, 'sources.json', format({
		name: config.marketplace, owner: { name: 'Zongsoft' }, interface: { displayName: 'Zongsoft Agent Skills' },
		plugins: [{
			...plugin, source: { source: 'local', path: './' + base },
			policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Developer Tools'
		}]
	}));
	for (const folder of ['plugins', '.agents/plugins'])
		assert(!inventory(safe(root, folder)).length, 'Unexpected generated files in ' + folder);
	assert(!fs.existsSync(safe(root, 'sources.lock.json')), 'Unexpected generated sources.lock.json in the source tree');
	return { inputs, files: output, receipt, resources, skillCount: skills.length };
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

function write(dir, file, text) {
	const target = safe(dir, file);
	if (fs.existsSync(target) && read(target) === text) return;
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.writeFileSync(target, text.replaceAll('\n', '\r\n'));
}

function cleanHead() {
	assert(!git('status', '--porcelain'), 'Release requires a clean, committed skills checkout');
	return git('rev-parse', '--verify', 'HEAD');
}

function releaseCommit(inputs) {
	const commit = cleanHead();
	git('--no-replace-objects', 'merge-base', '--is-ancestor', commit, remoteHead('skills'));
	const tracked = new Set(git('ls-tree', '-rz', '--name-only', commit).split('\0'));
	for (const file of inputs)
		assert(tracked.has(file), `Untracked release input ${file}`);
	return commit;
}

// Compare with the last local build without downloading resources or updating it.
function pendingChanges(receipt, base = safe(root, 'artifacts/build')) {
	const changes = [];
	for (const [file, entry] of Object.entries(receipt.files)) {
		const target = safe(base, file);
		if (!fs.existsSync(target) || hash(read(target)) !== entry.sha256)
			changes.push(file);
	}
	for (const file of inventory(base))
		if (file !== 'sources.lock.json' && !Object.hasOwn(receipt.files, file)) changes.push(file);
	const lock = safe(base, 'sources.lock.json');
	if (!fs.existsSync(lock) || read(lock) !== format(receipt)) changes.push('sources.lock.json');
	return changes;
}

// Only prune retired outputs that still match the previous build's lock.
function obsoleteCopies(output, files) {
	const extra = inventory(output).filter(file => !files.has(file));
	if (!extra.length) return [];
	const lock = safe(output, 'sources.lock.json');
	assert(fs.existsSync(lock), 'Unexpected artifacts without a previous lock');
	const previous = JSON.parse(read(lock)).files;
	return extra.map(file => {
		const target = safe(output, file);
		const skill = file.match(/^plugins\/[a-z0-9-]+\/skills\/[a-z0-9-]+\//)?.[0];
		const metadata = /^plugins\/[a-z0-9-]+\/(?:\.codex-plugin\/plugin\.json|versions\.json)$/.test(file);
		const retiredInstaller = file === 'install.ps1' && previous[file]?.source === 'eng/' + file;
		assert((retiredInstaller || metadata || (skill && previous[skill + 'SKILL.md'])) && previous[file]?.sha256 === hash(read(target)),
			`Unexpected or modified artifact: ${file}`);
		return target;
	});
}

function verifyCandidate() {
	const { receipt } = assemble();
	receipt.sourceCommit = cleanHead();
	const directory = safe(root, 'artifacts/release');
	const changes = pendingChanges(receipt, directory);
	assert(!changes.length, 'Candidate differs from the reviewed inputs: ' + changes.join(', '));
	return directory;
}

// Standalone tests build a preview. The candidate pipeline supplies a single immutable input.
export async function testDistribution() {
	return process.env.ZONGSOFT_SKILLS_CANDIDATE === '1' ? verifyCandidate() : run('build');
}

export async function run(mode = 'build', repository) {
	assert(['sources', 'schemas', 'lock', 'sync', 'check', 'build', 'release'].includes(mode), 'Unknown command: ' + mode);
	const update = mode === 'sources' || mode === 'schemas';
	const config = update ? readSources() : sources;
	const { files, inputs, receipt, resources, skillCount } = assemble(config);
	if (update || mode === 'lock') {
		await fetchResources(resources, config.commits, { mode, only: repository?.toLowerCase() });
		if (update) write(root, 'sources.json', format(config));
		return;
	}
	if (mode === 'sync') {
		const changes = pendingChanges(receipt);
		for (const file of changes) console.log(file);
		console.log(`sync: ${changes.length} changed since the last preview build`);
		return;
	}
	const summary = `${mode}: 1 plugin, ${skillCount} skills, ${inputs.size} source files, ${versions.version}`;
	if (mode === 'check') return console.log(summary);
	const output = safe(root, 'artifacts/' + mode);
	if (mode === 'release') receipt.sourceCommit = releaseCommit(inputs);
	await fetchResources(resources, config.commits, { files });
	files.set('sources.lock.json', format(receipt));
	for (const file of obsoleteCopies(output, files)) {
		fs.unlinkSync(file);
		let dir = path.dirname(file);
		while (dir !== output && !fs.readdirSync(dir).length) {
			fs.rmdirSync(dir);
			dir = path.dirname(dir);
		}
	}
	for (const [file, text] of files) write(output, file, text);
	console.log(summary);
	return output;
}

async function candidate() {
	await run('release');
	const options = {
		cwd: root, stdio: 'inherit', windowsHide: true,
		env: { ...process.env, ZONGSOFT_SKILLS_CANDIDATE: '1' }
	};
	for (const args of [['--test', 'tests/*.test.js'], ['tests/accept.js'], ['tests/install.js']])
		execFileSync(process.execPath, args, options);
	verifyCandidate();
	console.log('Candidate verified in artifacts/release');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [mode, repository, ...extra] = process.argv.slice(2);
	assert(!extra.length && (mode === 'sources' || repository === undefined), 'Unexpected command arguments');
	if (mode === 'candidate') await candidate();
	else await run(mode, repository);
}
