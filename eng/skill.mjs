import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';
import { root, read, safe } from './resources.mjs';

export const validId = name => typeof name === 'string' && name.length <= 64 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name);

export function parseSkill(name, body, plugins) {
	const file = `skills/${name}/SKILL.md`;
	assert(validId(name) && !plugins.has(name), `Invalid skill directory: ${name}`);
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
	const plugin = header.metadata?.plugin;
	assert(validId(plugin), `Expected metadata.plugin in ${file}`);
	assert(plugins.has(plugin), `Unknown plugin ${plugin} in ${file}`);
	const description = header.description;
	assert(typeof description === 'string' && description.trim().length >= 25 &&
		[...description].length <= 1024 && !/[\x00-\x1f]|<\/?[A-Za-z][^>]*>/u.test(description),
		`Invalid description in ${file}`);
	const markdown = lines.slice(end + 1).join('\n').trim();
	assert(!body.includes('{{') && markdown.split('\n').length < 500 &&
		/^# [^\n]+\n/.test(markdown) && markdown.split('\n').slice(1).some(line => /^[^#\s]/.test(line.trim())),
		`Expected a title and instructions in ${file}`);
	return { name, plugin, description, body };
}

export function discoverSkills(sources) {
	const plugins = new Set(sources.plugins.map(p => p.name));
	assert.equal(plugins.size, sources.plugins.length, 'Duplicate plugin name');
	for (const name of plugins) assert(validId(name), 'Invalid plugin name');
	const skills = [];
	for (const name of fs.readdirSync(safe(root, 'skills')).sort()) {
		const dir = safe(root, 'skills/' + name);
		if (!fs.statSync(dir).isDirectory() || name.startsWith('.')) continue;
		const file = `skills/${name}/SKILL.md`;
		const target = safe(root, file);
		assert(fs.statSync(target, { throwIfNoEntry: false })?.isFile(), `Missing ${file}`);
		skills.push(parseSkill(name, read(target), plugins));
	}
	return skills;
}
