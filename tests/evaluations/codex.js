import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { testDistribution } from '../../eng/build.js';
import { hash, root, read, safe, inventory } from '../../eng/resources.js';

const schema = {
	type: 'object', additionalProperties: false, required: ['answer', 'evidence', 'usedSkill'],
	properties: {
		answer: { type: 'string', description: "Answer the user's question concisely in the user's language, using at most 180 words." },
		usedSkill: { type: 'boolean', description: 'Did you actually consult any skill body for this answer? Report false if none. Never load a skill just for reporting.' },
		evidence: {
			type: 'array', items: { type: 'string' },
			description: 'For each skill consulted, quote 20 or more consecutive characters verbatim from its SKILL.md body or a Markdown reference actually read. Exclude menu descriptions and headers. Leave empty if none. Do not open or select any skills merely to fill this field.'
		}
	}
};
const flags = [
	'exec', '--ephemeral', '--ignore-user-config', '--no-subagents',
	'--disable', 'apps', '--disable', 'plugins', '--disable', 'hooks', '--disable', 'shell_tool',
	'--enable', 'host_skills_read', '--enable', 'pathless_host_skills', '--disable', 'omit_skill_descriptions',
	'--sandbox', 'read-only', '-c', 'web_search="disabled"', '-c', 'model_reasoning_effort="low"',
	'-c', 'suppress_unstable_features_warning=true', '--json', '-c', 'approval_policy="never"'
];
const normalize = s => s.replace(/[\s`*]/gu, '');
const redact = s => s.replace(/\b[A-Za-z]:[\\/][^\s`"']+|\/(?:home|Users|tmp)\/[^\s`"']+/gu, '[local path]');

export function stage(work, dist, mode) {
	const bodies = new Map();
	if (mode === 'baseline') return bodies;
	const src = safe(dist, 'plugins/zongsoft/skills');
	for (const name of fs.readdirSync(src)) {
		const target = safe(work, '.agents/skills/' + name);
		fs.cpSync(safe(src, name), target, { recursive: true });
		const md = read(path.join(target, 'SKILL.md'));
		const docs = new Map([['SKILL.md', normalize(md.slice(md.indexOf('\n---\n') + 5))]]);
		for (const file of inventory(path.join(target, 'references'))) {
			if (file.endsWith('.md')) docs.set('references/' + file, normalize(read(safe(target, 'references/' + file))));
		}
		bodies.set(name, docs);
	}
	return bodies;
}

function response(trace) {
	const events = trace.trim().split(/\r?\n/).map(line => JSON.parse(line));
	const end = events.find(e => e.type === 'turn.completed');
	const last = events.findLast(e => e.type === 'item.completed' && e.item?.type === 'agent_message');
	assert(end && last && !events.some(e => e.type === 'turn.failed'), 'Missing completed Codex answer');
	return { result: JSON.parse(last.item.text), usage: end.usage };
}

export function fromEvents(id, model, trace, bodies) {
	const { result: { answer, evidence, usedSkill }, usage } = response(trace);
	assert(typeof answer === 'string' && answer.trim() && Array.isArray(evidence) && typeof usedSkill === 'boolean', 'Incomplete answer');
	// Keep matched excerpts separate from the graded answer. Discard unverified text.
	const verified = new Map(), documents = new Map();
	const rejected = { short: 0, ambiguous: 0, unmatched: 0 };
	for (const excerpt of evidence) {
		const quote = normalize(excerpt);
		if (quote.length < 12) { rejected.short++; continue; }
		const found = [];
		for (const [name, docs] of bodies) {
			for (const [file, content] of docs) {
				if (content.includes(quote)) found.push({ name, file });
			}
		}
		if (found.length !== 1) {
			rejected[found.length ? 'ambiguous' : 'unmatched']++;
			continue;
		}
		const { name, file } = found[0];
		verified.set(name, excerpt);
		documents.set(name, file);
	}
	return { id, model, complete: true, usedSkill, loaded: [...verified.keys()], output: redact(answer),
		evidence: Object.fromEntries(verified), documents: Object.fromEntries(documents), rejected, quotations: evidence.length, usage };
}

function invoke(args, cwd, prompt) {
	return new Promise((resolve, reject) => {
		const child = execFile('codex', args, { cwd, timeout: 300000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
			(error, stdout, stderr) => {
				if (!error) return resolve(stdout);
				const reason = [stdout, stderr].join('\n');
				const category = /usage limit|quota|rate limit|429/i.test(reason) ? 'usage limit' :
					/unsupported model|model.*not supported/i.test(reason) ? 'unsupported model' :
					error.killed ? 'timeout' : 'CLI exit ' + error.code;
				reject(new Error(category));
			});
		child.stdin.on('error', () => {});
		child.stdin.end(prompt);
	});
}

async function execute(trial, model, dist, format = schema) {
	const work = fs.mkdtempSync(path.join(os.tmpdir(), 'zs-trial-'));
	try {
		execFileSync('git', ['init', '-q'], { cwd: work, windowsHide: true });
		const bodies = stage(work, dist, trial.mode);
		fs.writeFileSync(path.join(work, 'format.json'), JSON.stringify(format));
		const trace = await invoke([...flags, '--model', model, '--output-schema', 'format.json', '-'], work, trial.prompt);
		return dist ? fromEvents(trial.id, model, trace, bodies) : response(trace);
	} finally {
		fs.rmSync(work, { recursive: true, force: true, maxRetries: 6, retryDelay: 500 });
	}
}

// Both answers and blind reviews checkpoint each completion and stop queuing on failure.
export function saveProgress(file, records) {
	const pending = file + '.' + process.pid + '.tmp';
	fs.writeFileSync(pending, JSON.stringify(records, null, 2), { flag: 'wx' });
	fs.renameSync(pending, file);
}

export async function runQueue(queue, handle) {
	const jobs = Number(process.env.ZONGSOFT_EVAL_JOBS ?? 2);
	assert(Number.isInteger(jobs) && jobs >= 1 && jobs <= 5, 'Use 1 to 5 evaluation workers');
	let failure;
	async function worker() {
		while (!failure && queue.length) {
			try { await handle(queue.shift()); }
			catch (error) { failure ??= error; }
		}
	}
	await Promise.all(Array.from({ length: jobs }, worker));
	if (failure) throw failure;
}

export async function recordCodex(plan, model, file, resume) {
	const records = resume ? JSON.parse(read(file)) : [];
	if (resume) model = records[0]?.model;
	assert.match(model ?? '', /^[a-z0-9][\w.-]*$/, 'Provide a Codex model');
	const cli = execFileSync('codex', ['--version'], { encoding: 'utf8', windowsHide: true }).trim();
	execFileSync('codex', ['login', 'status'], { stdio: 'ignore', windowsHide: true });
	const dist = await testDistribution();
	const snapshot = hash(JSON.stringify([cli, flags, schema, plan, read(path.join(dist, 'sources.lock.json'))]));
	assert(records.every(r => r.snapshot === snapshot && r.model === model && r.complete), 'Trial inputs or model changed');
	const done = new Set(records.map(r => r.id));
	assert(done.size === records.length && records.every(r => plan.some(t => t.id === r.id)), 'Unexpected or duplicate trial');
	const queue = plan.filter(t => !done.has(t.id));
	if (!resume) {
		assert(!fs.existsSync(file), 'Evaluation already exists');
		fs.mkdirSync(path.dirname(file), { recursive: true });
	}
	console.log(`${cli}, ${model}, ${path.relative(root, file)}, ${queue.length} remaining`);
	await runQueue(queue, async trial => {
		try {
			const result = await execute(trial, model, dist);
			records.push({ ...result, snapshot, cli });
			saveProgress(file, records);
			console.log(`${records.length}/${plan.length} ${trial.id} [${result.loaded.join(',')}]`);
		} catch (error) {
			throw new Error(trial.id + ': ' + (error instanceof SyntaxError ? 'Invalid Codex response' : error.message));
		}
	});
	return records;
}

export function judge(prompt, model, format) {
	return execute({ mode: 'baseline', prompt }, model, undefined, format);
}
