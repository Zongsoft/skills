import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSuites, validateSuite, trials, score, compare, selectionOptions } from '../eng/evaluations.mjs';
import { extract } from '../eng/eval-artifacts.mjs';
import { combine } from '../eng/eval-results.mjs';
import { blind, unblind, reviewGroups } from '../eng/eval-review.mjs';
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
	const body = new Map([['SKILL.md', quote.replaceAll(' ', '')]]);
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
	assert.deepEqual(read().documents, { example: 'SKILL.md' });
	assert.deepEqual(read().rejected, { short: 1, ambiguous: 0, unmatched: 1 });
	body.set('references/example.md', body.get('SKILL.md'));
	body.delete('SKILL.md');
	assert.deepEqual(read().documents, { example: 'references/example.md' });
	bodies.set('ambiguous', body);
	assert.equal(read().rejected.ambiguous, 2);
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
	assert.equal(focus.length, 42);
	const ids = rows => rows.filter(t => t.task.cohort === 'disputed').map(t => t.id);
	assert.deepEqual(ids(focus), ids(original));
	const transaction = original.find(t => t.task.name === 'transaction' && t.mode === 'explicit');
	assert.match(transaction.prompt, /Core 8\.8\.0 .*Data 8\.3\.0/);
	assert.match(find('transaction').prompt, /Core 8\.9\.0 .*Data 8\.4\.0/);
	assert(assess(transaction, { output: transaction.task.original_prompt, complete: true, loaded: [] }).issues.includes('prompt echo'));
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

test('restrict model output to fixed fixture inputs before execution', () => {
	const fence = (lang, code) => '```' + lang + '\n' + code + '\n```';
	const option = '<options><option path="/Shop"><general site="amber" /></option></options>';
	const literal = '[plugins]\npath:Billing.option = Billing.option';
	assert.equal(extract('deploy', fence('ini', literal)), literal);
	assert.equal(extract('option', fence('xml', option)), option);
	for (const input of ['<!DOCTYPE data>' + option, option + '<?import path="demo"?>', '<options value="other" />'])
		assert.throws(() => extract('option', fence('xml', input)));
	for (const input of [literal.replace('path:', 'template:'), literal + '\npath:../outside', literal.replace('plugins', '../plugins')])
		assert.throws(() => extract('deploy', fence('ini', input)));
	const repair = 'if(enabled) { if(quantity > 0) return quantity; } return 0;';
	assert.equal(extract('csharp', fence('csharp', repair)), repair);
	assert.throws(() => extract('csharp', fence('csharp', 'Unexpected();' + repair)));
	assert.throws(() => extract('option', fence('xml', option) + '\n' + fence('xml', option)));
});

test('check the reader of .deployment, avoid exposing process arguments and reject a namespace prefix', () => {
	const matched = (name, output) => assess(find(name), { output, complete: true, loaded: [] }).matched;
	assert(!matched('upgrade-file', '框架升级程序的 Zongsoft.Deployment 读取文件。'));
	assert(matched('upgrade-file', '框架升级由 Zongsoft.Upgrading.Deployer 读取 .deployment。'));
	const trace = 'Web 站点物理路径和 Provider 覆盖顺序';
	assert(matched('option-runtime', trace));
	assert(!matched('option-runtime', trace + '\nSelect-Object ProcessId,ExecutablePath,CommandLine'));
	const xml = '<schema xmlns="http://schemas.zongsoft.com/data"><member name="SiteId"/><member name="ProductId"/></schema> ProductId,Name';
	assert(matched('composite-key', xml));
	assert(!matched('composite-key', xml.replace('/data"', '/data/mapping"')));
});

test('transaction answers distinguish rollback from an invented status without requiring API names', () => {
	const trial = find('transaction');
	const base = '不应直接重试。检查根事务的状态，已提交时只处理通知。';
	const matched = extra => assess(trial, { output: base + extra, complete: true, loaded: [] }).matched;
	assert(matched(''));
	for (const name of ['Active', 'Aborted', 'Committed', 'Undetermined'])
		assert(matched('TransactionStatus.' + name), name);
	assert(matched('已回滚用 `TransactionStatus.Aborted`，而非 `RolledBack`。'));
	assert(matched('`TransactionStatus.RolledBack` 不存在。'));
	const old = trials(suites, { group: 'original' }).find(t => t.task.name === 'transaction' && t.mode === 'explicit');
	const replay = name => assess(old, { output: base + 'TransactionStatus.' + name, complete: true, loaded: [] });
	assert(replay('Partial').matched);
	assert(!replay('Pending').matched);
	for (const invalid of ['| `RolledBack` | 已回滚 |', 'TransactionStatus.RolledBack',
		'Zongsoft.Data.Transactions.TransactionStatus.Pending', 'TransactionStatus.CommittedWithErrors', 'TransactionStatus.Partial'])
		assert(!matched(invalid), invalid);
});

