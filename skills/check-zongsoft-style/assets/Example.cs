namespace Catalog;

internal static class Inventory
{
	internal static int Count(bool enabled, int quantity)
	{
		if(enabled)
		{
			if(quantity > 0)
				return quantity;
		}

		return 0;
	}
}
