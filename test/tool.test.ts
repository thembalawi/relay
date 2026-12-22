import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { RelayManifestError } from "../src/errors";
import { tool } from "../src/tool";

const HINTS = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

const CALL = {
	id: "c1",
	tool: "count",
	deadline: "2026-12-10T12:01:50.000Z",
	host: null,
	signal: new AbortController().signal,
};

describe("tool", () => {
	test("turns a zod schema into a JSON Schema and types the handler's arguments", async () => {
		const count = tool({
			name: "count",
			title: "Count",
			description: "Count words.",
			input: z.object({ text: z.string(), limit: z.number().int().default(10) }),
			output: z.object({ words: z.number().int() }),
			annotations: HINTS,
			handler: (args) => {
				const words = Math.min(args.text.split(" ").length, args.limit);

				return { content: [{ type: "text", text: String(words) }], structuredContent: { words } };
			},
		});

		expect(Object.keys(count.definition)).toEqual([
			"name",
			"description",
			"inputSchema",
			"annotations",
			"title",
			"outputSchema",
		]);
		expect(count.definition.inputSchema).toMatchObject({
			type: "object",
			properties: { text: { type: "string" } },
		});
		expect(count.definition.outputSchema?.type).toBe("object");
		expect(await count.run({ text: "one two three" }, CALL)).toEqual({
			content: [{ type: "text", text: "3" }],
			structuredContent: { words: 3 },
		});
	});

	test("passes a raw JSON Schema through and hands the arguments over unchecked", async () => {
		const echo = tool({
			name: "echo",
			description: "Echo.",
			input: { type: "object", properties: { text: { type: "string" } } },
			annotations: HINTS,
			handler: (args) => String(args.text),
		});

		expect(echo.definition.inputSchema).toEqual({
			type: "object",
			properties: { text: { type: "string" } },
		});
		expect(await echo.run({ text: "hi" }, CALL)).toEqual({
			content: [{ type: "text", text: "hi" }],
		});
	});

	test("answers arguments that fail the zod schema with a tool error naming the field", async () => {
		const count = tool({
			name: "count",
			description: "Count words.",
			input: z.object({ text: z.string() }),
			annotations: HINTS,
			handler: () => "never",
		});

		const result = await count.run({ text: 5 }, CALL);

		expect(result.isError).toBe(true);
		expect(JSON.stringify(result.content)).toContain("text:");
	});

	test("refuses a result without structuredContent when the tool declares an output schema", async () => {
		const count = tool({
			name: "count",
			description: "Count words.",
			input: { type: "object" },
			output: { type: "object" },
			annotations: HINTS,
			handler: () => "3",
		});

		await expect(count.run({}, CALL)).rejects.toThrow("must return structuredContent");
	});

	test("refuses an input schema that is not an object schema", () => {
		expect(() =>
			tool({
				name: "count",
				description: "Count words.",
				input: z.string() as never,
				annotations: HINTS,
				handler: () => "3",
			}),
		).toThrow(RelayManifestError);
	});
});
