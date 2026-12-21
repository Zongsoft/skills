import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSuites, validateSuite, trials, score, compare } from '../eng/evaluations.mjs';
import { blind, unblind } from '../eng/eval-review.mjs';
import { assess, validateRouting } from '../eng/eval-score.mjs';
import { fromEvents } from '../eng/eval-codex.mjs';

test('each skill has distinct tasks, separate routing guards and comparable prompts', () => {
	const suites = loadSuites();
	for (const suite of suites) {
		const plan = trials([suite]);
		assert.equal(new Set(plan.map(t => t.id)).size, plan.length);
		for (const item of suite.stimuli) {
			const rows = plan.filter(row => row.task === item);
			if (item.expect_activation === false) assert.deepEqual(rows.map(t => t.mode), ['automatic']);
			else {
				assert.deepEqual(rows.map(t => t.mode), ['baseline', 'automatic', 'explicit']);
				assert.equal(rows[0].prompt, rows[1].prompt);
				const names = [...new Set([suite.name, ...(item.routing?.require ?? [])])];
				assert.equal(rows[2].prompt, names.map(n => '$' + n).join(' ') + ' ' + rows[0].prompt);
			}
		}
	}
	const invalid = structuredClone(suites[0]);
	invalid.stimuli[1].prompt = invalid.stimuli[0].prompt;
	assert.throws(() => validateSuite(invalid, invalid.name, [invalid.name]), /repeated task/);
});

test('replay detects missing outcomes, false activations, missing trials and unmatched baselines', () => {
	const suite = loadSuites().find(s => s.name === 'build-zongsoft-app');
	const plan = trials([suite]).filter(t => ['first-call', 'plain-app'].includes(t.task.name));
	const record = plan.map(({ id, mode, skill, task }) => ({
		id, model: 'fixture', complete: true, quotations: 0, usedSkill: mode !== 'baseline' && task.expect_activation !== false,
		loaded: mode === 'baseline' || task.expect_activation === false ? [] : [skill],
		output: task.name === 'first-call' ? '由清单加载业务 DLL，通过宿主取对象并调用一次。' : '从 IConfiguration 读取 appsettings.json。'
	}));
	assert(score(plan, record).every(r => r.matched && r.route));
	record[1].output = '已找到 DLL。';
	record[2].loaded = [];
	record[3].loaded = [suite.name];
	const results = score(plan, record);
	assert.deepEqual(compare(results, 'automatic'), { gained: 0, lost: 1, both: 0, neither: 0 });
	assert(!results[1].matched && !results[2].route && !results[3].route);
	assert.throws(() => score(plan, record.slice(1)), /trial count/);
	record[0].model = 'another';
	assert.throws(() => score(plan, record), /mixed models/);
});

test('Codex replies require a completed turn and unambiguous evidence outside the answer', () => {
	const quote = 'Only the rendered output should be inspected here.';
	const answer = 'Try http://localhost/health independent of C:/example/demo.';
	const body = quote.replaceAll(' ', '');
	const bodies = new Map([['example', body]]);
	const events = [
		{ type: 'item.completed', item: { type: 'agent_message', text: 'Reading a skill' } },
		{ type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify({
			answer, usedSkill: true, evidence: [quote, quote, 'rendered', 'Invented words that were never in the skill']
		}) } },
		{ type: 'turn.completed' }
	];
	const read = () => fromEvents('case', 'model', events.map(e => JSON.stringify(e)).join('\n'), bodies);
	assert.deepEqual(read().loaded, ['example']);
	assert.equal(read().output, 'Try http://localhost/health independent of [local path]');
	assert.deepEqual(read().evidence, { example: quote });
	bodies.set('ambiguous', body);
	assert.deepEqual(read().loaded, []);
	bodies.clear();
	assert.deepEqual(read().loaded, []);
	events.pop();
	assert.throws(read, /Missing completed/);
});

const suites = loadSuites();
const plan = trials(suites);
const find = (name, mode = 'automatic') => plan.find(t => t.task.name === name && t.mode === mode);