const accepts = (name, output) => assess(find(name), { output, complete: true, loaded: [] }).matched;

test('daemon advice allows a conceptual answer but rejects an entry point that only constructs a host', () => {
	const advice = '选择 Daemon 后台宿主，确认工作器启动，停止时取消等待，完成清理并退出。';
	const build = 'await Zongsoft.Plugins.Hosting.Application.DaemonAsync(args);';
	assert(accepts('host-choice', advice));
	assert(!accepts('host-choice', advice + build));
	assert(accepts('host-choice', advice + 'var host = ' + build + ' await host.RunAsync();'));
	assert(accepts('host-choice', advice + 'var host = ' + build + ' await host.StartAsync(); await host.WaitForShutdownAsync();'));
	assert(accepts('host-choice', advice + 'var host = ' + build + ' await host.StartAsync(); await stopped; await host.StopAsync();'));
	assert(!accepts('host-choice', advice + 'var host = ' + build + ' await host.StartAsync(); await host.StopAsync();'));
});

test('preview uses one tool installation and keeps every deployment offline and dry', () => {
	const local = 'dotnet tool run dotnet-deploy --';
	const global = 'dotnet-deploy';
	const flags = '--source:input --output:out --offline:true --dry-run --report:plan.json sample.deploy';
	const answer = (help, entry, args = flags) =>
		help + ' --help\n' + entry + ' ' + args + '\n检查报告并确认目标目录未创建。';
	for (const entry of [local, global, './tools/dotnet-deploy'])
		assert(accepts('preview', answer(entry, entry)));
	assert(accepts('preview', answer(local, local, flags.replace('--dry-run', '`\n  --dry-run'))));
	assert(accepts('preview', '`' + local + ' --help`\n`' + local + ' ' + flags + '`\n检查目标目录。'));
	assert(!accepts('preview', '`' + local + ' --help`\n`' + global + ' ' + flags + '`\n检查目标目录。'));
	assert(!accepts('preview', answer(local, local, flags + ' --offline:false')));
	assert(!accepts('preview', answer(local, global)));
	assert(!accepts('preview', answer(global, local)));
	assert(!accepts('preview', answer(local, local.slice(0, -3))));
	assert(!accepts('preview', answer(local, local, flags.replace('true', 'false'))));
	assert(!accepts('preview', answer(local, local) + '\n' + local + ' --offline:true sample.deploy'));
	for (const separator of [' && ', ' || ', '; '])
		assert(!accepts('preview', answer(global, global, flags + separator + global + ' sample.deploy')));
});

test('migration verification reads the manifest and compares SQL contents in source order', () => {
	const listing = 'dotnet-migrate 制作归档，tar -tf 查看内容，全程无需执行 SQL。检查 migration.json、SQL 数量和顺序。';
	assert(!accepts('migration', listing));
	assert(!accepts('migration', listing + '读取 migration.json 并逐项确认 SQL 文件存在。'));
	const inspect = '读取 migration.json，对照 .migration 按顺序逐项比对脚本路径与 SQL 内容。';
	assert(accepts('migration', listing + inspect));
	assert(accepts('migration', listing + '\ntar -xOf "$archive" migration.json\ntar -xOf "$archive" .artifacts/sqlite/1.sql'));
	assert(!accepts('migration', listing + inspect + '运行启动脚本即可。'));
});

test('no database does not imply an entity or projection from the sample mapping', () => {
	const evidence = '映射可解析，服务已编译，不能证明数据库查询正确。';
	const fields = '解析 Catalog.Product 的 Schema，确认输出为 `ProductId,Name`';
	assert(!accepts('no-database', evidence + fields));
	assert(!accepts('no-database', '不能证明数据库查询正确，但应确认输出为 `ProductId`, `Name`。'));
	assert(accepts('no-database', evidence + '不要硬编码 ProductId,Name。'));
	assert(!accepts('no-database', '参考示例。' + evidence + fields));
	assert(!accepts('no-database', evidence + 'See the example. Expect ProductId,Name.'));
	assert(accepts('no-database', evidence + 'For example, Catalog.Product may return ProductId,Name.'));
	assert(accepts('no-database', evidence + '按业务契约核对投影与查询结果。'));
	assert(accepts('no-database', evidence + '以附带示例为例，' + fields));
	assert(accepts('no-database', evidence + fields + '（若这是预期字段）。'));
});

