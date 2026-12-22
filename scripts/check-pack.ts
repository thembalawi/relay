import { basename, dirname, join, resolve } from "node:path";

import { packInto, ROOT, run } from "./pack";

interface Manifest {
	exports?: unknown;
	files?: string[];
}

const plainOf = (path: string): string => {
	return path.replace(/^\.\//, "");
};

/** Every file the manifest's `exports` name, relative to the package root. */
export const packTargets = (manifest: Manifest): string[] => {
	const found = new Set<string>();
	const walk = (value: unknown) => {
		if (typeof value === "string") {
			found.add(plainOf(value));
		} else if (typeof value === "object" && value !== null) {
			for (const inner of Object.values(value)) {
				walk(inner);
			}
		}
	};

	walk(manifest.exports);

	return [...found].sort();
};

/** What is wrong with a tarball, given its manifest and its entries (`package/...` paths). */
export const packProblems = (manifest: Manifest, entries: readonly string[]): string[] => {
	const files = new Set(entries.map((entry) => entry.replace(/^package\//, "")));
	const listed = (manifest.files ?? []).map(plainOf);

	return [
		...packTargets(manifest)
			.filter((target) => !files.has(target))
			.map((target) => `missing ${target} (named by package.json exports)`),
		...listed
			.filter((entry) => ![...files].some((file) => file === entry || file.startsWith(`${entry}/`)))
			.map((entry) => `missing ${entry} (named by package.json files)`),
		...["README.md", "LICENSE"].filter((file) => !files.has(file)).map((file) => `missing ${file}`),
		...[...files]
			.filter((file) => file.endsWith(".map"))
			.map((file) => `ships the source map ${file}`),
	];
};

if (import.meta.main) {
	const arg = process.argv[2];
	const tarball = arg === undefined ? await packInto(join(ROOT, "pack")) : resolve(arg);
	const name = basename(tarball);
	const folder = dirname(tarball);
	const entries = (await run(["tar", "-tzf", name], folder)).split(/\r?\n/).filter(Boolean);
	const manifest = JSON.parse(
		await run(["tar", "-xzOf", name, "package/package.json"], folder),
	) as Manifest;
	const problems = packProblems(manifest, entries);

	for (const problem of problems) {
		process.stderr.write(
			`${process.env.GITHUB_ACTIONS === "true" ? "::error::" : ""}${name}: ${problem}\n`,
		);
	}

	if (problems.length > 0) {
		process.exit(1);
	}

	console.log(
		`${name}: ${packTargets(manifest).length} exports targets and every files entry present, README.md and LICENSE, no source maps`,
	);
}
