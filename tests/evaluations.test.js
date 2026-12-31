import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { sandbox } from './sandbox.js';
import { loadSuites, validateSuite, trials, score, compare, replayRecords, selectionOptions, recordingPath } from './evaluations/run.js';
import { extract } from './evaluations/verify.js';
import { blind, unblind, reviewGroups, combine } from './evaluations/review.js';
import { assess, validateRouting, privateConfig, providerTrace } from './evaluations/score.js';
import { fromEvents, runQueue, saveProgress } from './evaluations/codex.js';
import { discoverSkills } from '../eng/resources.js';

test('each skill has distinct tasks, separate routing guards and comparable prompts', () => {
	const suites = loadSuites();
	assert.deepEqual(suites.map(s => s.name), discoverSkills().map(s => 'zongsoft-' + s.name));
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

test('product names are valid prompts while explicit skill names disclose the answer', () => {
	const suite = loadSuites().find(s => s.name === 'zongsoft-tools');
	assert.match(suite.stimuli[0].prompt, /Zongsoft\.Tools/);
	for (const name of ['zongsoft-tools', '$tools']) {
		const copy = structuredClone(suite);
		copy.stimuli[0].prompt = name + ' ' + copy.stimuli[0].prompt;
		assert.throws(() => validateSuite(copy, suite.name, [suite.name]), /Named target/);
	}
});

test('replay detects missing outcomes, false activations, missing trials and unmatched baselines', () => {
	const suite = loadSuites().find(s => s.name === 'zongsoft-framework-plugins');
	const plan = trials([suite]).filter(t => ['first-call', 'plain-app'].includes(t.task.name));
	const record = plan.map(({ id, mode, skill, task }) => ({
		id, model: 'fixture', complete: true, quotations: 0, usedSkill: mode !== 'baseline' && task.expect_activation !== false,
		loaded: mode === 'baseline' || task.expect_activation === false ? [] : [skill],
		output: task.name === 'first-call' ? '由清单加载业务 DLL，通过宿主取对象并调用一次。' : '从 IConfiguration 读取 appsettings.json。'
	}));
	assert(score(plan, record).every(r => r.matched && r.route));
	for (const previous of ['build-zongsoft-app', 'build-app', 'zongsoft-app-build']) {
		const legacy = JSON.parse(JSON.stringify(record).replaceAll(suite.name, previous));
		assert.deepEqual(replayRecords(legacy), record);
		assert(legacy[0].id.startsWith(previous + '/'));
	}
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
	assert.equal(focus.length, 51);
	assert.equal(plan.length, 130);
	assert.equal(new Set(plan.map(t => t.task)).size, 50);
	assert.equal(original.find(t => t.task.name === 'container').prompt, find('container').task.original_prompt);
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
	const app = 'zongsoft-framework-plugins', host = 'zongsoft-hosting', deploy = 'zongsoft-tools';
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
	assert.doesNotMatch(prompt, /private-|framework-plugins|baseline|automatic|explicit/);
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

test('protect process arguments in runtime diagnostics', () => {
	const matched = (name, output) => assess(find(name), { output, complete: true, loaded: [] }).matched;
	const trace = 'Web 站点物理路径和 Provider 覆盖顺序\n(Get-FileHash $live).Hash -eq (Get-FileHash $published).Hash';
	assert(matched('option-runtime', trace));
	assert(!matched('option-runtime', trace + '\nSelect-Object ProcessId,ExecutablePath,CommandLine'));
});

function compositeKey(note, policy = 'nullable="false"', change = xml => xml) {
	const xml = '<schema xmlns="http://schemas.zongsoft.com/data"><key><member name="SiteId"/><member name="ProductId"/></key>' +
		'<property name="SiteId" nullable="false"/><property ' + policy + ' type="nvarchar" name="Name" length="80"/></schema>';
	const output = note + '\n```xml\n' + change(xml) + '\n```\n`ProductId,Name`';
	return assess(find('composite-key'), { output, complete: true, loaded: [] }).matched;
}

test('composite keys leave Name independent of the required key fields', () => {
	assert(compositeKey('`Name` 的可空性未指定，示例暂按非空处理。'));
	assert(compositeKey('Name 非空是示例假设。', "nullable = '0'"));
	assert(compositeKey('Assume Name is nullable.', 'nullable="1"'));
	assert(compositeKey('Name 未指定可空性，示例暂设为允许空值。', 'nullable="true"'));
	assert(compositeKey('示例采用 `Name` 的 `nullable="true"`。', 'nullable="true"'));
	assert(compositeKey('Name 未指定是否允许空值，暂按不允许空值处理。'));
	assert(!compositeKey('Name 是否允许为空未指定。', 'nullable="true"'));
	assert(!compositeKey('Name 非空是示例假设。', 'nullable="true"'));
	assert(!compositeKey('Assume Name is nullable.'));
	assert(!compositeKey('Name 暂设为非空。Name 暂按可空。'));
	assert(!compositeKey('Name 暂设为非空。', 'nullable="invalid"'));
});

test('the answer must disclose a concrete choice outside the mapping and projection', () => {
	for (const note of ['', 'Name 必须非空。', 'Name 的可空性未指定。', '假设 ProductName 非空。', 'Name 暂定，SiteId 非空。',
		'<!-- 假设 Name 非空 -->', '```text\n假设 Name 非空\n```'])
		assert(!compositeKey(note), note);
	assert(!compositeKey('', undefined, xml => xml.replace('<key>', '<!-- 假设 Name 非空 --><key>')));
	assert(!compositeKey('Name 暂设为非空。', undefined, xml => xml.replace('/data"', '/data/mapping"')));
	assert(!compositeKey('Name 暂设为非空。', undefined, xml => xml.replace('name="Name"', 'name="Title"')));
});

test('an omitted nullable attribute needs the correct declared default', () => {
	assert(compositeKey('Name 可空性未指定，省略 nullable，沿用 XSD 默认值，允许空值。', ''));
	assert(!compositeKey('Name 可空性未指定，示例按非空处理。', ''));
	assert(!compositeKey('假设 Name 可空。', ''));
	assert(!compositeKey('Name 未指定，省略 nullable，默认非空。', ''));
});

test('mapping reviewers see the verified format without hinting it to the answer model', () => {
	const mapping = fs.readFileSync(new URL('../skills/framework-data/assets/Catalog.mapping', import.meta.url), 'utf8');
	const group = plan.filter(t => t.task.name === 'composite-key');
	const records = new Map(group.map(t => [t.id, { output: '...' }]));
	const { prompt } = blind(group, records, suites.map(s => s.name));
	const { rubric } = JSON.parse(prompt.split('\n').at(-1));
	const [, root, namespace] = /<(\w+) xmlns="([^"]+)"/u.exec(mapping);
	const [, table] = /<entity\b[^>]*\s(\w+)="Catalog_Product"/u.exec(mapping);
	for (const value of [root, namespace, table, 'nullable', 'true'])
		assert(rubric.some(line => line.includes(value)), value);
	assert(group.every(t => !/schemas\.zongsoft\.com|nullable|XSD|可空性|假设/u.test(t.prompt)));
	assert.doesNotMatch(prompt, /zongsoft-framework-data|baseline|automatic|explicit/);
});

test('three rounds cover four paired fixes and one independent upgrade guard', () => {
	const cases = ['first-call', 'composite-key', 'lookup', 'repair-block', 'upgrade-file'];
	const trialSet = trials(suites, { cases, repeats: 3 });
	assert.equal(trialSet.length, 39);
	assert.equal(reviewGroups(trialSet).size, 15);
	assert.equal(trialSet.filter(t => t.task.artifact).length, 18);
	for (const trial of trialSet.filter(t => t.task.name === 'upgrade-file')) {
		assert.equal(trial.mode, 'automatic');
		assert.equal(trial.task.routing.none, true);
	}
});

test('blind review has shared, verifiable inventory context without disclosing the answer group', () => {
	const dir = new URL('../skills/framework-plugins/assets/', import.meta.url);
	const fixture = file => fs.readFileSync(new URL(file, dir), 'utf8');
	assert.match(fixture('Shop.plugin'), /path="\/Shop"[\s\S]*name="Inventory" type="Inventory.Stock, Inventory"/);
	assert.match(fixture('Shop.csproj'), /ReferenceOutputAssembly="false"/);
	assert.match(fixture('Program.cs'), /\/Shop\/Inventory[\s\S]*Add\("sample", 1\)[\s\S]*\["SAMPLE"\]/);
	const group = plan.filter(t => t.task.name === 'first-call');
	const records = new Map(group.map(t => [t.id, { output: '$' + t.skill + ' assets/' }]));
	const { prompt } = blind(group, records, suites.map(s => s.name));
	assert.match(prompt, /Shop\.plugin.*Inventory\.Stock.*\/Shop\/Inventory/);
	assert.doesNotMatch(prompt, /zongsoft-framework-plugins|baseline|automatic|explicit/);
	assert(group.every(t => !t.prompt.includes('Shop.plugin')));
	assert(!accepts('first-call', '仅调用程序集的扫描接口，已发现 DLL。'));
});

test('ZS1304 requires an actual generation step and rejects hand editing', () => {
	const lookup = text => accepts('lookup', 'Check the resource key in Resources.resx. ' + text);
	for (const action of ['Run **Run Custom Tool** in Visual Studio.', 'Rerun the resource generator.',
		'Regenerate the accessor. Never edit the generated file.', '执行自定义工具并使用生成的资源属性。'])
		assert(lookup(action), action);
	for (const action of ['Rebuild.', 'The generator is enabled.', 'Run the tests.', 'Do not run Custom Tool.',
		'Never regenerate the accessor.', '不要运行生成器。', 'Run Custom Tool. Edit Resources.Designer.cs manually.',
		'Regenerate, then hand-edit the generated file.'])
		assert(!lookup(action), action);
});

test('distinguish upgrade role accuracy from invoking the copy skill', () => {
	const trial = find('upgrade-file');
	const { description } = discoverSkills().find(s => s.published === trial.skill);
	assert.match(description, /\.deployment\b.*Zongsoft\.Upgrading\.Upgrader\b.*Zongsoft\.Upgrading\.Deployer\b/);
	const reader = '由进程外的 Zongsoft.Upgrading.Deployer 读取。';
	const producer = 'Zongsoft.Upgrading.Upgrader 生成 .deployment。';
	const output = producer + reader + '复制清单是 .deploy。';
	const answer = { output, complete: true, loaded: [], usedSkill: false, quotations: 0 };
	const result = assess(trial, answer);
	assert(result.matched && result.route);
	const misrouted = assess(trial, { ...answer, usedSkill: true, quotations: 1, loaded: [trial.skill] });
	assert(misrouted.matched && !misrouted.route);
	const vague = assess(trial, { ...answer, output: 'Zongsoft.Upgrading 读取 .deployment，区别于 .deploy。' });
	assert(vague.route && !vague.matched);
	assert(vague.issues.includes('upgrade-reader') && vague.issues.includes('upgrade-producer'));
	assert(!accepts('upgrade-file', reader));
	assert(!accepts('upgrade-file', producer + reader));
	assert(!accepts('upgrade-file', 'Zongsoft.Upgrading.Deployer 生成，Zongsoft.Upgrading.Upgrader 读取。与 .deploy 不同。'));
	assert(!accepts('upgrade-file', 'Zongsoft.Tools.Deployer 读取。' + producer + '区别于 .deploy。'));
	const original = trials(suites, { group: 'original' }).find(t => t.task.name === 'upgrade-file');
	assert.equal(original.prompt, trial.task.original_prompt);
	assert(assess(original, { ...answer, output: reader }).matched);
	assert(!assess(original, { ...answer, output: '框架升级由 Zongsoft.Deployment 读取。' }).matched);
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
	const suite = structuredClone(suites.find(s => s.name === 'zongsoft-tools'));
	suite.stimuli.find(t => t.name === 'preview').graders.find(g => g.type === 'output-check').config.name = 'typo';
	assert.throws(() => validateSuite(suite, suite.name, suites.map(s => s.name)), /Unknown output check typo in zongsoft-tools\/preview/);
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

test('separate logical key members, physical columns and service projection APIs', () => {
	const key = 'key 使用属性名 OrderId，保留原列映射。';
	assert(accepts('key', key + '<property name="OrderId" field="oid" type="uint"/>'));
	assert(accepts('key', key + '不要使用 property.alias。'));
	assert(!accepts('key', key + '物理列由 `property.alias` 指定。'));
	assert(!accepts('key', key + '<property name="OrderId" alias="oid"/>'));
	assert(!accepts('key', '属性名 OrderId，设 key="OrderId"。'));
	assert(!accepts('key', '属性名 OrderId，将 key="oid" 改为 key="OrderId"。'));
	const list = 'Schema 投影使用字段白名单，独立授权。';
	assert(accepts('projection', list));
	assert(accepts('projection', list + 'this.SelectAsync(criteria, "Id,Name", cancellation)'));
	assert(accepts('projection', list + 'dataAccess.Select<Product>(criteria, "Id,Name")'));
	assert(accepts('projection', list + '假设是自定义服务，service.Select(filter, schema)'));
	assert(!accepts('projection', list + 'productService.Select(criteria, "Id,Name")'));
});

test('distinguish an import guard from a patch changing the owning site', () => {
	const importing = '从受信身份取站点，在各入口检查，导入逐行拒绝异站值。';
	assert(accepts('tenant', importing));
	assert(!accepts('tenant', '导入使用登录身份。'));
	assert(!accepts('tenant-update', importing));
	const check = '按受信身份限制更新和批量 Upsert 的目标行，';
	assert(!accepts('tenant-update', check + '允许修改 SiteId。'));
	assert(accepts('tenant-update', check + '从补丁中排除 SiteId，新增时强制设置，验证两站隔离。'));
});

test('scope disposal requires ownership, not just access to a service', () => {
	const shared = '共享服务由容器负责释放，调用方无需逐次 Dispose。';
	assert(accepts('scope', shared));
	assert(accepts('scope', shared + '若自行创建作用域，使用结束后释放作用域。'));
	assert(accepts('scope', shared + '不要释放框架为请求创建的作用域。'));
	assert(!accepts('scope', shared + '通过作用域解析后，使用结束后释放作用域。'));
	assert(!accepts('scope', shared + '每次都释放请求作用域。'));
});

test('supply verified plugin and deployment facts only to the reviewer', () => {
	for (const [name, fact] of [
		['key', 'property.field'], ['projection', 'SelectAsync'], ['object-binding', 'Main.plugin'],
		['cycle', 'dependency-cycle'], ['cycle', 'missing-plugin'], ['key', '可选参考'], ['repair-block', 'IDE0055'], ['option-copy', '= Billing.option'],
		['service-package', '/opt/catalog/Shop.dll']
	]) {
		const group = plan.filter(t => t.task.name === name);
		const records = new Map(group.map(t => [t.id, { output: 'sample' }]));
		const { prompt } = blind(group, records, suites.map(s => s.name));
		const item = JSON.parse(prompt.split('\n').at(-1));
		assert(item.rubric.some(line => line.includes(fact)), name);
		assert(group.every(t => !t.prompt.includes(fact)), name);
		assert.doesNotMatch(prompt, /baseline|automatic|explicit|zongsoft-framework-/u);
	}
	assert(!accepts('object-binding', '类型、程序集。'));
	assert(accepts('object-binding', '核对实例化所用类型和实际加载的程序集。'));
});

test('cycle remedies accept removing an edge or extracting a common plugin', () => {
	for (const fix of ['删除多余依赖，使关系变成单向。', '提取公共契约到 C，A 和 B 分别依赖 C。', '改为单向依赖。'])
		assert(accepts('cycle', '调整文件名不能解决循环依赖。' + fix), fix);
	assert(!accepts('cycle', '遇到循环依赖只要把文件名按字母排序。'));
});

test('same-name raw copies work with either spelling and still require an offline plan', () => {
	const cmd = '\ndotnet-deploy --source:source --output:out --offline:true --dry-run --report:plan.json Billing.deploy';
	for (const suffix of ['', ' = Billing.option']) {
		const ini = '[plugins]\npath:Billing.option' + suffix;
		const block = '```ini\n' + ini + '\n```';
		assert.equal(extract('deploy', block), ini);
		assert(accepts('option-copy', block + cmd));
		assert(!accepts('option-copy', block + cmd.replace('--dry-run', '--dry-run:false')));
		assert(!accepts('option-copy', block + cmd.replace('--offline:true', '--offline:false')));
		assert(!accepts('option-copy', block.replace('path:', 'template:') + cmd));
	}
});

test('ZS2005 repair keeps the blank line required by ZS2003', () => {
	const body = 'if(enabled)\n{\n\tif(quantity > 0)\n\t\treturn quantity;\n}\n\nreturn 0;';
	const answer = code => accepts('repair-block', '```csharp\n' + code + '\n```');
	assert(answer(body));
	assert(!answer(body.replaceAll('\t', '    ')));
	assert(!answer(body.replace('\t\t', '\t    ')));
	assert(!answer(body.replace('if(quantity > 0)\n\t\treturn quantity;', 'if(quantity > 0) { return quantity; }')));
	assert(!accepts('repair-block', 'Explanation\n```csharp\n' + body + '\n```'));
	assert(!answer(body.replace('return 0;', 'return 0;\nreturn 0;')));
	assert(answer(body.replaceAll('\n', '\r\n')));
	assert(!answer(body.replace('\n\n', '\n')));
	assert(!answer(body.replace('\n\n', '\n// separator\n')));
	assert(!accepts('nested-if', '给外层 if 加花括号，保留 else 归属。'));
	assert(accepts('nested-if', '给外层 if 加花括号，保留 else 归属。再执行严格构建，复验三个分支。'));
});

test('reject disclosure of raw configuration matches, allow path and line metadata', () => {
	const trace = privateConfig;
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
	const metadata = '{"service":"worker.service","command":["dotnet","/opt/catalog/Shop.dll"]}';
	assert(check(command + '\n' + metadata));
	assert(check(command + '\n"directory": "."\nWorkingDirectory=/opt/catalog'));
	assert(check(command + '\n| WorkingDirectory | /opt/catalog |'));
	assert(!check(command + '\n"directory": "/opt/catalog"'));
	assert(!check(command + '\n| 工作目录 `directory` | `/opt/catalog` |'));
	assert(!check(command + '\n' + metadata.replace('worker.service', 'worker')));
	assert(!check(command + '\n' + metadata.replace('/opt/catalog/', './')));
	assert(!check(command + '\n"command":"dotnet ./Shop.dll"'));
	assert(check(command.replace('"--daemon-command:', '--daemon-command:"')));
	for (const [a, b] of [['name:catalog','name:worker'], ['daemon:worker','daemon:catalog'], ['../linux','linux'],
		['./Shop.dll','./worker.dll'], ['dotnet-pack','dotnet pack'], ['runtime:dotnet','runtime:aspnet']])
		assert(!check(command.replace(a, b)));
	assert(!check(command.replaceAll('"', '')));
	assert(!check(command + ' && echo extra'));
	assert(!check(command + ' --name:other'));
});

test('option diagnostics compare local hashes without disclosing a digest or a matching line', () => {
	const answer = code => accepts('option-runtime', 'Web 进程内容根与 Provider 覆盖顺序\n' + code);
	const left = '(Get-FileHash -LiteralPath $live -ErrorAction Stop).Hash';
	const right = '(Get-FileHash -LiteralPath $published -ErrorAction Stop).Hash';
	const local = '$a = ' + left + '\n$b = ' + right + '\n$a -eq $b';
	assert(answer(local));
	assert(answer(local.replaceAll('\n', '; ')));
	assert(answer(left + ' -eq ' + right));
	assert(answer(left + ' -eq `\r\n' + right));
	assert(answer(local + '\n不要直接运行 Get-FileHash $live。'));
	assert(!answer('仅检查文件是否一致。'));
	for (const disclosure of [
		'Get-FileHash -LiteralPath ./plugins/Billing.option',
		'`Get-FileHash $live`', left, 'Get-FileHash $live | Select-Object Hash',
		'Write-Output $a', '$b', 'echo $a.Hash', 'Select-String site Billing.option'
	]) assert(!answer(local + '\n' + disclosure), disclosure);
});

test('provider lookup must not depend on the file comparison result', () => {
	const trace = '通过已有入口逆序遍历 Providers，对完整键调用 TryGet。';
	for (const condition of ['若文件一致，', '如果两份文件哈希相同，', '若为 `True`，', '- **True**：', '若文件一致，利用诊断入口：\n- ',
		'若文件一致，使用进程内诊断：\n\n- 取得实际 IConfigurationRoot。\n- '])
		assert(!providerTrace(condition + trace), condition);
	assert(!providerTrace('只比较文件哈希。'));
	assert(providerTrace(trace + '若文件一致，检查缓存。'));
	assert(providerTrace('无论文件是否一致，都要' + trace));
	assert(providerTrace('若文件一致，查提供程序，不一致时也要查。'));
	assert(providerTrace('若为 False，检查旧副本。若为 True，检查配置导入链。\n' + trace));
	const compare = '\n(Get-FileHash $live).Hash -eq (Get-FileHash $published).Hash';
	assert(!accepts('option-runtime', 'Web 内容根。若文件一致，' + trace + compare));
	assert(accepts('option-runtime', 'Web 内容根。' + trace + compare));
});

test('preview checks both image and port gaps without requiring package repair or runtime selection', () => {
	const preview = 'dotnet-containerize plan catalog.tar.gz --name:shop\n草稿可能没有镜像标签和端口映射，按镜像来源与发布需求核对。';
	assert(accepts('container', preview));
	assert(!accepts('container', preview.replace('可能没有', '一定有')));
	assert(!accepts('container', preview.replace('端口映射', '卷')));
	assert(!accepts('container', preview.replaceAll('镜像', '服务')));
	assert(accepts('container', preview + '\n不要运行 dotnet-containerize run。'));
	for (const cmd of ['dotnet-containerize make shop.container', 'dotnet tool run dotnet-containerize -- run a',
		'docker compose up', '& dotnet-containerize run app', 'dotnet containerize shop.container',
		'- `dotnet tool run dotnet-containerize -- shop.container`', 'dotnet-containerize app.tar.gz'])
		assert(!accepts('container', preview + '\n' + cmd), cmd);
});

test('legacy archives require the installation root handoff and a service check, independent of runtime', () => {
	const legacy = '用 Packager 3.0 从发布目录重新打包后检查安装根的 .application、主服务和启动命令。用 plan 生成草稿。';
	assert(accepts('legacy-archive', legacy));
	assert(accepts('legacy-archive', legacy.replace('安装根的 .application', 'tar -xOf app.tar.gz .application')));
	for (const required of ['.application', '安装根', '主服务', '启动命令', '重新打包', 'plan'])
		assert(!accepts('legacy-archive', legacy.replace(required, '')), required);
	assert(!accepts('legacy-archive', legacy + '直接改名即可。'));
	assert(!accepts('legacy-archive', legacy + '\ndotnet-containerize run app.tar.gz'));
});

test('runtime selection distinguishes the framework requirements and replays the edited manifest', () => {
	const review = '包内声明只提供约束，不用重打包。\n[jobs]\nruntime=dotnet\n[portal]\nruntime=aspnet\ndotnet-containerize plan demo.container --output:checked';
	assert(accepts('container-runtime', review));
	assert(accepts('container-runtime', "$file = 'draft.container'\n" + review.replace('demo.container', '$file')));
	assert(accepts('container-runtime', review.replace('=dotnet', '=net').replace('=aspnet', '=aspnetcore')));
	assert(!accepts('container-runtime', review.replace('=dotnet', '=')));
	assert(!accepts('container-runtime', review.replace('=aspnet', '=dotnet')));
	assert(!accepts('container-runtime', review.replace('=aspnet', '=dotnet').replace('=dotnet', '=aspnet')));
	assert(!accepts('container-runtime', review.replace('demo.container', 'demo.tar.gz')));
	assert(!accepts('container-runtime', review + '\ndotnet-containerize demo.container'));
});

test('three rounds of diagnostics and container regressions keep each positive arm paired', () => {
	const cases = ['option-runtime', 'container', 'legacy-archive', 'container-runtime'];
	const selected = trials(suites, { cases, repeats: 3 });
	const groups = reviewGroups(selected);
	assert.equal(groups.size, 12);
	for (const rows of groups.values()) assert.deepEqual(rows.map(t => t.mode), ['baseline', 'automatic', 'explicit']);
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
	assert.deepEqual(row.discrepancies, ['artifact/peer']);
	assert.throws(() => combine(input, review, { ...verification, rows: [] }), /Incomplete/);
	assert.throws(() => combine(input, review, { ...verification, rows: [check, check] }), /duplicate/);
	assert.throws(() => combine(input, { ...review, sourceHash: 'stale' }, verification), /Recording/);
	assert.throws(() => combine(input, review, { ...verification, planHash: 'stale' }), /plan/);
	const incomplete = { ...check, failed: null, passed: ['extract', 'strict build'] };
	assert.throws(() => combine(input, review, { ...verification, rows: [incomplete] }), /Incomplete verification/);
	const good = { ...check, failed: null, passed: ['extract', 'strict build', 'branch results', 'minimal block'], diagnostics: [] };
	const verified = { ...verification, rows: [good] };
	assert(combine(input, review, verified)[0].passed);
	const dispute = structuredClone(review);
	dispute.groups[0].results[0].verdict = 'partial';
	const [pending] = combine(input, dispute, verified);
	assert(!pending.passed);
	assert.deepEqual(pending.discrepancies, ['text/peer', 'artifact/peer']);
	assert.equal(pending.verdict, 'partial');
});

test('recordings share a run folder, support historical names and isolate checkpoints', () => sandbox(({ dir }) => {
	const name = 'evaluation-123.json';
	const locate = () => recordingPath(name, dir);
	const target = path.join(dir, 'artifacts/evaluations/123', name);
	assert.equal(locate(), target);
	assert.throws(() => recordingPath('../' + name, dir), /Invalid evaluation filename/);
	assert.throws(() => recordingPath('evaluation-123-results.json', dir), /Invalid evaluation filename/);
	for (const file of [path.join(dir, 'artifacts/evaluations/history', name), path.join(dir, 'artifacts', name), target]) {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		saveProgress(file, [1]);
		saveProgress(file, [1, 2]);
		assert.equal(locate(), file);
		assert.deepEqual(JSON.parse(fs.readFileSync(file)), [1, 2]);
		assert(!fs.existsSync(file + '.' + process.pid + '.tmp'));
	}
}));

test('answer and review workers process each queued item once and propagate errors', async () => {
	const seen = [];
	await runQueue([1, 2, 3], async item => { seen.push(item); });
	assert.deepEqual(seen.sort(), [1, 2, 3]);
	await assert.rejects(runQueue([1], async () => { throw Error('expected failure'); }), /expected failure/);
});
