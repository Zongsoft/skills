using System;
using System.Collections.Generic;

namespace Inventory;

/// <summary>按商品代码记录库存，忽略代码大小写。</summary>
public sealed class Stock() : Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
