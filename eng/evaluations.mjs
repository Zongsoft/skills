import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { assess, outputChecks, validateRouting } from './eval-score.mjs';
import { root, read, safe } from './resources.mjs';
import { discoverSkills } from './skill.mjs';
import { hash, sources } from './distribution.mjs';

export function validateSuite(spec, skill, names) {
	assert.equal(spec.name, skill);
	assert.equal(spec.type, 'capability');
	assert.equal(spec.defaults.runs, 1);
	assert.equal(spec.defaults.timeout, '5m');
	const ids = new Set(), prompts = new Set(), capabilities = new Set();
	let boundaries = 0;
	for (const item of spec.stimuli) {
		const { name, prompt, tags, graders, rubric } = item;
		assert.match(name, /^[a-z][a-z0-9-]+$/);
		assert(!ids.has(name), `Duplicate stimulus ${name}`);
		ids.add(name);
		if (item.original_prompt !== undefined) {
			assert(typeof item.original_prompt === 'string' && item.original_prompt.trim(), 'Missing original prompt in ' + name);
			assert(!names.some(id => item.original_prompt.toLowerCase().includes(id)), 'Named target in original prompt: ' + name);
		}
		const key = prompt.trim().toLowerCase();
		assert(key && !prompts.has(key), `Missing or repeated task ${name}`);
		assert(!names.some(id => key.includes(id)), `Named target in ${name}`);
		prompts.add(key);
		for (const tag of ['capability', 'risk', 'journey']) assert.match(tags[tag], /\S/);
		assert([undefined, 'disputed', 'added'].includes(item.cohort));
		validateRouting(item, skill, names);
		if (item.expect_activation === false) boundaries++;
		else {
			assert(item.expect_activation === undefined || item.expect_activation === true);
			capabilities.add(tags.capability);
		}
		assert(Array.isArray(rubric) && rubric.length && rubric.every(line => typeof line === 'string' && line.trim()));
		for (const type of ['output-matches', 'exit-success', 'prompt'])
			assert(graders.some(g => g.type === type), `Missing ${type} in ${name}`);
		for (const grader of graders) {
			if (['output-matches', 'output-not-matches'].includes(grader.type)) {
				assert.match(grader.config?.pattern ?? '', /\S/);
				assert(!new RegExp(grader.config.pattern, 'iu').test(''), `Empty match in ${name}`);
			} else if (grader.type === 'output-check') {
				assert(outputChecks.has(grader.config?.name), `Unknown output check ${grader.config?.name} in ${skill}/${name}`);
			} else assert(['exit-success', 'prompt'].includes(grader.type), `Unknown grader ${grader.type} in ${skill}/${name}`);
		}
	}
	assert(capabilities.size >= 5 && boundaries >= 1, `Insufficient scenarios for ${skill}`);
}

export function loadSuites() {
	const names = discoverSkills(sources).map(s => s.name);
	assert.deepEqual(fs.readdirSync(safe(root, 'tests/evaluations')).sort(), names, 'Skill and evaluation directories must match');
	return names.map(name => {
		const spec = parse(read(safe(root, 'tests/evaluations/' + name + '/eval.yaml')), { maxAliasCount: 0 });
		validateSuite(spec, name, names);
		return spec;
	});
}

export function trials(suites, { group = 'all', repeats = 1, cases } = {}) {
	assert(['all', 'original', 'focus'].includes(group));
	assert(Number.isInteger(repeats) && repeats >= 1 && repeats <= 5);
	const result = [];
	for (const suite of suites) {
		for (const task of suite.stimuli) {
			if (group === 'original' && task.cohort === 'added') continue;
			if (group === 'focus' && !task.cohort) continue;
			const modes = task.expect_activation === false ? ['automatic'] : ['baseline', 'automatic', 'explicit'];
			for (const mode of modes) {
				const named = [...new Set([suite.name, ...task.routing?.require ?? []])];
				const question = group === 'original' ? task.original_prompt ?? task.prompt : task.prompt;
				const prompt = (mode === 'explicit' ? named.map(n => '$' + n).join(' ') + ' ' : '') + question;
				for (let round = 1; round <= repeats; round++) {
					const key = suite.name + '/' + task.name + (repeats === 1 ? '' : '/' + round);
					result.push({ id: key + '/' + mode, skill: suite.name, mode, prompt, task });
				}
			}
		}
	}
	if (!cases) return result;
	assert(Array.isArray(cases) && cases.length && new Set(cases).size === cases.length, 'Choose distinct cases');
	const tasks = new Set(result.map(t => t.task));
	for (const name of cases)
		assert.equal([...tasks].filter(task => task.name === name).length, 1, 'Unknown or ambiguous case: ' + name);
	const selected = result.filter(t => cases.includes(t.task.name));
	// Keep older unfiltered recording order intact. Run a targeted set one round at a time.
	const round = t => Number(t.id.split('/')[2]);
	return repeats === 1 ? selected : selected.sort((a, b) => round(a) - round(b));
}

