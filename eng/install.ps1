[CmdletBinding()]
param(
	[string]$Source = 'Zongsoft/skills',
	[string]$Ref = 'stable',
	[ValidateNotNullOrEmpty()]
	[string[]]$Plugin
)
$ErrorActionPreference = 'Stop'
$local = Test-Path -LiteralPath $Source -PathType Container
if($local) {
	$directory = (Resolve-Path -LiteralPath $Source).Path
	if(Test-Path -LiteralPath (Join-Path $directory 'sources.json') -PathType Leaf) {
		$directory = Join-Path $directory 'artifacts/build'
	}
} else {
	# Read the index Codex actually checked out for this ref.
	$result = codex plugin marketplace add $Source --ref $Ref --json
	if($LASTEXITCODE) { throw 'Marketplace registration failed.' }
	$registration = $result | ConvertFrom-Json
	$directory = $registration.installedRoot
	if(!$directory) { throw 'Codex did not return the registered marketplace directory.' }
}

$index = Join-Path $directory '.agents/plugins/marketplace.json'
if(!(Test-Path -LiteralPath $index -PathType Leaf)) {
	throw 'Missing built marketplace. Run npm run build in the source checkout or select a built marketplace directory.'
}
$market = Get-Content -LiteralPath $index -Raw | ConvertFrom-Json
$identifier = '^[a-z0-9]+(-[a-z0-9]+)*$'
if($market.name -isnot [string] -or $market.name -cnotmatch $identifier -or $market.plugins -isnot [array] -or !$market.plugins.Count) {
	throw 'Invalid or empty marketplace index.'
}
if(!$local -and $registration.marketplaceName -cne $market.name) { throw 'Registered marketplace name mismatch.' }

$available = foreach($entry in $market.plugins) {
	if($entry.name -isnot [string] -or $entry.name -cnotmatch $identifier) { throw 'Invalid plugin name in marketplace index.' }
	$entry.name
}
if(@($available | Sort-Object -Unique).Count -ne $market.plugins.Count) { throw 'Duplicate plugin name in marketplace index.' }
if(!$PSBoundParameters.ContainsKey('Plugin')) { $Plugin = @($available) }
foreach($name in $Plugin) {
	if($available -cnotcontains $name) { throw "Unknown plugin '$name'. Available plugins are $($available -join ', ')." }
}

if($local) {
	codex plugin marketplace add $directory
	if($LASTEXITCODE) { throw 'Marketplace registration failed.' }
}
foreach($name in $Plugin) {
	codex plugin add "$name@$($market.name)"
	if($LASTEXITCODE) { throw "Installation failed for $name" }
}
codex plugin list --marketplace $market.name
if($LASTEXITCODE) { throw 'Cannot list plugins.' }
