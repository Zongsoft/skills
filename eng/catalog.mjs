import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchSchemas } from './schemas.mjs';
import { root, read, safe, inspect, inventory } from './resources.mjs';
import { assemble, sources, versions, format, hash } from './distribution.mjs';

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).replaceAll('\r\n', '\n');

function write(dir, file, text) {
	const target = safe(dir, file);
	if (fs.existsSync(target) && read(target) === text) return false;
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.writeFileSync(target, text.replaceAll('\n', '\r\n'));
	return true;
}

function releaseCommit(inputs) {
	assert(!git(root, 'status', '--porcelain').trim(), 'Release requires a clean, committed skills checkout');
	const commit = git(root, 'rev-parse', '--verify', 'HEAD').trim();
	const tip = git(root, 'ls-remote', '--exit-code', 'https://github.com/Zongsoft/skills.git', 'refs/heads/main').split('\t')[0];
	assert.match(tip, /^[0-9a-f]{40}$/);
	git(root, '--no-replace-objects', 'merge-base', '--is-ancestor', commit, tip);
	const tracked = new Set(git(root, 'ls-tree', '-r', '--name-only', commit).trim().split('\n'));
	for (const file of inputs)
		assert(tracked.has(file), `Untracked release input ${file}`);
	return commit;
}

// Compare with the last local build without downloading resources or updating it.
function pendingChanges(receipt, base = safe(root, 'artifacts/build')) {
	const expected = new Set(Object.keys(receipt.files));
	const changes = [];
	for (const file of expected) {
		const target = safe(base, file);
		if (!fs.existsSync(target) || hash(read(target)) !== receipt.files[file].sha256)
			changes.push(file);
	}
	for (const file of inventory(base))
		if (file !== 'sources.lock.json' && !expected.has(file)) changes.push(file);
	const lock = safe(base, 'sources.lock.json');
	if (!fs.existsSync(lock) || read(lock) !== format(receipt)) changes.push('sources.lock.json');
	return changes;
}

// Remove obsolete skill copies only when the previous build accounts for their exact contents.
function obsoleteCopies(output, files) {
	const extra = inventory(output).filter(file => !files.has(file));
	if (!extra.length) return [];
	const lock = safe(output, 'sources.lock.json');
	assert(fs.existsSync(lock), 'Unexpected artifacts without a previous lock');
	const previous = JSON.parse(read(lock)).files;
	return extra.map(file => {
		const target = safe(output, file);
		const skill = file.match(/^plugins\/[a-z0-9-]+\/skills\/[a-z0-9-]+\//)?.[0];
		assert(skill && previous[skill + 'SKILL.md'] && previous[file]?.sha256 === hash(read(target)),
			`Unexpected or modified artifact: ${file}`);
		return target;
	});
}

export function verifyCandidate() {
	const { receipt } = assemble();
	receipt.sourceCommit = git(root, 'rev-parse', '--verify', 'HEAD').trim();
	const directory = safe(root, 'artifacts/release');
	const changes = pendingChanges(receipt, directory);
	assert(!changes.length, 'Candidate differs from the reviewed inputs: ' + changes.join(', '));
	return directory;
}

// Standalone tests build a preview. The candidate pipeline supplies a single immutable input.
export async function testDistribution() {
	if (process.env.ZONGSOFT_SKILLS_CANDIDATE === '1') return verifyCandidate();
	await run('build');
	return safe(root, 'artifacts/build');
}

export async function run(mode) {
	assert(['schemas', 'lock', 'sync', 'check', 'build', 'release'].includes(mode));
	const { files, inputs, receipt, schemaTargets } = assemble();
	if (mode === 'schemas' || mode === 'lock') {
		await fetchSchemas(sources, mode === 'schemas');
		if (mode === 'schemas') write(root, 'sources.json', format(sources));
		return;
	}
	if (mode === 'sync') {
		const changes = pendingChanges(receipt);
		for (const file of changes) console.log(file);
		console.log(`sync: ${changes.length} changed since the last preview build`);
		return;
	}
	if (mode === 'build' || mode === 'release') {
		const output = safe(root, 'artifacts/' + mode);
		if (mode === 'release') receipt.sourceCommit = releaseCommit(inputs);
		const schemas = await fetchSchemas(sources);
		for (const [file, plugin] of schemaTargets) {
			const text = schemas.get(plugin);
			inspect(file, text);
			files.set(file, text);
		}
		files.set('sources.lock.json', format(receipt));
		const obsolete = obsoleteCopies(output, files);
		for (const file of obsolete) fs.unlinkSync(file);
		for (const [file, text] of files) write(output, file, text);
	}
	console.log(`${mode}: ${sources.plugins.length} plugins, ${inputs.size} source files, ${versions.version}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await run(process.argv[2]);