export function score(plan, records) {
	assert.equal(records.length, plan.length, 'Incomplete or unexpected trial count');
	const byId = new Map(records.map(r => [r.id, r]));
	assert.equal(byId.size, plan.length, 'Duplicate trial');
	const model = records[0]?.model;
	assert(typeof model === 'string' && model.trim(), 'Missing model');
	assert.equal(new Set(records.map(r => r.snapshot)).size, 1, 'Mixed trial snapshots');
	return plan.map(trial => {
		const record = byId.get(trial.id);
		assert(record && record.model === model, 'Missing trial or mixed models: ' + trial.id);
		return assess(trial, record);
	});
}

// Compare the same task against its own baseline. Off-target guards do not vote.
export function compare(results, mode) {
	const baseline = new Map(results.filter(r => r.mode === 'baseline').map(r => [r.id.slice(0, r.id.lastIndexOf('/')), r]));
	const pairs = { gained: 0, lost: 0, both: 0, neither: 0 };
	for (const result of results.filter(r => r.mode === mode)) {
		const reference = baseline.get(result.id.slice(0, result.id.lastIndexOf('/')));
		if (!reference) continue;
		if (reference.matched) pairs[result.matched ? 'both' : 'lost']++;
		else pairs[result.matched ? 'gained' : 'neither']++;
	}
	return pairs;
}

export function report(plan, records) {
	const results = score(plan, records);
	for (const mode of ['baseline', 'automatic', 'explicit', 'off-target']) {
		const rows = results.filter(r => r.guard ? mode === 'off-target' : r.mode === mode);
		const count = key => rows.filter(r => r[key] === true).length;
		console.log(`${mode}: ${rows.length} trials, routing ${count('route')} met, ${rows.filter(r => r.route === null).length} uncertain, output ${count('matched')} met`);
	}
	for (const mode of ['automatic', 'explicit'])
		console.log(mode + ' vs baseline (paired output checks only)', compare(results, mode));
	for (const r of results.filter(r => !r.route || !r.matched))
		console.log(r.id, r.route ? '' : r.routing, r.issues.join(', '));
	console.log('Review paired answers against each rubric. Pattern matches alone cannot establish preference.');
	if (results.some(r => !r.route || (r.mode !== 'baseline' && !r.matched))) process.exitCode = 1;
}

export function selectionOptions(options, fallback = 'all') {
	assert(options.every(o => /^--(original|focus|all|repeat=[1-5]|cases=[a-z0-9-]+(?:,[a-z0-9-]+)*)$/.test(o)), 'Unknown evaluation option');
	const groups = options.filter(o => o === '--original' || o === '--focus' || o === '--all');
	assert(groups.length <= 1, 'Choose one group');
	assert(options.filter(o => o.startsWith('--repeat=')).length <= 1, 'Specify --repeat once');
	const repeats = Number(options.find(o => o.startsWith('--repeat='))?.split('=')[1] ?? 1);
	const selection = options.filter(o => o.startsWith('--cases='));
	assert(selection.length <= 1, 'Specify --cases once');
	const cases = selection[0]?.slice('--cases='.length).split(',');
	const group = groups[0]?.slice(2) ?? (cases ? 'all' : fallback);
	return { group, repeats, cases };
}

// Review defaults to a single focus round. Explicit selections must match every recorded ID.
export function evaluationInput(input, options = []) {
	assert.match(input, /^evaluation-\d+\.json$/);
	const file = safe(root, 'artifacts/' + input);
	const suites = loadSuites(), plan = trials(suites, selectionOptions(options, 'focus'));
	const raw = JSON.parse(read(file));
	score(plan, raw);
	assert(raw.every(r => r.complete && r.output.trim() && r.snapshot && typeof r.usedSkill === 'boolean'));
	return { file, plan, names: suites.map(s => s.name), records: new Map(raw.map(r => [r.id, r])),
		sourceHash: hash(fs.readFileSync(file)), planHash: hash(JSON.stringify(plan)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const args = process.argv.slice(2);
	const [action = 'check', input, target] = args.filter(arg => !arg.startsWith('--'));
	const options = args.filter(arg => arg.startsWith('--'));
	const suites = loadSuites().filter(s => !target || s.name === target);
	assert(suites.length, 'Unknown skill');
	const plan = trials(suites, selectionOptions(options));
	assert(plan.length, 'Empty selection');
	if (action === 'check') {
		console.log(`${new Set(plan.map(t => t.skill)).size} skills, ${new Set(plan.map(t => t.task)).size} scenarios, ${plan.length} planned trials. No model invoked.`);
	} else if (action === 'score') report(plan, JSON.parse(read(input)));
	else if (action === 'run' || action === 'resume') {
		const { recordCodex } = await import('./eval-codex.mjs');
		report(plan, await recordCodex(plan, input, action === 'resume' ? input : undefined));
	} else throw Error('Expected check, score <recording.json>, run <model> or resume <filename>');
}