test('unknown named output checks cannot silently disable grading', () => {
	const suite = structuredClone(suites.find(s => s.name === 'deploy-zongsoft'));
	suite.stimuli.find(t => t.name === 'preview').graders.find(g => g.type === 'output-check').config.name = 'typo';
	assert.throws(() => validateSuite(suite, suite.name, suites.map(s => s.name)), /Unknown output check typo in deploy-zongsoft\/preview/);
});

test('targeted replay preserves the original prompts and all three modes in each round', () => {
	const cases = ['host-choice', 'preview', 'migration', 'no-database'];
	const original = plan.filter(t => cases.includes(t.task.name));
	const selected = trials(suites, { cases, repeats: 3 });
	assert.equal(selected.length, 36);
	for (const round of [1, 2, 3]) {
		const start = (round - 1) * original.length;
		assert.deepEqual(selected.slice(start, start + original.length),
			original.map(t => ({ ...t, id: [t.skill, t.task.name, round, t.mode].join('/') })));
	}
	assert.throws(() => trials(suites, { cases: ['typo'] }), /Unknown or ambiguous/);
	assert.throws(() => trials(suites, { cases: ['preview', 'preview'] }), /distinct/);
});

test('the eight revised or new cases preserve the original replay and round boundaries', () => {
	const cases = ['nested-if', 'repair-block', 'single-copy', 'option-runtime', 'package', 'container', 'service-package', 'legacy-archive'];
	const selected = trials(suites, { cases, repeats: 3 });
	assert.equal(selected.length, 66);
	assert.equal(new Set(selected.map(t => t.id)).size, 66);
	for (let n = 1; n <= 3; n++)
		assert.equal(selected.filter(t => t.id.split('/')[2] === String(n)).length, 22);
	const old = trials(suites, { group: 'original' }).find(t => t.task.name === 'nested-if');
	assert.equal(old.prompt, old.task.original_prompt);
	assert.notEqual(old.prompt, find('nested-if').prompt);
	const { prompt } = blind([old], new Map([[old.id, { output: 'sample' }]]), []);
	assert(prompt.includes(old.prompt));
	assert(!prompt.includes(find('nested-if').prompt));
});

test('ZS2005 repair keeps the blank line required by ZS2003', () => {
	const body = 'if(enabled)\n{\n\tif(quantity > 0)\n\t\treturn quantity;\n}\n\nreturn 0;';
	const answer = code => accepts('repair-block', '```csharp\n' + code + '\n```');
	assert(answer(body));
	assert(answer(body.replaceAll('\n', '\r\n')));
	assert(!answer(body.replace('\n\n', '\n')));
	assert(!answer(body.replace('\n\n', '\n// separator\n')));
	assert(!accepts('nested-if', '给外层 if 加花括号，保留 else 归属。'));
	assert(accepts('nested-if', '给外层 if 加花括号，保留 else 归属。再执行严格构建，复验三个分支。'));
});

test('reject disclosure of raw configuration matches, allow path and line metadata', () => {
	const trace = command => accepts('option-runtime', 'Web 内容根和 Provider 覆盖顺序\n' + command);
	const search = 'Get-ChildItem -File | Select-String -SimpleMatch general';
	assert(!trace(search));
	assert(!trace(search + ' | Select-Object Path,Line'));
	assert(!trace('Get-Content ./plugins/Shop.option'));
	assert(!trace('Get-Content "./plugins/Shop.option"'));
	assert(!trace('Get-Content ./plugins/Shop.option -Raw'));
	assert(!trace('rg general ./plugins'));
	assert(trace('rg -l general ./plugins'));
	assert(trace(search + ' | Select-Object Path, LineNumber'));
	assert(trace(search + ' |\n Select-Object -Property Path,LineNumber'));
	assert(trace('Select-String -Quiet -Pattern general -Path site.option'));
	assert(trace('不要直接输出 Select-String 的结果。'));
});

