import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import ts from "typescript";

import { ROOT } from "./pack";

export interface FieldReference {
	name: string;
	type: string;
	optional: boolean;
	doc: string;
	default: string | null;
}

export interface FunctionReference {
	name: string;
	signature: string;
	doc: string;
}

export interface ValueReference {
	name: string;
	value: string | number;
	doc: string;
}

export interface EnumReference {
	name: string;
	doc: string;
	values: ValueReference[];
}

export interface TypeReference {
	name: string;
	kind: "class" | "interface" | "type";
	doc: string;
	definition: string | null;
	fields: FieldReference[];
}

export interface EntryReference {
	path: string;
	functions: FunctionReference[];
	classes: TypeReference[];
	enums: EnumReference[];
	types: TypeReference[];
}

export interface Requirement {
	name: string;
	declared: string;
	optional: boolean;
}

export interface Reference {
	name: string;
	version: string;
	requirements: Requirement[];
	entries: EntryReference[];
}

interface PackageJson {
	name: string;
	version: string;
	exports: Record<string, string | { default: string }>;
	engines: Record<string, string>;
	peerDependencies: Record<string, string>;
}

const FULL_TEXT =
	ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

const printer = ts.createPrinter({ removeComments: true });

const textOf = (node: ts.TypeNode): string => {
	return printer
		.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile())
		.replace(/\s+/g, " ")
		.replace(/^\| /, "")
		.trim();
};

const docOf = (symbol: ts.Symbol, checker: ts.TypeChecker): string => {
	return ts
		.displayPartsToString(symbol.getDocumentationComment(checker))
		.replace(/\s+/g, " ")
		.trim();
};

const defaultOf = (symbol: ts.Symbol, checker: ts.TypeChecker): string | null => {
	const tag = symbol.getJsDocTags(checker).find((entry) => entry.name === "default");

	return tag === undefined ? null : ts.displayPartsToString(tag.text).trim();
};

const isOwn = (symbol: ts.Symbol): boolean => {
	return (symbol.declarations ?? []).some((declaration) =>
		declaration.getSourceFile().fileName.startsWith(join(ROOT, "src")),
	);
};

const fieldsOf = (type: ts.Type, checker: ts.TypeChecker): FieldReference[] => {
	return checker
		.getPropertiesOfType(type)
		.filter(isOwn)
		.map((property) => {
			const declaration = property.valueDeclaration;
			const written =
				declaration !== undefined &&
				(ts.isPropertySignature(declaration) || ts.isPropertyDeclaration(declaration))
					? declaration.type
					: undefined;

			return {
				name: property.name,
				type:
					written === undefined
						? checker.typeToString(checker.getTypeOfSymbol(property), undefined, FULL_TEXT)
						: textOf(written),
				optional: (property.flags & ts.SymbolFlags.Optional) !== 0,
				doc: docOf(property, checker),
				default: defaultOf(property, checker),
			};
		});
};

const enumOf = (name: string, symbol: ts.Symbol, checker: ts.TypeChecker): EnumReference => {
	const declaration = symbol.declarations?.find(ts.isEnumDeclaration);

	return {
		name,
		doc: docOf(symbol, checker),
		values: (declaration?.members ?? []).map((member) => {
			const symbolOfMember = checker.getSymbolAtLocation(member.name);
			const value = checker.getConstantValue(member);

			if (symbolOfMember === undefined || value === undefined) {
				throw new Error(`${name} has a member with no constant value`);
			}

			return { name: symbolOfMember.name, value, doc: docOf(symbolOfMember, checker) };
		}),
	};
};

const typeOf = (name: string, symbol: ts.Symbol, checker: ts.TypeChecker): TypeReference => {
	const doc = docOf(symbol, checker);
	const alias = symbol.declarations?.find(ts.isTypeAliasDeclaration);

	if (alias !== undefined) {
		return { name, kind: "type", doc, definition: textOf(alias.type), fields: [] };
	}

	return {
		name,
		kind: symbol.flags & ts.SymbolFlags.Class ? "class" : "interface",
		doc,
		definition: null,
		fields: fieldsOf(checker.getDeclaredTypeOfSymbol(symbol), checker),
	};
};

const entryOf = (path: string, file: string, program: ts.Program): EntryReference => {
	const checker = program.getTypeChecker();
	const source = program.getSourceFile(file);
	const module = source === undefined ? undefined : checker.getSymbolAtLocation(source);

	if (module === undefined) {
		throw new Error(`${file} is not a module`);
	}

	const entry: EntryReference = { path, functions: [], classes: [], enums: [], types: [] };

	for (const exported of checker.getExportsOfModule(module)) {
		const symbol =
			exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
		const { name } = exported;

		if (symbol.flags & ts.SymbolFlags.Enum) {
			entry.enums.push(enumOf(name, symbol, checker));
		} else if (symbol.flags & ts.SymbolFlags.Class) {
			entry.classes.push(typeOf(name, symbol, checker));
		} else if (symbol.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)) {
			entry.types.push(typeOf(name, symbol, checker));
		} else {
			const [signature] = checker.getTypeOfSymbol(symbol).getCallSignatures();

			if (signature === undefined) {
				throw new Error(`${name} is exported and is not a function, class, enum or type`);
			}

			entry.functions.push({
				name,
				signature: `${name}${checker.signatureToString(signature, undefined, FULL_TEXT)}`,
				doc: docOf(symbol, checker),
			});
		}
	}

	return entry;
};

export const referenceOf = (): Reference => {
	const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as PackageJson;
	const files = Object.entries(pkg.exports).flatMap(([path, target]) => {
		return typeof target === "string"
			? []
			: [{ path, file: join(ROOT, "src", target.default.replace(/^.*\/(.+)\.js$/, "$1.ts")) }];
	});
	const config = ts.readConfigFile(join(ROOT, "tsconfig.build.json"), (file) =>
		ts.sys.readFile(file),
	);
	const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, ROOT);
	const program = ts.createProgram(
		files.map(({ file }) => file),
		options,
	);

	return {
		name: pkg.name,
		version: pkg.version,
		requirements: [
			...Object.entries(pkg.engines).map(([name, declared]) => {
				return { name, declared, optional: false };
			}),
			...Object.entries(pkg.peerDependencies).map(([name, declared]) => {
				return { name, declared, optional: true };
			}),
		],
		entries: files.map(({ path, file }) =>
			entryOf(`${pkg.name}${path.replace(/^\./, "")}`, file, program),
		),
	};
};

/** Every exported name, field and enum value without a doc comment. */
export const undocumented = (reference: Reference): string[] => {
	return reference.entries.flatMap((entry) => {
		const owners = [
			...entry.functions.map((item) => ({ ...item, parts: [] })),
			...entry.enums.map((item) => ({ ...item, parts: item.values })),
			...[...entry.classes, ...entry.types].map((item) => ({ ...item, parts: item.fields })),
		];

		return owners.flatMap((owner) => [
			...(owner.doc === "" ? [owner.name] : []),
			...owner.parts.filter((part) => part.doc === "").map((part) => `${owner.name}.${part.name}`),
		]);
	});
};

if (import.meta.main) {
	const out =
		process.argv[2] === undefined ? join(ROOT, "dist", "reference.json") : resolve(process.argv[2]);
	const reference = referenceOf();
	const missing = undocumented(reference);

	if (missing.length > 0) {
		process.stderr.write(`reference: no doc comment on ${missing.join(", ")}\n`);
		process.exit(1);
	}

	mkdirSync(dirname(out), { recursive: true });
	await Bun.write(out, `${JSON.stringify(reference, null, "\t")}\n`);
	console.log(`wrote ${out}`);
}
