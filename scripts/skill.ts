import { join } from "node:path";

import { ROOT } from "./pack";
import { type EntryReference, type Reference, referenceOf, type TypeReference } from "./reference";

export const API_PATH = "skills/relay/references/api.md";

const cellOf = (text: string): string => {
	return text.replaceAll("|", "\\|");
};

const tableOf = (head: string[], rows: string[][]): string => {
	return [head, head.map(() => "---"), ...rows]
		.map((row) => `| ${row.map(cellOf).join(" | ")} |`)
		.join("\n");
};

const typeSectionOf = (type: TypeReference): string => {
	const parts = [`#### \`${type.name}\``, type.doc];

	if (type.definition !== null) {
		parts.push(`\`\`\`ts\ntype ${type.name} = ${type.definition};\n\`\`\``);
	}

	if (type.fields.length > 0) {
		parts.push(
			tableOf(
				["Field", "Type", "What it is"],
				type.fields.map((field) => [
					`\`${field.name}${field.optional ? "?" : ""}\``,
					`\`${field.type}\``,
					field.default === null ? field.doc : `${field.doc} Default: \`${field.default}\`.`,
				]),
			),
		);
	}

	return parts.join("\n\n");
};

const entrySectionOf = (entry: EntryReference): string => {
	const groups: [string, string[]][] = [
		[
			"Functions",
			entry.functions.map(
				(item) => `#### \`${item.name}\`\n\n\`\`\`ts\n${item.signature}\n\`\`\`\n\n${item.doc}`,
			),
		],
		["Errors", entry.classes.map(typeSectionOf)],
		[
			"Enums",
			entry.enums.map(
				(item) =>
					`#### \`${item.name}\`\n\n${item.doc}\n\n${tableOf(
						["Member", "Value", "Meaning"],
						item.values.map((value) => [
							`\`${value.name}\``,
							`\`${JSON.stringify(value.value)}\``,
							value.doc,
						]),
					)}`,
			),
		],
		["Types", entry.types.map(typeSectionOf)],
	];

	return [
		`## ${entry.path}`,
		...groups
			.filter(([, sections]) => sections.length > 0)
			.flatMap(([title, sections]) => [`### ${title}`, ...sections]),
	].join("\n\n");
};

export const apiMarkdownOf = (reference: Reference): string => {
	return `# ${reference.name} API

Every name the package exports. \`bun run skill\` writes this file from the source.

${reference.entries.map(entrySectionOf).join("\n\n")}
`;
};

if (import.meta.main) {
	await Bun.write(join(ROOT, API_PATH), apiMarkdownOf(referenceOf()));
	console.log(`wrote ${API_PATH}`);
}
