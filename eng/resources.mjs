import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
	assert(!/(?:[a-z]:[\\/](?!\/)|\/Users\/|\/home\/|file:\/\/|-----BEGIN .*PRIVATE KEY|(?:password|api[_-]?key|token)\s*[:=]\s*["']?\w{6}|gh[pousr]_[\w]{15,})/i.test(text), `Review sensitive content in ${file}`);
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

export function allowedResource(file) {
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
	const paths = new Set([...files.keys(), ...generated]);
	function requirePath(file, link, target) {
		const present = paths.has(target) || [...paths].some(name => name.startsWith(target + '/'));
		assert(present, `Missing resource ${link} in skills/${skill}/${file}`);
	}
	for (const [file, text] of files) {
		if (!file.endsWith('.md')) continue;
		for (const [, link] of text.matchAll(/\]\(([^)#\s]+)/g)) {
			if (!link.startsWith('https://'))
				requirePath(file, link, path.posix.join(path.posix.dirname(file), link));
		}
		// Inline paths always start at the skill root, including those in references/*.md.
		for (const [, link] of text.matchAll(/`((?:assets|scripts|references)\/[\w.\/-]+)`/g))
			requirePath(file, link, link.replace(/\/$/, ''));
	}
}
