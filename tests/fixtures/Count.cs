using Catalog;

foreach(var enabled in new[] { true, false })
{
	foreach(var quantity in new[] { -1, 0, 7 })
	{
		if(Inventory.Count(enabled, quantity) != (enabled && quantity > 0 ? quantity : 0))
			return 1;
	}
}

return 0;
