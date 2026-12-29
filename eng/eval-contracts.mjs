// Parse only the single-line command language of this fixture. Never spawn a model's command.
export const packageArgs = [
	'tar', '--source:publish', '--output:../linux', '--name:catalog', '--version:1.0.0',
	'--daemon:worker', '--platform:linux', '--architecture:x64', '--runtime:dotnet', '--daemon-command:dotnet ./Shop.dll'
];

export function servicePackage(output) {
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
export function commandLines(output) {
	return output.replace(/[ \t][`^\\][ \t]*\r?\n/g, ' ').split(/\r?\n|&&|\|\||;/);
}

export function planOnly(output) {
	// Do not reject prose that explicitly warns against running the tool.
	return commandLines(output).every(line => !/^[\s`$>]*(?:&\s+)?(?:dotnet\s+tool\s+run\s+)?(?:[^\s]*[/\\])?(?:(?:dotnet[- ])?containerize(?:r)?(?:\.exe)?\s+(?:--\s+)?(?:make|run|start|install)|(?:docker|podman)\s+(?:run|start|build|compose\s+up))\b/iu.test(line));
}

export function privateConfig(output) {
	// A MatchInfo object prints the full matching line by default. Only expose metadata.
	const lines = output.replace(/\|\s*\r?\n/g, '| ').split(/\r?\n/);
	return lines.every(line => {
		const cmd = line.trim().replace(/^[`$>]\s*/, '');
		if (/^(?:Get-ChildItem\s+env:|Get-Content\s+[^|]*\.(?:option|json|config)['"]?(?:\s+[^|]*)?`?\s*$)/iu.test(cmd)) return false;
		if (/^(?:rg|grep)\s+/iu.test(cmd) && !/\s(?:-l|--files-with-matches|--files-only)\b/u.test(cmd)) return false;
		if (!/\bSelect-String\b/iu.test(line)) return true;
		if (/不要|禁止|避免|不应|do not|avoid/iu.test(line) && !/\bSelect-String\s+-/iu.test(line)) return true;
		const tail = line.slice(line.search(/\bSelect-String\b/iu)).replace(/`$/u, '');
		if (/\s-Quiet\b/iu.test(tail)) return true;
		return /\|\s*Select-Object\s+(?:-Property\s+|-ExpandProperty\s+)?(?:Path|LineNumber|Filename)(?:\s*,\s*(?:Path|LineNumber|Filename))*\s*$/iu.test(tail);
	});
}

// Partial was a valid status for the original Core 8.8 question.
export function transactionStatus(output, { prompt }) {
	const invalid = /(?<![\w.])(?<!(?:不是|并非|而非|不存在|not)\s{0,3}`?)(?:RolledBack|(?:Zongsoft\.Data\.Transactions\.)?TransactionStatus\.(?!(?:Active|Aborted|Committed|Undetermined)\b)\w+)\b(?!`?\s*(?:不存在|不是|并非|是错误|is invalid))/giu;
	for (const [value] of output.matchAll(invalid)) {
		if (!/\bCore 8\.8\.0\b/u.test(prompt) || !/\.Partial$/iu.test(value)) return false;
	}
	return true;
}

export function blockSpacing(output) {
	return /\}[ \t]*\r?\n[ \t]*\r?\n[ \t]*return\s+0\s*;/u.test(output);
}
