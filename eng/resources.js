import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { parse } from 'yaml';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const root = fileURLToPath(new URL('../', import.meta.url));
export const read = file => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

export function safe(base, file) {
	assert.match(file, /^[a-zA-Z0-9._-]+(\/[a-zA-Z0-9._-]+)*$/);
	let target = base;
	for (const part of file.split('/')) {
		assert(!['.', '..', '.git', '.env', 'AGENTS.md'].includes(part), 'Forbidden path component');
		target = path.join(target, part);
		assert(!fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink(), 'Links are forbidden');
	}
	return target;
}

export function inspect(file, text) {
	assert(text && !/[\x00\uFEFF\uFFFD]/u.test(text), `Invalid UTF-8 text in ${file}`);
	assert(!/(?:[a-z]:[\\/](?!\/)|\/Users\/|\/home\/|file:\/\/|-----BEGIN .*PRIVATE KEY|(?:password|api[_-]?key|token)["']?\s*[:=]\s*["']?\w{6}|gh[pousr]_[\w]{15,})/i.test(text), `Review sensitive content in ${file}`);
}

export function inventory(dir, prefix = '') {
	if (!fs.existsSync(dir)) return [];
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
		assert(!entry.isSymbolicLink(), 'Unexpected link');
		const file = prefix + entry.name;
		return entry.isDirectory() ? inventory(path.join(dir, entry.name), file + '/') : [file];
	});
}

// Only published text formats belong here. Shared resources use the same destination rules.
const formats = new Map([
	['assets', /\.(cs|csproj|plugin|option|mapping|deploy|migration|sql|ini|template|txt|md)$/],
	['references', /\.(md|txt)$/],
	['scripts', /\.cs$/]
]);
const excluded = /^(?:bin|obj|out|artifacts|node_modules|TestResults|AGENTS\.md|SKILL\.md|LICENSE|versions\.json)$/i;
const visible = name => !name.startsWith('.') && !excluded.test(name) && !/\.env(?:\.|$)/i.test(name);

function allowedResource(file) {
	const parts = file.split('/');
	const name = parts.pop();
	const area = parts[0];
	if (!formats.has(area) || !parts.every(visible)) return false;
	if (area === 'assets' && /^(?:[A-Za-z0-9_-]+)?\.env\.example$/.test(name)) return true;
	return visible(name) && formats.get(area).test(name);
}

export function skillFiles(directory) {
	const files = [];
	function scan(dir, prefix = '') {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			assert(!entry.isSymbolicLink(), 'Links are forbidden in skill sources');
			const file = prefix + entry.name;
			if (entry.isDirectory()) {
				if (prefix ? visible(entry.name) : formats.has(entry.name))
					scan(path.join(dir, entry.name), file + '/');
			} else if (entry.isFile() && (file === 'SKILL.md' || allowedResource(file))) {
				files.push(file);
			}
		}
	}
	scan(directory);
	assert(files.includes('SKILL.md'), `Missing SKILL.md in ${path.basename(directory)}`);
	return files.sort();
}

