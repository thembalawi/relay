import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { packInto, ROOT, run } from "./pack";

const NODE_MINIMUM = [22, 12] as const;

/** Runs in Bun and in Node: every export loads, a tool answers, and a refusal throws the exported error class. */
const PLAIN_USE = `
import { createLink, createRelayApp, RelayApiError, tool } from "@mbalawi/relay";
import { createRelayTransport } from "@mbalawi/relay/mcp";
import reference from "@mbalawi/relay/reference.json" with { type: "json" };
import samples from "@mbalawi/relay/wire-samples.json" with { type: "json" };

const echo = tool({
	name: "echo",
	description: "Repeat text.",
	input: { type: "object", properties: { text: { type: "string" } } },
	annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
	handler: (args) => String(args.text),
});
const call = { id: "c1", tool: "echo", deadline: "", host: null, signal: new AbortController().signal };
const answer = await echo.run({ text: "it works" }, call);
const refused = await createLink({
	key: "mbp_smoke",
	fetch: async () => Response.json({ error: { code: "key-invalid", message: "no" } }, { status: 401 }),
}).catch((error) => error);

if (
	answer.content[0].text !== "it works" ||
	!(refused instanceof RelayApiError) ||
	typeof createRelayApp !== "function" ||
	typeof createRelayTransport !== "function" ||
	reference.name !== "@mbalawi/relay" ||
	samples.protocol !== 1
) {
	throw new Error("an export of the installed package is broken");
}

console.log("smoke ok");
`;

/** Type-checked against the installed declarations, with the optional peers beside it. */
const TYPED_USE = `
import { createRelayApp, RelayFrameErrorCodeEnum, RelayCommandError, tool } from "@mbalawi/relay";
import { createRelayTransport } from "@mbalawi/relay/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const search = tool({
	name: "search",
	description: "Search.",
	input: z.object({ query: z.string(), limit: z.number().default(10) }),
	annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
	handler: ({ query, limit }, call) => \`\${query.trim()} \${limit.toFixed(0)} \${call.signal.aborted}\`,
});

export const start = async (linkToken: string) => {
	const app = createRelayApp({ linkToken, app: { name: "Smoke", version: "1" }, tools: [search] });
	const server = new McpServer({ name: "Smoke", version: "1" });

	await server.connect(createRelayTransport({ linkToken }));

	try {
		return await app.rotate();
	} catch (error) {
		if (error instanceof RelayCommandError) {
			// A code this version does not know is a string, not a lie.
			const code: string = error.code;

			return error.code === RelayFrameErrorCodeEnum.RATE_LIMITED ? "wait" : code;
		}

		throw error;
	}
};

// @ts-expect-error a tool without its hints is refused
tool({ name: "x", description: "x", input: { type: "object" }, handler: () => "x" });
`;

const nodeOf = async (): Promise<string | null> => {
	const node = Bun.which("node");

	if (node === null) {
		return null;
	}

	// Under `bun --bun`, node on the PATH is Bun itself.
	const [version = "", bun = ""] = (
		await run([node, "-p", "process.versions.node + ' ' + (process.versions.bun ?? '')"], ROOT)
	)
		.trim()
		.split(" ");
	const [major = 0, minor = 0] = version.split(".").map(Number);
	const [minMajor, minMinor] = NODE_MINIMUM;

	return bun === "" && (major > minMajor || (major === minMajor && minor >= minMinor))
		? node
		: null;
};

const folder = mkdtempSync(join(tmpdir(), "relay-smoke-"));

try {
	const tarball = await packInto(join(folder, "pack"));
	const project = join(folder, "project");
	const { devDependencies } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
		devDependencies: Record<string, string>;
	};
	const bun = process.execPath;
	const write = (name: string, text: string) => {
		writeFileSync(join(project, name), text);
	};

	mkdirSync(project);
	write("package.json", '{ "name": "smoke", "private": true, "type": "module" }\n');
	await run([bun, "add", `file:${tarball}`], project);

	const installed = readdirSync(join(project, "node_modules")).filter(
		(name) => !name.startsWith("."),
	);

	if (installed.join() !== "@mbalawi") {
		throw new Error(`the package alone installed ${installed.join(", ")}`);
	}

	console.log("installed alone, with no dependency");

	write("use.mjs", PLAIN_USE);
	await run([bun, "use.mjs"], project);
	console.log(`runs in Bun ${Bun.version}`);

	const node = await nodeOf();

	if (node !== null) {
		await run([node, "use.mjs"], project);
		console.log(`runs in Node ${(await run([node, "--version"], project)).trim()}`);
	} else if (process.env.CI === undefined) {
		console.log(`skipped Node: none at ${NODE_MINIMUM.join(".")} or newer on the PATH`);
	} else {
		throw new Error(`CI needs Node ${NODE_MINIMUM.join(".")} or newer on the PATH`);
	}

	const bundle = await Bun.build({
		entrypoints: ["index.js", "mcp.js"].map((file) =>
			join(project, "node_modules/@mbalawi/relay/dist", file),
		),
		target: "browser",
		minify: true,
	});
	const code = (await Promise.all(bundle.outputs.map(async (output) => await output.text()))).join(
		"\n",
	);

	if (code === "" || /\beval\b|\bFunction\s*\(/.test(code)) {
		throw new Error("the browser bundle is empty or evaluates text as code");
	}

	console.log(`bundles for the browser, ${code.length} characters, no eval`);

	await run(
		[
			bun,
			"add",
			...["zod", "@modelcontextprotocol/server", "typescript", "@types/bun"].map(
				(name) => `${name}@${devDependencies[name]}`,
			),
		],
		project,
	);
	write("use.ts", TYPED_USE);

	for (const [module, moduleResolution] of [
		["ESNext", "bundler"],
		["NodeNext", "NodeNext"],
	] as const) {
		write(
			"tsconfig.json",
			JSON.stringify({
				compilerOptions: {
					target: "ESNext",
					module,
					moduleResolution,
					lib: ["ESNext", "DOM"],
					types: ["bun"],
					strict: true,
					noEmit: true,
				},
				files: ["use.ts"],
			}),
		);
		await run([bun, "x", "--bun", "--no-install", "tsc"], project);
		console.log(`type-checks with ${moduleResolution} resolution`);
	}
} finally {
	rmSync(folder, { recursive: true, force: true });
}
