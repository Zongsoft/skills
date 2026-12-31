using System;
using System.Collections.Generic;

using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

using Zongsoft.Plugins;

using var host = await Zongsoft.Plugins.Hosting.Application.DaemonAsync("Shop", [$"--contentRoot={AppContext.BaseDirectory}"]);
await host.StartAsync();

try
{
	var context = host.Services.GetRequiredService<PluginApplicationContext>();
	var inventory = context.PluginTree.Find("/Shop/Inventory")?.UnwrapValue(ObtainMode.Auto) as IDictionary<string, int>;
	var site = host.Services.GetRequiredService<IConfiguration>()["Shop:general:site"];

	if(inventory == null || string.IsNullOrEmpty(site))
		return 1;

	inventory.Add("sample", 1);
	Console.WriteLine($"site={site} count={inventory.Count}");
	return inventory["SAMPLE"] == 1 ? 0 : 2;
}
finally
{
	await host.StopAsync();
}