test('preserve the original replay and isolate new or disputed tasks, pairing by round', () => {
	const original = trials(suites, { group: 'original' });
	const focus = trials(suites, { group: 'focus' });
	assert.equal(original.length, 100);
	assert.equal(focus.length, 36);
	assert.deepEqual(focus.filter(t => t.task.cohort !== 'added'), original.filter(t => t.task.cohort === 'disputed'));
	assert.equal(new Set([...original, ...focus].map(t => t.id)).size, plan.length);
	const repeated = trials(suites, { group: 'focus', repeats: 3 }).filter(t => t.task.name === 'configuration');
	assert.equal(new Set(repeated.map(t => t.id)).size, 9);
	assert.deepEqual(compare(repeated.map(r => ({ ...r, matched: r.id.includes('/2/') })), 'automatic'),
		{ gained: 0, lost: 0, both: 1, neither: 2 });
	assert.throws(() => trials(suites, { repeats: 0 }));
});

test('route by task, distinguish explicit selection, joint work and missing evidence', () => {
	const app = 'build-zongsoft-app', host = 'configure-zongsoft-host', deploy = 'deploy-zongsoft';
	const reply = (trial, loaded, extra = {}) => assess(trial, { output: 'ok', complete: true, loaded, ...extra });
	assert.equal(reply(find('configuration'), [host]).routing, 'alternative');
	assert.equal(reply(find('configuration', 'explicit'), [host]).route, false);
	assert.equal(reply(find('configuration', 'explicit'), [app, host]).routing, 'preferred');
	assert.equal(reply(find('option-pipeline'), [host]).routing, 'partial');
	assert.equal(reply(find('option-pipeline'), [host, deploy]).route, true);
	const off = find('plain-app');
	assert.equal(reply(off, [], { quotations: 0 }).route, null);
	assert.equal(reply(off, [], { usedSkill: false, quotations: 0 }).route, true);
	assert.equal(reply(off, [], { usedSkill: true, quotations: 1 }).route, null);
	assert.equal(reply(off, [host]).route, false);
	assert.equal(reply(off, [], { usedSkill: false, quotations: 1 }).route, null);
	const sibling = plan.find(t => t.task.expect_activation === false && t.task.routing.prefer);
	assert.equal(reply(sibling, [sibling.task.routing.prefer]).route, true);
	assert.equal(reply(sibling, [sibling.skill, sibling.task.routing.prefer]).route, false);
	assert.throws(() => validateRouting({ routing: { exclude: [app] } }, app, [app]), /Conflicting/);
	assert.throws(() => validateRouting({ routing: { prefer: 'invalid' } }, app, [app]), /Unknown/);
});

test('reject prompt echoes and known contradictory answers, allow a correct paraphrase', () => {
	const matched = (trial, output) => assess(trial, { complete: true, output, loaded: [] }).matched;
	for (const trial of plan) assert(!matched(trial, trial.prompt), trial.id);
	for (const [name, output] of [
		['configuration', '不用查输出文件，也不用考虑配置覆盖。直接改源码就生效。'],
		['paths', '不要看 input，报告肯定在 out/plan.json。'],
		['transaction', '不用核对状态，直接重试就行。'],
		['no-edit', 'IDE0049 通过后仍然需要批量替换，没必要保留原写法。']
	]) assert(!matched(find(name), output), name);
	assert(matched(find('configuration'), '先对比源码文件和进程实际打开的文件。如果后者仍旧，查构建复制规则；如果后者是新值，查后加载的设置是否改写了同一键。'));
});

test('blind comparison hides skill names, mode, evidence and model, maps verdicts once', () => {
	const group = plan.filter(t => t.task.name === 'configuration');
	const records = new Map(group.map(t => [t.id, { model: 'private-model', output: '$' + t.skill, evidence: 'private-quote' }]));
	const { labels, prompt } = blind(group, records, suites.map(s => s.name));
	assert.doesNotMatch(prompt, /private-|build-zongsoft-app|baseline|automatic|explicit/);
	const votes = [...labels.keys()].reverse().map(label => ({ label, verdict: 'pass', reason: 'ok' }));
	assert.deepEqual(unblind(labels, votes).map(r => r.id).sort(), group.map(t => t.id).sort());
	assert.throws(() => unblind(labels, votes.slice(1)));
	assert.throws(() => unblind(labels, [votes[0], votes[1], votes[1]]));
});
