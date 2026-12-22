import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import pkg from "../package.json";
import { referenceOf, undocumented } from "../scripts/reference";
import { API_PATH, apiMarkdownOf } from "../scripts/skill";
import * as main from "../src/index";
import * as mcp from "../src/mcp";

const ROOT = join(import.meta.dir, "..");

const textOf = (path: string): string => {
	return readFileSync(join(ROOT, path), "utf8");
};

const reference = referenceOf();

describe("the reference", () => {
	test("lists every name each entry exports at run time", () => {
		const named = reference.entries.map((entry) => {
			return [...entry.functions, ...entry.classes, ...entry.enums].map((item) => item.name).sort();
		});

		expect(reference.entries.map((entry) => entry.path)).toEqual([
			"@mbalawi/relay",
			"@mbalawi/relay/mcp",
		]);
		expect(named).toEqual([Object.keys(main).sort(), Object.keys(mcp).sort()]);
	});

	test("has a doc comment on every name, field and value", () => {
		expect(undocumented(reference)).toEqual([]);
	});

	test("exports no frame, parser, runtime or limit", () => {
		const names = reference.entries.flatMap((entry) =>
			[...entry.functions, ...entry.classes, ...entry.enums, ...entry.types].map(
				(item) => item.name,
			),
		);

		expect(
			names.filter((name) => /Frame(?!ErrorCode)|Runtime|Manifest(?!Error)|^RELAY_/.test(name)),
		).toEqual([]);
	});
});

describe("the skill", () => {
	const skill = textOf("skills/relay/SKILL.md");

	test("has the frontmatter agents read", () => {
		const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? "";
		const description = /^description: (.+)$/m.exec(front)?.[1] ?? "";

		expect(front).toMatch(/^name: relay$/m);
		expect(description.length).toBeGreaterThan(50);
		expect(description.length).toBeLessThan(1024);
	});

	test("links only files that exist", () => {
		for (const [, path = ""] of skill.matchAll(/\]\((references\/[^)]+)\)/g)) {
			expect({ path, exists: existsSync(join(ROOT, "skills/relay", path)) }).toEqual({
				path,
				exists: true,
			});
		}
	});

	test("has the API the source has; `bun run skill` writes it", () => {
		expect(textOf(API_PATH)).toBe(apiMarkdownOf(reference));
	});
});

describe("the docs", () => {
	test("README.md and the skill show the type-checked samples word for word", () => {
		for (const file of readdirSync(join(ROOT, "examples/docs"))) {
			const language = file === "quickstart.ts" ? "js" : "ts";
			const block = `\`\`\`${language}\n${textOf(`examples/docs/${file}`)}\`\`\``;

			for (const page of ["README.md", "skills/relay/SKILL.md"]) {
				expect({ file, page, shown: textOf(page).includes(block) }).toEqual({
					file,
					page,
					shown: true,
				});
			}
		}
	});

	test("the first sample runs as a .mjs file", () => {
		const { imports } = new Bun.Transpiler({ loader: "js" }).scan(
			textOf("examples/docs/quickstart.ts"),
		);

		expect(imports.map((entry) => entry.path)).toEqual(["node:fs", "@mbalawi/relay", "zod"]);
	});

	test("the package description is the README's first line", () => {
		expect(textOf("README.md")).toContain(`# @mbalawi/relay\n\n${pkg.description}\n`);
	});
});
