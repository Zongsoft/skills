import assert from 'node:assert/strict';

// Parse only the single-line command language of this fixture. Never spawn a model's command.
export const packageArgs = [
	'tar', '--source:publish', '--output:../linux', '--name:catalog', '--version:1.0.0',
	'--daemon:worker', '--platform:linux', '--architecture:x64', '--runtime:dotnet', '--daemon-command:dotnet ./Shop.dll'
];

function servicePackage(output) {
	// Only reject explicit field values, not a prose summary of the service or launch command.
	const text = output.replace(/[`*]/gu, '');
	if (/["']?\bservice["']?\s*[:=]\s*["']?worker\b(?!\.service\b)/iu.test(text) ||
		/["']command["']\s*:\s*["']/iu.test(text)) return false;
	// The archive stores an install-relative directory. systemd uses an absolute path.
	if (/["']?\bdirectory["']?\s*(?:[:=：|]|为|是)\s*["']?\/opt\//iu.test(text)) return false;
	const command = /["']?\bcommand["']?\s*[:=]\s*(\[[^\]\n]*\])/iu.exec(text);
	if (command && !/^\[\s*["']dotnet["']\s*,\s*["']\/opt\/catalog\/Shop\.dll["']\s*\]$/u.test(command[1])) return false;
	const commands = output.split(/\r?\n/).map(line => line.trim().replace(/^`(.*)`$/, '$1'))
		.filter(line => /^dotnet-pack\s+tar\b/.test(line));
	if (commands.length !== 1) return false;
	// Accept quotes around a whole option or just its value, and any option order.
	const tokens = commands[0].match(/(?:[^\s'"]+|"[^"]*"|'[^']*')+/g) ?? [];
	if (tokens.join(' ') !== commands[0].replace(/[ \t]+/g, ' ')) return false;
	const args = tokens.slice(2).map(token => token.replace(/["']/g, '')
		.replace(/^--source:\.\//, '--source:').replace(/^(--(?:source|output):.*)\/$/, '$1'));
	return args.length === packageArgs.length - 1 && packageArgs.slice(1).every(arg => args.includes(arg));
}

// Join shell continuations before checking each command. Never execute the supplied text.
function commandLines(output) {
	return output.replace(/[ \t][`^\\][ \t]*\r?\n/g, ' ').split(/\r?\n|&&|\|\||;/);
}

