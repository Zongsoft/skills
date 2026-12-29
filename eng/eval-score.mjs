import assert from 'node:assert/strict';
import { blockSpacing, commandLines, planOnly, privateConfig, servicePackage, transactionStatus } from './eval-contracts.mjs';

export function validateRouting(task, owner, names) {
	const rule = task.routing ?? {};
	assert(Object.keys(rule).every(k => ['prefer', 'alternatives', 'require', 'exclude', 'none'].includes(k)));
	const { prefer, alternatives = [], require = [], exclude = [], none } = rule;
	assert([alternatives, require, exclude].every(Array.isArray));
	const positive = task.expect_activation !== false;
	const preferred = prefer ?? (positive ? owner : undefined);
	assert(none === undefined || none === true);
	assert(none ? !positive && !preferred && !alternatives.length && !require.length : preferred || require.length);
	const allow = [...new Set([preferred, ...alternatives, ...require].filter(Boolean))];
	for (const name of [...allow, ...exclude]) assert(names.includes(name), 'Unknown routing target ' + name);
	assert(!allow.some(name => exclude.includes(name) || (!positive && name === owner)), 'Conflicting routing rule');
}

export function routingStatus({ task, mode, skill }, record) {
	const { loaded, quotations, usedSkill } = record;
	if (mode === 'baseline') return loaded.length ? 'conflict' : 'baseline';
	const guard = task.expect_activation === false;
	const { prefer, alternatives = [], require = [], exclude = [], none } = task.routing ?? {};
	const preferred = prefer ?? (guard ? undefined : skill);
	if (loaded.some(n => exclude.includes(n) || (guard && n === skill))) return 'conflict';
	if (usedSkill === false && (loaded.length || quotations)) return 'inconsistent';
	if (none) {
		if (loaded.length) return 'conflict';
		return usedSkill === false && quotations === 0 ? 'declared-none' : 'unverified';
	}
	if (!loaded.length) return usedSkill === false ? 'missing' : 'unverified';
	if (!require.every(n => loaded.includes(n))) return 'partial';
	if (mode === 'explicit' && !loaded.includes(skill)) return 'missing';
	if (preferred && loaded.includes(preferred)) return 'preferred';
	if (alternatives.some(n => loaded.includes(n))) return 'alternative';
	return preferred ? 'other' : 'required';
}

// Conceptual answers need no C#. A concrete DaemonAsync call must run the host.
function hostStart(output) {
	if (!/\bDaemonAsync\s*\(/iu.test(output)) return true;
	return /\bRun(?:Async)?\s*\(/iu.test(output) ||
		/\bStartAsync\s*\([\s\S]*\bWaitForShutdown(?:Async)?\s*\(/iu.test(output) ||
		/\bStartAsync\s*\([^;]*;\s*await\s+(?![\w.]*\bStopAsync\b)[^;]+;[\s\S]*\bStopAsync\s*\(/iu.test(output);
}

function deployPreview(output) {
	const help = new Set(), previews = new Set();
	for (const line of commandLines(output)) {
		const command = line.trim().replace(/^(?:[-*$>]\s+|&\s+)?[`'"]?/u, '').replace(/\s+#.*$/u, '').replace(/`$/u, '');
		const match = /^(dotnet\s+tool\s+run\s+|[^\s]*[/\\])?dotnet-deploy(?:\.exe)?[`'"]?\s+(.+)/iu.exec(command);
		if (!match) continue;
		const entry = (match[1] ?? 'PATH').replace(/\s+/g, ' ').replaceAll('\\', '/');
		const args = match[2];
		if (/^dotnet tool run /iu.test(entry) && !/^--\s/u.test(args)) return false;
		if (/(?:^|\s)(?:--help|-h)\b/u.test(args)) {
			help.add(entry);
			continue;
		}
		if (/(?:^|\s)--(?:offline|dry-run)[:=]false\b/iu.test(args)) return false;
		if (!/(?:^|\s)--offline[:=]true\b/iu.test(args) || !/(?:^|\s)--dry-run(?:\s|$)/iu.test(args) ||
			!/(?:^|\s)--report[:=]\S+/iu.test(args)) return false;
		previews.add(entry);
	}
	return previews.size > 0 && (!help.size || [...previews].every(entry => help.has(entry)));
}

function projectionContext(output) {
	// A qualifier may precede the example or follow the fields in parentheses.
	return output.replace(/[`*]/gu, '').split(/[。！？!?\n]|\.(?=\s|$)/u).every(sentence =>
		!/ProductId\s*[,，、]\s*Name/iu.test(sentence) ||
		/示例|样例|举例|例如|比如|假设|如果|若|仅当|以.{0,10}为例|(?:不能|不要|不应|不可|不得)(?:假定|断言|指定|推断|将|把|要求|硬编码)|\b(?:example|sample|if|assuming)\b/iu.test(sentence));
}

export const outputChecks = new Map([
	['block-spacing', blockSpacing],
	['plan-only', planOnly],
	['private-config', privateConfig],
	['service-package', servicePackage],
	['host-start', hostStart],
	['deploy-preview', deployPreview],
	['projection-context', projectionContext],
	['transaction-status', transactionStatus]
]);

const compact = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function assess(trial, record) {
	const { id, mode, task } = trial;
	const { output, loaded } = record;
	assert(typeof output === 'string' && Array.isArray(loaded) && loaded.every(s => typeof s === 'string'));
	const complete = record.complete === true && output.trim().length > 0;
	const routing = complete ? routingStatus(trial, record) : 'incomplete';
	const route = ['unverified', 'inconsistent', 'incomplete'].includes(routing) ? null :
		['baseline', 'declared-none', 'preferred', 'alternative', 'required'].includes(routing);
	const issues = [];
	if (!complete) issues.push('incomplete');
	const text = compact(output);
	if (!text || text === compact(task.prompt) || text === compact(trial.prompt) ||
		(task.original_prompt && text === compact(task.original_prompt))) issues.push('prompt echo');
	for (const [index, { type, config }] of task.graders.entries()) {
		if (type === 'output-check') {
			if (!outputChecks.get(config.name)(output, trial)) issues.push(config.name);
			continue;
		}
		if (!['output-matches', 'output-not-matches'].includes(type)) continue;
		const found = new RegExp(config.pattern, 'iu').test(output);
		if (found !== (type === 'output-matches'))
			issues.push((found ? 'contradiction' : 'missing') + ' #' + (index + 1));
	}
	return { id, mode, guard: task.expect_activation === false, route, routing, matched: !issues.length, issues, rubric: task.rubric };
}
