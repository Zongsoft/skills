using System;
using System.Threading;
using System.Collections.Generic;

using Zongsoft.Data;
using Zongsoft.Services;

namespace Catalog;

public class Product
{
	public uint ProductId { get; set; }
	public uint SiteId { get; set; }
	public string Name { get; set; }
}

[Service(nameof(ProductService))]
public class ProductService(IServiceProvider services) : DataServiceBase<Product>("Catalog.Product", services)
{
	/// <summary>列出当前站点的商品摘要。</summary>
	/// <param name="siteId">由调用方从已验证身份取得的站点编号。</param>
	/// <param name="cancellation">取消查询的令牌。</param>
	/// <returns>按站点筛选的商品异步序列。</returns>
	public IAsyncEnumerable<Product> ListAsync(uint siteId, CancellationToken cancellation = default) =>
		this.SelectAsync(Condition.Equal(nameof(Product.SiteId), siteId), "ProductId,Name", cancellation);
}
