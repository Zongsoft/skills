import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { evaluationInput, score } from './evaluations.mjs';
import { read } from './resources.mjs';

// A successful record must cover every stage of the corresponding fixture.
const required = {
	option: ['extract', 'Shop.dll', 'IConfiguration'],
	mapping: ['extract', 'XSD + key references', 'Catalog.dll + keys + property types', 'Schema'],
	csharp: ['extract', 'strict build', 'branch results', 'minimal block'],
	deploy: ['extract', 'dry run + report', 'literal copy']
};

// Fail closed when evidence belongs to a different run, a different rubric, or an incomplete subset.
export function combine(input, review, verification) {
	const { plan, records, sourceHash, planHash } = input;
	function index(report, rows, ids) {
		assert.equal(report.sourceHash, sourceHash, 'Recording changed');
		assert.equal(report.planHash, planHash, 'Evaluation plan changed');
		assert.deepEqual(rows.map(row => row.id).sort(), ids.sort(), 'Incomplete or duplicate evidence');
		return new Map(rows.map(row => [row.id, row]));
	}

	const judgments = index(review, review.groups.flatMap(g => g.results), plan.map(t => t.id));
	const tasks = plan.filter(t => t.task.artifact);
	if (tasks.length) assert(verification, 'Missing verification results');
	const artifacts = tasks.length ? index(verification, verification.rows, tasks.map(t => t.id)) : new Map();
	for (const { id, task } of tasks) {
		const result = artifacts.get(id);
		assert.equal(result.artifact, task.artifact);
		const stages = required[task.artifact];
		assert(stages, 'Unknown verification fixture');
		const end = result.failed === null ? stages.length : stages.indexOf(result.failed);
		assert(end >= 0, 'Invalid verification stage');
		assert.deepEqual(result.passed, stages.slice(0, end), 'Incomplete verification stages');
	}
	return score(plan, [...records.values()]).map(row => {
		const { verdict, reason } = judgments.get(row.id);
		assert(['pass', 'partial', 'fail'].includes(verdict));
		const verification = artifacts.get(row.id);
		const passed = row.route === true && row.matched && verdict === 'pass' && !verification?.failed;
		return { ...row, verdict, reason, verification, passed };
	});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [, , name, ...options] = process.argv;
	const input = evaluationInput(name, options);
	const sibling = suffix => input.file.replace(/\.json$/, '-' + suffix + '.json');
	const review = JSON.parse(read(sibling('review')));
	const verification = input.plan.some(t => t.task.artifact) ? JSON.parse(read(sibling('verification'))) : null;
	const rows = combine(input, review, verification);
	const { sourceHash, planHash } = input;
	fs.writeFileSync(sibling('results'), JSON.stringify({ sourceHash, planHash, rows }, null, 2));
	for (const kind of ['baseline', 'automatic', 'explicit', 'guard']) {
		const group = rows.filter(row => (row.guard ? 'guard' : row.mode) === kind);
		console.log(kind, group.filter(row => row.passed).length + '/' + group.length);
	}
	for (const row of rows.filter(r => r.mode !== 'baseline' && !r.passed)) {
		console.log(row.id, row.routing, row.issues, row.verdict, row.verification?.failed ?? '', row.verification?.diagnostics ?? []);
		process.exitCode = 1;
	}
}
