using System;
using System.Linq;

using Zongsoft.Data;
using Zongsoft.Data.Metadata.Profiles;

using Catalog;

var file = MetadataFile.Load("Catalog.mapping");
foreach(var entity in file.Entities)
	Mapping.Entities.Add(entity);

var schema = SchemaParser.Instance.Parse("Catalog.Product", "ProductId,Name", typeof(Product));
Console.WriteLine(string.Join(",", schema.Members.Select(member => member.Name)));