export function validateReferences(skill, files, generated = []) {
	const paths = [...files.keys(), ...generated];
	const names = new Set();
	for (const file of paths) {
		const key = file.toLowerCase();
		assert(!names.has(key), 'Duplicate file ' + file);
		names.add(key);
	}
	for (const name of names)
		for (const match of name.matchAll(/\//g))
			assert(!names.has(name.slice(0, match.index)), 'File conflicts with directory in ' + name);
	function requirePath(file, link, target) {
		const prefix = target.endsWith('/') ? target : target + '/';
		const present = paths.some(name => name === target || name.startsWith(prefix));
		assert(present, `Missing resource ${link} in skills/${skill}/${file}`);
	}
	for (const [file, text] of files) {
		if (!file.endsWith('.md')) continue;
		for (const [, link] of text.matchAll(/\]\(([^)#\s]+)/g)) {
			if (link.startsWith('https://')) continue;
			assert(!link.startsWith('/'), 'Expected a relative link in ' + file);
			requirePath(file, link, path.posix.join(path.posix.dirname(file), link));
		}
		// Inline paths always start at the skill root, including those in references/*.md.
		for (const [, link] of text.matchAll(/`((?:assets|scripts|references)\/[\w.\/-]+)`/g))
			requirePath(file, link, link.replace(/\/$/, ''));
	}
}

const validId = name => typeof name === 'string' && name.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name);

export function publishedName(name) {
	const id = 'zongsoft-' + name;
	assert(validId(name) && !name.startsWith('zongsoft-') && validId(id), 'Invalid short skill name: ' + name);
	return id;
}

export function parseSkill(name, body) {
	const file = `skills/${name}/SKILL.md`;
	const published = publishedName(name);
	const lines = body.split('\n');
	const end = lines.indexOf('---', 1);
	assert(lines[0] === '---' && end > 1, `Missing front matter in ${file}`);
	let header;
	try {
		header = parse(lines.slice(1, end).join('\n'), { maxAliasCount: 0, stringKeys: true });
	} catch (error) {
		throw new Error(`Invalid YAML in ${file}: ${error.code ?? 'syntax'}`);
	}
	assert.equal(header?.name, name, `Skill name must match its directory: ${file}`);
	const description = header.description;
	assert(typeof description === 'string' && [...description.trim()].length >= 25 &&
		[...description].length <= 1024 && !/[\x00-\x1f]|<\/?[A-Za-z][^>]*>/u.test(description),
		`Invalid description in ${file}`);
	const content = lines.slice(end + 1).join('\n');
	const markdown = content.trim().split('\n');
	assert(!body.includes('{{') && markdown.length < 500 &&
		/^# \S/.test(markdown[0]) && markdown.slice(1).some(line => /^[^#\s]/.test(line.trim())),
		`Expected a title and instructions in ${file}`);
	return { name, published, description, header, content };
}

export function discoverSkills() {
	const skills = [];
	const directory = safe(root, 'skills');
	for (const name of fs.readdirSync(directory).sort()) {
		if (name.startsWith('.') || !fs.statSync(safe(directory, name)).isDirectory()) continue;
		const target = safe(directory, name + '/SKILL.md');
		assert(fs.statSync(target, { throwIfNoEntry: false })?.isFile(), `Missing skills/${name}/SKILL.md`);
		skills.push(parseSkill(name, read(target)));
	}
	assert(skills.length, 'Missing skill sources');
	return skills;
}

// Keep the list of permitted public origins and document paths independent of the manifest.
const origins = {
	'framework-plugins': ['framework', /^Zongsoft\.Plugins\/SKILL\.md$/],
	'framework-data': ['framework', /^Zongsoft\.Data\/SKILL\.md$/],
	hosting: ['hosting', /^README\.zh-Hans\.md$/],
	tools: ['tools', /^(deployer|packager|migrator|containerizer)\/README\.zh-Hans\.md$/],
	guidelines: ['guidelines', /^RULES\.zh-Hans\.md$/]
};

// Source IDs are lowercase. Keep canonical GitHub casing in pinned URLs and excerpts.
const githubName = repo => repo === 'framework' ? 'Framework' : repo;

export function readSources() {
	const sources = JSON.parse(read(safe(root, 'sources.json')));
	const repos = new Set(Object.values(origins).map(([repo]) => repo));
	assert.deepEqual(Object.keys(sources.commits).sort(), [...repos].sort());
	for (const commit of Object.values(sources.commits)) assert.match(commit, /^[0-9a-f]{40}$/);
	return sources;
}

export function remoteHead(repo) {
	const url = 'https://github.com/Zongsoft/' + githubName(repo) + '.git';
	const ref = execFileSync('git', ['ls-remote', '--exit-code', url, 'refs/heads/main'], { cwd: root, encoding: 'utf8' });
	const commit = ref.split('\t')[0];
	assert.match(commit, /^[0-9a-f]{40}$/);
	return commit;
}

export function sourceUrl(repository, commit, file) {
	return 'https://raw.githubusercontent.com/Zongsoft/' + githubName(repository) + '/' + commit + '/' + file;
}

export function upstreamFiles(name, { schema, references, notice }, packages) {
	const files = new Map();
	if (!schema && !references) return files;
	const [repo, allowed] = Object.hasOwn(origins, name) ? origins[name] : [];
	assert(repo && notice === (repo === 'hosting' ? 'tools' : repo), 'Unexpected upstream resource');
	if (schema) {
		assert.equal(repo, 'framework');
		const id = name === 'framework-plugins' ? 'Zongsoft.Plugins' : 'Zongsoft.Data';
		assert.equal(schema.package, id, 'Unexpected schema package for ' + name);
		assert.match(schema.packageSha256, /^[0-9a-f]{64}$/);
		const version = packages[id];
		const key = id.toLowerCase();
		const source = `https://api.nuget.org/v3-flatcontainer/${key}/${version}/${key}.${version}.nupkg`;
		const nuget = { source, package: id, version, path: 'schemas/' + id + '.xsd',
			packageSha256: schema.packageSha256, sha256: schema.sha256 };
		files.set('references/schema.xsd', { entry: schema, nuget });
	}
	for (const [id, entry] of Object.entries(references ?? {})) {
		assert.match(id, /^[a-z][a-z0-9-]*$/);
		assert.match(entry.path, allowed, 'Unexpected upstream document');
		assert.match(entry.sourceSha256, /^[0-9a-f]{64}$/);
		const titles = entry.sections;
		assert(Array.isArray(titles) && titles.length && new Set(titles).size === titles.length &&
			titles.every(s => typeof s === 'string' && /^[^#\r\n][^\r\n]*$/.test(s) && s.trim() === s), 'Invalid section list');
		files.set('references/' + id + '.md', { repo, entry });
	}
	for (const { entry } of files.values()) assert.match(entry.sha256, /^[0-9a-f]{64}$/);
	return files;
}

// Only direct content of named headings is included. Subsections require their own selection.
export function extractReference(text, reference, commit, repo = 'framework') {
	const base = 'https://github.com/Zongsoft/' + githubName(repo) + '/blob/' + commit + '/';
	function resolveLinks(line) {
		return line
			.replaceAll('`README.zh-Hans.md`', '[README.zh-Hans.md](README.zh-Hans.md)')
			.replace(/\]\(((?:[\w.-]+\/)*[\w.-]+\.(?:md|plugin))?(#[^\s)]*)?\)/g, (match, file, anchor) => {
				const target = file ? path.posix.join(path.posix.dirname(reference.path), file) : reference.path;
				assert(!target.startsWith('../'), 'Link outside repository');
				return '](' + base + target + (anchor ?? '') + ')';
			});
	}
	const sections = new Map();
	let current, fence;
	for (const line of text.split('\n')) {
		const heading = line.match(/^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)/);
		const marker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
		if (fence) {
			if (marker?.startsWith(fence) && line.trim() === marker) fence = undefined;
		} else if (marker) fence = marker;
		else if (heading) {
			const [, level, label = ''] = heading;
			const title = label.replace(/[ \t]+#+[ \t]*$/, '').trim();
			current = undefined;
			if (level.length >= 2 && level.length <= 4 && reference.sections.includes(title)) {
				assert(!sections.has(title), 'Duplicate section in ' + reference.path + ': ' + title);
				current = [];
				sections.set(title, current);
			}
			continue;
		} else if (/^<a id="[^"]+"><\/a>$/.test(line)) continue;
		current?.push(fence || marker ? line : resolveLinks(line));
	}
	assert(!fence, 'Unclosed code block in ' + reference.path);
	const module = reference.path.includes('/') ? reference.path.split('/')[0] : repo;
	const result = ['# ' + module, '节选自 [' + reference.path + '](' + base + reference.path +
		')。使用前核对应用实际解析的包版本。'];
	for (const title of reference.sections) {
		const body = sections.get(title)?.join('\n').trim();
		assert(body, 'Missing or empty section in ' + reference.path + ': ' + title);
		result.push('## ' + title, body);
	}
	const markdown = result.join('\n\n') + '\n';
	assert(!/AGENTS\.md|(?:^|[\s(`])\.\.[\\/]/im.test(markdown), 'Repository-only reference in ' + reference.path);
	inspect(reference.path, markdown);
	validateReferences(module, new Map([['references/excerpt.md', markdown]]));
	return markdown;
}

async function download(url, binary = false) {
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
			if (response.ok) return binary ? new Uint8Array(await response.arrayBuffer()) : await response.text();
			if (response.status < 500) throw new RangeError(`Upstream request failed: ${response.status}`);
			throw new Error(`Upstream service unavailable: ${response.status}`);
		} catch (error) {
			if (attempt >= 3 || error instanceof RangeError) throw error;
			await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
		}
	}
}

// Open only the expected member. Never unpack a package into the workspace.
export function extractSchema(bytes, member) {
	let count = 0;
	const files = unzipSync(bytes, { filter(file) {
		if (file.name !== member) return false;
		assert(++count === 1 && file.originalSize > 0 && file.originalSize <= 2 * 1024 * 1024,
			'Duplicate or oversized NuGet schema: ' + member);
		return true;
	} });
	assert(count === 1 && files[member], 'Missing NuGet schema: ' + member);
	const text = new TextDecoder('utf-8', { fatal: true }).decode(files[member]).replaceAll('\r\n', '\n');
	assert(text.includes('<xs:schema'), 'Invalid XSD: ' + member);
	inspect(member, text);
	return text;
}

async function fetchSchema({ nuget, entry, target }, refresh, files) {
	const bytes = await download(nuget.source, true);
	const packageSha256 = hash(bytes);
	if (!refresh) assert.equal(packageSha256, entry.packageSha256, 'NuGet package checksum mismatch: ' + entry.package);
	const text = extractSchema(bytes, nuget.path);
	const sha256 = hash(text);
	if (refresh) Object.assign(entry, { packageSha256, sha256 });
	else assert.equal(sha256, entry.sha256, 'XSD checksum mismatch: ' + nuget.path);
	files?.set(target, text);
	console.log(nuget.package + ' @ ' + nuget.version + '  ' + sha256);
}

// A GitHub refresh never changes a NuGet pin, and a schema refresh never follows a Git branch.
export async function fetchResources(resources, commits, { mode, only, files } = {}) {
	if (mode !== 'sources') {
		for (const item of resources)
			if (item.nuget) await fetchSchema(item, mode === 'schemas', files);
		if (mode === 'schemas') return;
	}
	const update = mode === 'sources';
	const groups = Map.groupBy(resources.filter(item => !item.nuget), item => item.repo);
	if (only !== undefined) assert(groups.has(only), 'Unknown source repository: ' + only);
	for (const [repo, group] of groups) {
		if (only !== undefined && repo !== only) continue;
		const commit = update ? remoteHead(repo) : commits[repo];
		const downloads = [];
		for (const { entry, target } of group) {
			const source = (await download(sourceUrl(repo, commit, entry.path))).replaceAll('\r\n', '\n');
			const digest = hash(source);
			if (!update) assert.equal(digest, entry.sourceSha256, 'Markdown checksum mismatch: ' + repo + '/' + entry.path);
			downloads.push({ entry, target, source, digest, changed: digest !== entry.sourceSha256 });
		}
		if (update && downloads.some(item => item.changed)) commits[repo] = commit;
		for (const { entry, target, source, digest } of downloads) {
			const text = extractReference(source, entry, commits[repo], repo);
			const sha256 = hash(text);
			if (update) Object.assign(entry, { sourceSha256: digest, sha256 });
			else assert.equal(sha256, entry.sha256, 'Excerpt checksum mismatch: ' + entry.path);
			files?.set(target, text);
			console.log(repo + '/' + entry.path + ' @ ' + commits[repo].slice(0, 8) + '  ' + sha256);
		}
	}
}
