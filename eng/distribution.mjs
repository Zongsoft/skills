import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { schemaFile, schemaUrl } from './schemas.mjs';
import { discoverSkills } from './skill.mjs';
import { root, read, safe, inspect, inventory, allowedResource, skillFiles, validateReferences } from './resources.mjs';

const json = file => JSON.parse(read(safe(root, file)));
export const format = value => JSON.stringify(value, null, 2) + '\n';
export const hash = value => createHash('sha256').update(value).digest('hex');
export const sources = json('sources.json');
const versionText = read(safe(root, 'versions.json'));
export const versions = JSON.parse(versionText);
export const marketplace = '.agents/plugins/marketplace.json';

export function assemble() {
	assert.equal(sources.marketplace, 'zongsoft-agent-skills');
	assert.match(sources.frameworkCommit, /^[0-9a-f]{40}$/);
	assert.match(versions.version, /^\d+\.\d+\.\d+(-preview\.\d+)?$/);
	for (const [section, keys] of [
		['packages', ['Zongsoft.Core', 'Zongsoft.Plugins', 'Zongsoft.Data', 'Zongsoft.CodeAnalysis']],
		['tools', ['Deployer', 'Packager', 'Migrator', 'Containerizer']]
	]) {
		for (const name of keys) assert.match(versions[section]?.[name] ?? '', /^\d+\.\d+\.\d+$/, `Missing or invalid baseline for ${name}`);
	}
	const inputs = new Set(['sources.json', 'versions.json', 'LICENSE', 'package.json', 'package-lock.json',
		'eng/install.ps1', 'eng/catalog.mjs', 'eng/candidate.mjs', 'eng/distribution.mjs', 'eng/skill.mjs', 'eng/schemas.mjs', 'eng/resources.mjs']);
	const output = new Map();
	const receipt = { version: versions.version, frameworkCommit: sources.frameworkCommit, files: {} };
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
	const catalog = { name: sources.marketplace, owner: { name: 'Zongsoft' }, interface: { displayName: 'Zongsoft Agent Skills' }, plugins: [] };
	assert(Array.isArray(sources.plugins) && sources.plugins.length, 'The marketplace needs at least one plugin');
	const skills = discoverSkills(sources);
	const schemaTargets = new Map();
	for (const p of sources.plugins) {
		const { name } = p;
		assert(!Object.hasOwn(p, 'skill'), 'Set metadata.plugin in SKILL.md instead of skill in sources.json');
		assert(!Object.hasOwn(p, 'description'), 'Set description only in skills/<name>/SKILL.md');
		assert(!Object.hasOwn(p, 'files'), 'Remove obsolete files lists from sources.json');
		const members = skills.filter(skill => skill.plugin === name);
		assert(members.length, `No skills assigned to plugin ${name}`);
		const base = `plugins/${name}`;
		const notice = sources.notices[p.notice];
		assert.match(notice, /^Copyright \(c\) [^\r\n]+$/, `Invalid copyright notice for ${name}`);
		const skillLicense = license.replace(/^Copyright \(c\) .+$/m, () => notice);
		for (const skill of members) {
			const skillDir = `skills/${skill.name}`;
			const folder = `${base}/${skillDir}`;
			const files = new Map();
			const entries = skillFiles(safe(root, skillDir)).map(file => [file, skillDir + '/' + file]);
			for (const [file, source] of Object.entries(p.shared ?? {})) {
				assert(allowedResource(file), `Invalid shared destination: ${file}`);
				assert(source.startsWith('shared/'), 'Shared files must live under shared/');
				entries.push([file, source]);
			}
			const destinations = new Set();
			for (const [file, source] of entries) {
				assert(!destinations.has(file.toLowerCase()), `Duplicate file ${file}`);
				destinations.add(file.toLowerCase());
				const dest = folder + '/' + file;
				safe(root, dest);
				const text = file === 'SKILL.md' ? skill.body : read(safe(root, source));
				files.set(file, text);
				distribute(dest, source, text);
			}
			files.set('LICENSE', skillLicense);
			distribute(folder + '/LICENSE', 'LICENSE', skillLicense, p.notice);
			if (p.schema) {
				const target = folder + '/' + schemaFile;
				schemaTargets.set(target, name);
				receipt.files[target] = {
					source: schemaUrl(sources.frameworkCommit, p.schema),
					sha256: p.schema.sha256
				};
			}
			validateReferences(skill.name, files, p.schema ? [schemaFile] : []);
		}
		distribute(base + '/versions.json', 'versions.json', versionText);
		const description = members.map(skill => skill.description).join(' ');
		distribute(base + '/.codex-plugin/plugin.json', 'sources.json', format({
			name, version: versions.version, description, author: { name: 'Zongsoft' }, license: 'MIT', skills: './skills/'
		}));
		catalog.plugins.push({ name, description, source: { source: 'local', path: './' + base }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Developer Tools' });
	}
	distribute(marketplace, 'sources.json', format(catalog));
	distribute('install.ps1', 'eng/install.ps1', read(safe(root, 'eng/install.ps1')));
	for (const base of ['plugins', '.agents/plugins']) {
		for (const file of inventory(safe(root, base), base + '/'))
			assert(inputs.has(file), `Remove obsolete or unexpected file after review: ${file}`);
	}
	assert(!fs.existsSync(safe(root, 'sources.lock.json')), 'Unexpected generated sources.lock.json in the source tree');
	return { inputs, files: output, receipt, schemaTargets };
}
