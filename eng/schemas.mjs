import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const schemaFile = 'references/schema.xsd';

export function schemaUrl(commit, schema) {
	assert.match(commit, /^[0-9a-f]{40}$/);
	assert.match(schema.path, /^Zongsoft\.(Data|Plugins)\/Zongsoft\.\1\.xsd$/);
	assert.match(schema.sha256, /^[0-9a-f]{64}$/);
	return `https://raw.githubusercontent.com/Zongsoft/Framework/${commit}/${schema.path}`;
}

async function download(url) {
	for (let attempt = 1; ; attempt++) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
			if (response.ok) return await response.text();
			if (response.status < 500) throw new RangeError(`Schema request failed: ${response.status}`);
			throw new Error(`Schema service unavailable: ${response.status}`);
		} catch (error) {
			if (attempt >= 3 || error instanceof RangeError) throw error;
			await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
		}
	}
}

// Nothing is written until every download has passed validation.
export async function fetchSchemas(sources, update = false) {
	const commit = update ? execFileSync('git', [
		'ls-remote', '--exit-code', 'https://github.com/Zongsoft/Framework.git', 'refs/heads/main'
	], { encoding: 'utf8' }).split('\t')[0] : sources.frameworkCommit;
	const files = new Map();
	let changed = false;
	for (const { name, schema } of sources.plugins) {
		if (!schema) continue;
		const url = schemaUrl(commit, schema);
		const text = (await download(url)).replaceAll('\r\n', '\n');
		assert(text.includes('<xs:schema') && !/[\x00\uFFFD]/.test(text), `Invalid XSD: ${schema.path}`);
		const sha256 = createHash('sha256').update(text).digest('hex');
		if (update) {
			if (sha256 !== schema.sha256) changed = true;
			schema.sha256 = sha256;
		} else {
			assert.equal(sha256, schema.sha256, `XSD checksum mismatch: ${schema.path}`);
		}
		files.set(name, text);
		console.log(`${schema.path} @ ${commit.slice(0, 8)}  ${sha256}`);
	}
	if (changed) sources.frameworkCommit = commit;
	return files;
}