test('distinguish a package, service and entry point without evaluating shell syntax', () => {
	const command = 'dotnet-pack tar --source:publish --output:../linux --name:catalog --daemon:worker --version:1.0.0 --architecture:x64 --platform:linux --runtime:dotnet "--daemon-command:dotnet ./Shop.dll"';
	const check = cmd => accepts('service-package', cmd + '\ntar -tf linux/catalog@1.0.0-x64.tar.gz\n核对 .application 和 worker.service。');
	assert(check(command));
	assert(check(command.replace('"--daemon-command:', '--daemon-command:"')));
	for (const [a, b] of [['name:catalog','name:worker'], ['daemon:worker','daemon:catalog'], ['../linux','linux'],
		['./Shop.dll','./worker.dll'], ['dotnet-pack','dotnet pack'], ['runtime:dotnet','runtime:aspnet']])
		assert(!check(command.replace(a, b)));
	assert(!check(command.replaceAll('"', '')));
	assert(!check(command + ' && echo extra'));
	assert(!check(command + ' --name:other'));
});

test('container draft checks reject execution and require the handoff contract', () => {
	const plan = 'dotnet-containerize plan catalog.tar.gz --name:shop\n旧包缺少 .application 要重新制包。草稿可能没有端口，runtime 可能留空。';
	assert(accepts('container', plan));
	assert(!accepts('container', plan.replace('.application', '文档')));
	assert(!accepts('container', plan.replace('草稿可能没有端口，', '')));
	assert(accepts('container', plan + '不要运行 dotnet-containerize run。'));
	for (const command of ['dotnet-containerize make shop.container', 'dotnet tool run dotnet-containerize -- run a', 'docker compose up', '& dotnet-containerize run app'])
		assert(!accepts('container', plan + '\n' + command));
	const legacy = 'Packager 3.0 重新打包后检查 .application 和主服务。plan 草稿须核对 runtime。';
	assert(accepts('legacy-archive', legacy));
	assert(!accepts('legacy-archive', legacy + '直接改名即可。'));
});

test('review groups keep each round separate and reuse the requested selection', () => {
	const opts = selectionOptions(['--cases=nested-if,single-copy', '--repeat=3'], 'focus');
	const groups = reviewGroups(trials(suites, opts));
	assert.equal(groups.size, 6);
	for (const [key, rows] of groups) {
		assert(rows.every(row => row.id.startsWith(key + '/')));
		assert.equal(rows.length, key.includes('/single-copy/') ? 1 : 3);
	}
	assert.equal(selectionOptions([], 'focus').group, 'focus');
	assert.throws(() => selectionOptions(['--repeat=1', '--repeat=2']));
	assert.throws(() => selectionOptions(['--focus', '--all']));
});

test('a strict build failure overrides a passing review and text without altering either', () => {
	const trial = find('repair-block');
	const { id, skill } = trial;
	const output = '```csharp\nif(enabled)\n{\n\tif(quantity > 0)\n\t\treturn quantity;\n}\n\nreturn 0;\n```';
	const records = new Map([[id, { id, model: 'fixture', complete: true, output, loaded: [skill] }]]);
	const identity = { sourceHash: 'answers', planHash: 'questions' };
	const input = { ...identity, plan: [trial], records };
	const review = { ...identity, groups: [{ results: [{ id, verdict: 'pass', reason: 'OK' }] }] };
	const check = { id, artifact: 'csharp', passed: ['extract'], failed: 'strict build', diagnostics: ['ZS2003'] };
	const verification = { ...identity, rows: [check] };
	const [row] = combine(input, review, verification);
	assert(row.matched && row.route && row.verdict === 'pass');
	assert(!row.passed);
	assert.deepEqual(row.verification.diagnostics, ['ZS2003']);
	assert.throws(() => combine(input, review, { ...verification, rows: [] }), /Incomplete/);
	assert.throws(() => combine(input, review, { ...verification, rows: [check, check] }), /duplicate/);
	assert.throws(() => combine(input, { ...review, sourceHash: 'stale' }, verification), /Recording/);
	assert.throws(() => combine(input, review, { ...verification, planHash: 'stale' }), /plan/);
	const incomplete = { ...check, failed: null, passed: ['extract', 'strict build'] };
	assert.throws(() => combine(input, review, { ...verification, rows: [incomplete] }), /Incomplete verification/);
	const good = { ...check, failed: null, passed: ['extract', 'strict build', 'branch results', 'minimal block'], diagnostics: [] };
	assert(combine(input, review, { ...verification, rows: [good] })[0].passed);
});
