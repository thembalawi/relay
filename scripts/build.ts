import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { $ } from "bun";

interface PackageJson {
	exports: Record<string, string | { types: string; default: string }>;
}

const sourceOf = (output: string): string => {
	const match = /^\.\/dist\/(.+)\.js$/.exec(output);

	if (match === null) {
		throw new Error(`package.json: ${output} is not a ./dist/<name>.js output`);
	}

	return `src/${match[1]}.ts`;
};

const pkg = (await Bun.file("package.json").json()) as PackageJson;
const codeExports = Object.values(pkg.exports).filter((entry) => typeof entry !== "string");

rmSync("dist", { recursive: true, force: true });

const result = await Bun.build({
	entrypoints: codeExports.map((entry) => sourceOf(entry.default)),
	outdir: "dist",
	target: "browser",
	format: "esm",
	splitting: true,
	minify: false,
	sourcemap: "none",
});

if (!result.success) {
	for (const log of result.logs) {
		console.error(log);
	}

	process.exit(1);
}

await $`bunx --bun tsc -p tsconfig.build.json`;

// tsc writes extensionless relative imports, which Node's ESM resolution rejects.
const relative = /(from\s+|import\s*\(\s*)"(\.{1,2}\/[^"]+)"/g;

for (const file of readdirSync("dist").filter((name) => name.endsWith(".d.ts"))) {
	const path = join("dist", file);

	await Bun.write(path, (await Bun.file(path).text()).replaceAll(relative, '$1"$2.js"'));
}

for (const entry of codeExports) {
	for (const file of [entry.default, entry.types]) {
		if (!(await Bun.file(file).exists())) {
			console.error(`build: ${file} (package.json exports) was not produced`);
			process.exit(1);
		}
	}
}

console.log("built dist/");