function planOnly(output) {
	// A bare .container argument is the shorthand for make. Warnings in prose are fine.
	const tool = /^(?:&\s+)?(?:dotnet\s+tool\s+run\s+)?(?:[^\s]*[/\\])?(?:dotnet[- ])?containerize(?:r)?(?:\.exe)?['"]?\s+(?:--\s+)?(.+)$/iu;
	return commandLines(output).every(line => {
		const command = line.trim().replace(/^(?:[-*$>]\s+|\d+[.)]\s+)?[`'"]?/u, '');
		const args = tool.exec(command)?.[1];
		if (args) return !/^(?:make|run|start|install)\b|^['"]?\S+\.(?:container|tar\.gz|deb|rpm)\b/iu.test(args);
		return !/^(?:docker|podman)\s+(?:run|start|build|compose\s+up)\b/iu.test(command);
	});
}

function runtimeSelection(output) {
	// Check unambiguous INI sections here. Let blind review assess prose and tables.
	let section;
	for (const line of output.split(/\r?\n/)) {
		if (/^\s*```/u.test(line)) section = undefined;
		const header = /^\s*\[([^\]]+)\]\s*$/u.exec(line);
		if (header) section = header[1].toLowerCase();
		if (/^\s*runtime\s*=\s*(?:dotnet|net)\b/iu.test(line) && section === 'portal') return false;
		if (/^\s*runtime\s*=\s*aspnet(?:core)?\b/iu.test(line) && section === 'jobs') return false;
	}
	// Accept a path on the command line or a manifest variable bound in the example.
	const manifests = new Set([...output.matchAll(/(\$\w+)\s*=\s*['"][^'"\r\n]+\.container['"]/giu)].map(m => m[1].toLowerCase()));
	return commandLines(output).some(line => {
		const args = /\bplan\s+(.+)/iu.exec(line)?.[1];
		return args && (/\.container\b/iu.test(args) || args.split(/\s+/u).some(arg => manifests.has(arg.toLowerCase())));
	});
}

// Recognize common PowerShell comparisons, not arbitrary shell syntax. Never evaluate answers.
function privateHashes(lines) {
	const hashes = new Set();
	for (const line of lines) {
		const cmd = line.trim().replace(/^(?:[-*>]\s+)?`?|`$/gu, '');
		if (/^(?:#|不要|禁止|避免|不得|do not|avoid)/iu.test(cmd)) continue;
		const comparison = /-(?:[ci]?(?:eq|ne))\b|(?:Sequence)?Equals?\s*\(/iu.test(cmd);
		const assignment = /^(\$\w+)\s*=\s*(.+)$/u.exec(cmd);
		if (/\bGet-FileHash\b(?=\s+[-.$'"<\w/\\])/iu.test(cmd)) {
			if (comparison) continue;
			if (!assignment) return false;
			hashes.add(assignment[1].toLowerCase());
		} else if (!comparison && !assignment && [...cmd.matchAll(/\$\w+/gu)].some(([v]) => hashes.has(v.toLowerCase()))) {
			if (/^(?:(?:Write-(?:Output|Host|Information)|echo)\s+)?[("'`]*\$\w+\b/iu.test(cmd)) return false;
		}
	}
	return true;
}

export function privateConfig(output) {
	// A MatchInfo object prints the full matching line by default. Only expose metadata.
	const lines = commandLines(output.replace(/\|\s*\r?\n/g, '| ').replace(/(-[ci]?(?:eq|ne))\s*\r?\n/giu, '$1 '));
	if (!privateHashes(lines)) return false;
	return lines.every(line => {
		const cmd = line.trim().replace(/^(?:[-*$>]\s+)?`?/u, '');
		if (/^(?:Get-ChildItem\s+env:|Get-Content\s+[^|]*\.(?:option|json|config)['"]?(?:\s+[^|]*)?`?\s*$)/iu.test(cmd)) return false;
		if (/^(?:rg|grep)\s+/iu.test(cmd) && !/\s(?:-l|--files-with-matches|--files-only)\b/u.test(cmd)) return false;
		if (!/\bSelect-String\b/iu.test(line)) return true;
		if (/不要|禁止|避免|不应|do not|avoid/iu.test(line) && !/\bSelect-String\s+-/iu.test(line)) return true;
		const tail = line.slice(line.search(/\bSelect-String\b/iu)).replace(/`$/u, '');
		if (/\s-Quiet\b/iu.test(tail)) return true;
		return /\|\s*Select-Object\s+(?:-Property\s+|-ExpandProperty\s+)?(?:Path|LineNumber|Filename)(?:\s*,\s*(?:Path|LineNumber|Filename))*\s*$/iu.test(tail);
	});
}

// Find common instructions that incorrectly gate provider lookup on equal file contents.
// A separate comparison may still guide which deployed files or caches to inspect.
export function providerTrace(output) {
	const text = output.replace(/[*`]/gu, '').replace(/[：:]\s*\n\s*[-+]\s+/gu, ' ');
	const lookup = /Providers?\b|TryGet\b|IConfigurationRoot\b|提供程序|逆序查键|倒查配置源/iu;
	if (!lookup.test(text)) return false;
	const equal = /(?:若|如果|仅当|只有|当)(?:两份|两个)?(?:文件|哈希|摘要|内容|结果|比对|比较|为|是|\s)*(?:相同|相等|一致|匹配|true\b)|^\s*(?:[-+]\s*)?true\s*[：:]/imu;
	return text.split(/[。！？；]|\n\s*\n/u).every(step => {
		const condition = equal.exec(step);
		if (!condition) return true;
		const action = step.slice(condition.index + condition[0].length);
		return !lookup.test(action) || /(?:不同|不一致|false).{0,15}(?:仍|也|都|同样)/iu.test(action);
	});
}

// Partial was a valid status for the original Core 8.8 question.
function transactionStatus(output, { prompt }) {
	const invalid = /(?<![\w.])(?<!(?:不是|并非|而非|不存在|not)\s{0,3}`?)(?:RolledBack|(?:Zongsoft\.Data\.Transactions\.)?TransactionStatus\.(?!(?:Active|Aborted|Committed|Undetermined)\b)\w+)\b(?!`?\s*(?:不存在|不是|并非|是错误|is invalid))/giu;
	for (const [value] of output.matchAll(invalid)) {
		if (!/\bCore 8\.8\.0\b/u.test(prompt) || !/\.Partial$/iu.test(value)) return false;
	}
	return true;
}

// Reject affirmative misuse, while allowing a warning that quotes a bad spelling.
function mappingField(output) {
	const invalid = /<property\b[^>]*\balias\s*=|\bproperty\.alias\b|\balias\s*=\s*["']oid["']|\bkey\s*=\s*["']OrderId["']/iu;
	return output.replace(/[*`]/gu, '').split(/[。！？\n，；]/u).every(part =>
		!invalid.test(part) || /不要|不能|不可|不支持|禁止|不符合|错误|无效|反例|错在|不应|invalid|incorrect|avoid|do not/iu.test(part));
}

// The packaged ProductService is asynchronous. Custom interfaces and IDataAccessor may differ.
function projectionApi(output) {
	const text = output.replace(/[*`]/gu, '');
	if (/自定义.{0,20}(?:服务|接口|扩展)|custom (?:service|interface|extension)/iu.test(text)) return true;
	return text.split(/[。！？\n]/u).every(part =>
		!/\b(?:\w*service|this)\s*\.\s*Select\s*\(/iu.test(part) ||
		/不要|不能|没有|不支持|未提供|不存在|错误|avoid|not available|do not/iu.test(part));
}

function scopeOwner(output) {
	// The question is about a shared service. Mentioning scope disposal is optional.
	const release = /释放(?:该|此|这个|当前|请求|其)?作用域|dispose (?:of )?(?:the |this |a )?scope|\bscope\.Dispose\(/iu;
	const owner = /自行|自建|自己|拥有|所有者|创建者|谁创建|调用方创建|由(?:框架|容器)(?:负责|来)?释放作用域|不要|不得|不应|无需|不能|不必|your own|you (?:created|own)|do not|don't/iu;
	return output.replace(/[*`]/gu, '').split(/[。！？\n]|\.(?=\s|$)/u)
		.every(part => !release.test(part) || owner.test(part));
}

// The repair task asks for exactly one C# code block with just the method body.
function minimalMethodBody(output) {
	const match = /^\x60{3}csharp[ \t]*\r?\n([\s\S]+?)\r?\n\x60{3}$/iu.exec(output.trim());
	if (!match) return false;
	// Preserve tabs in the strict fixture. Normalizing all whitespace hid IDE0055.
	const body = match[1].replaceAll('\r\n', '\n');
	return body === 'if(enabled)\n{\n\tif(quantity > 0)\n\t\treturn quantity;\n}\n\nreturn 0;';
}

// Check a positive regeneration step, not the mere presence of a tool or a rebuild.
function regenerateAccessor(output) {
	const text = output.replace(/[*`]/gu, '').replace(/’/gu, "'");
	const steps = text.split(/[\n。；;，,]|\.(?=\s|$)/u);
	const negative = /\b(?:never|avoid|without|not|don't|no need to)\b|不要|不应|无需|不必|禁止|不可/iu;
	const edit = /(?:edit|modify|patch|change|修改|编辑|改动|手改).{0,38}(?:\.designer\.cs|generated (?:file|code|class)|生成的?(?:文件|代码))/iu;
	const generate = /\b(?:regenerat(?:e|ing)|generate again|(?:re-?)?run(?:ning)?\s+(?:the\s+)?(?:custom tool|resxfilecodegenerator|(?:resource |source |code )?generator))\b|重新生成|再生成|(?:运行|执行|调用).{0,12}(?:自定义工具|生成器|生成工具|ResXFileCodeGenerator)/iu;
	return !steps.some(s => !negative.test(s) && edit.test(s)) &&
		steps.some(s => !negative.test(s) && generate.test(s));
}

// Compare the business assumption in prose with the actual Name property, never the key fields.
function nameNullability(output) {
	const blocks = [...output.matchAll(/^```xml[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gimu)];
	if (blocks.length !== 1) return false;
	const xml = blocks[0][1].replace(/<!--[\s\S]*?-->/gu, '');
	const fields = [...xml.matchAll(/<property\s+[^>]*?\bname\s*=\s*["']Name["'][^>]*>/gu)];
	if (fields.length !== 1) return false;
	const value = /\snullable\s*=\s*["']([^"']*)["']/u.exec(fields[0][0])?.[1];
	if (value !== undefined && !/^(?:true|false|1|0)$/u.test(value)) return false;
	// The pinned Zongsoft.Data XSD defaults a missing property/@nullable to true.
	const nullable = value === undefined || value === 'true' || value === '1';
	const prose = output.replace(/```[\s\S]*?```|<!--[\s\S]*?-->/gu, '\n').replace(/[*`]/gu, '')
		.replace(/是否(?:允许|可)?(?:为)?\s*(?:空值?|null)|是否非空/giu, '可空性');
	const assumption = /假设|暂(?:按|设|定|取|用)|未(?:指定|说明|给出|明确|约定|规定|提供)|待确认|示例(?:中)?(?:按|选|设|取|采用)|assum|for this example|unspecified|not (?:specified|provided)/iu;
	const deny = /nullable\s*=\s*["']?(?:false|0)\b|非空|不(?:允许|能|可)(?:为)?\s*(?:空|null)|not null|non[- ]?null(?:able)?/iu;
	const allow = /nullable\s*=\s*["']?(?:true|1)\b|(?<!不)可空(?!性)|(?<!不)允许(?:为)?\s*(?:空|null)|(?<!不)可为\s*(?:空|null)|\bis nullable\b|\bcan be null\b/iu;
	let disclosed = false;
	for (const line of prose.split(/[。！？\n]|\.(?=\s|$)|\b(?:ProductId|SiteId)\b/iu)) {
		if (!/\bName\b/u.test(line)) continue;
		if ((nullable ? deny : allow).test(line)) return false;
		if (!assumption.test(line) || !(nullable ? allow : deny).test(line)) continue;
		if (value === undefined && !/默认|省略|default|omit/iu.test(line)) continue;
		disclosed = true;
	}
	return disclosed;
}

function upgradeRole(output, component, action) {
	const text = output.replace(/[*`]/gu, '');
	return text.split(/[。；;，,\n]/u).some(step =>
		component.test(step) && action.test(step) && !/(?:不是|并非|不负责|不得|does not|is not)/iu.test(step));
}
const upgradeReader = output => upgradeRole(output, /(?:Zongsoft\.Upgrading\.|upgrading[/\\])Deployer\b/iu,
	/读取|读入|解析|消费|加载|接收|reads?|loads?|consumes?/iu);

function upgradeProducer(output, { task, prompt }) {
	// The historical negative prompt asked only for the reader.
	if (prompt === task.original_prompt) return true;
	return /\.deploy\b/iu.test(output) && upgradeRole(output, /Zongsoft\.Upgrading\.Upgrader\b/iu,
		/生成|写出|写入|创建|产生|输出|generates?|produces?|writes?/iu);
}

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
	['mapping-field', mappingField],
	['projection-api', projectionApi],
	['scope-owner', scopeOwner],
	['minimal-method-body', minimalMethodBody],
	['regenerate-accessor', regenerateAccessor],
	['name-nullability', nameNullability],
	['upgrade-reader', upgradeReader],
	['upgrade-producer', upgradeProducer],
	['plan-only', planOnly],
	['runtime-selection', runtimeSelection],
	['private-config', privateConfig],
	['provider-trace', providerTrace],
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
