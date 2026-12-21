// Appended to the existing projection example in a temporary project.
var xml = System.Xml.Linq.XDocument.Load("Catalog.mapping");
System.Xml.Linq.XNamespace ns = "http://schemas.zongsoft.com/data";
var container = xml.Root.Elements(ns + "container").Single();
var product = container.Elements(ns + "entity").Single();

if((string)container.Attribute("name") != "Catalog" ||
	(string)product.Attribute("name") != "Product" ||
	(string)product.Attribute("table") != "Catalog_Product")
	throw new InvalidOperationException("Unexpected entity.");

var key = product.Element(ns + "key").Elements(ns + "member").Select(member => (string)member.Attribute("name"));
if(!key.SequenceEqual(new[] { "SiteId", "ProductId" }))
	throw new InvalidOperationException("Unexpected key order.");

var fields = product.Elements(ns + "property").ToDictionary(field => (string)field.Attribute("name"));
foreach(var name in key)
{
	if((string)fields[name].Attribute("type") != "uint" || (bool)fields[name].Attribute("nullable"))
		throw new InvalidOperationException("Expected a non-null uint.");
}

if((string)fields["Name"].Attribute("type") != "nvarchar" || (int)fields["Name"].Attribute("length") != 80)
	throw new InvalidOperationException("Expected nvarchar(80).");
