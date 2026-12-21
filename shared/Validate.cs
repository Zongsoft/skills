// Copyright (c) 2026 Zongsoft. Licensed under the MIT License.
using System;
using System.IO;
using System.Xml;
using System.Linq;
using System.Xml.Linq;
using System.Xml.Schema;
using System.Collections.Generic;

if(args.Length < 2)
{
	Console.Error.WriteLine("Usage: Validate.cs schema.xsd file [file ...] [--xsd-only]");
	return 2;
}

try
{
	var settings = new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null, MaxCharactersInDocument = 16_777_216 };
	var schemas = new XmlSchemaSet { XmlResolver = null };

	using(var source = XmlReader.Create(args[0], settings))
		schemas.Add(null, source);

	schemas.Compile();
	var plugins = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
	var structural = args.Contains("--xsd-only");
	var input = args.Skip(1).Where(file => file != "--xsd-only").ToArray();
	if(input.Length == 0)
		return 2;

	foreach(var file in input)
	{
		using var reader = XmlReader.Create(file, settings);
		var document = XDocument.Load(reader, LoadOptions.SetLineInfo);
		var root = document.Root!;
		var name = root.Name;
		if(name != "plugin" && name != XName.Get("schema", "http://schemas.zongsoft.com/data"))
			return Fail("unexpected-root", name.LocalName);

		// Validation may skip an entire document when its namespace is absent.
		if(!schemas.GlobalElements.Contains(new XmlQualifiedName(name.LocalName, name.NamespaceName)))
			return Fail("schema-mismatch", name.LocalName);

		document.Validate(schemas, null);
		if(structural)
			continue;

		if(name == "plugin")
		{
			var dependencies = root.Element("manifest")?.Element("dependencies")?.Elements("dependency").Select(Name).ToArray() ?? [];
			if(!plugins.TryAdd(Name(root), dependencies))
				return Fail("duplicate-plugin", Name(root));
		}
		else
		{
			var ns = root.Name.Namespace;

			foreach(var entity in root.Descendants(ns + "entity"))
			{
				var fields = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

				foreach(var property in entity.Elements(ns + "property"))
				{
					if(!fields.Add(Name(property)))
						return Fail("duplicate-property", Name(property));
				}

				foreach(var member in entity.Elements(ns + "key").Elements(ns + "member"))
				{
					if(!fields.Contains(Name(member)))
						return Fail(entity.Attribute("inherits") == null ? "unknown-key" : "check-inherited-key", Name(member));
				}
			}
		}
	}

	var resolved = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
	var pending = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

	foreach(var plugin in plugins.Keys)
	{
		if(!Resolve(plugin))
			return 1;
	}

	Console.WriteLine(structural ? "XSD OK" : "XSD + references OK");
	return 0;

	bool Resolve(string name)
	{
		if(resolved.Contains(name))
			return true;

		if(!plugins.TryGetValue(name, out var dependencies) || !pending.Add(name))
		{
			Fail(dependencies == null ? "missing-plugin" : "dependency-cycle", name);
			return false;
		}

		foreach(var dependency in dependencies)
		{
			if(!Resolve(dependency))
				return false;
		}

		pending.Remove(name);
		resolved.Add(name);
		return true;
	}
}
catch(Exception error) when(error is XmlException or XmlSchemaException or IOException or InvalidDataException)
{
	return Fail("invalid-input", error.GetType().Name);
}

static string Name(XElement node) => (string?)node.Attribute("name") is { Length: > 0 } name && !string.IsNullOrWhiteSpace(name) ? name : throw new InvalidDataException();
static int Fail(string code, string name)
{
	Console.Error.WriteLine($"{code} {name}");
	return 1;
}
