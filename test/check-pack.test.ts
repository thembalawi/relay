import { describe, expect, test } from "bun:test";

import pkg from "../package.json";
import { packProblems, packTargets } from "../scripts/check-pack";

const complete = [
	...packTargets(pkg).map((path) => `package/${path}`),
	"package/skills/relay/SKILL.md",
	"package/README.md",
	"package/LICENSE",
];

const without = (entry: string) => {
	return packProblems(
		pkg,
		complete.filter((path) => path !== entry),
	);
};

describe("check-pack", () => {
	test("names every exports target of this package", () => {
		expect(packTargets(pkg)).toEqual([
			"dist/index.d.ts",
			"dist/index.js",
			"dist/mcp.d.ts",
			"dist/mcp.js",
			"dist/reference.json",
			"package.json",
			"wire-samples.json",
		]);
	});

	test("passes a complete tarball", () => {
		expect(packProblems(pkg, complete)).toEqual([]);
	});

	test("fails without an exports target, the skill, the README or the licence", () => {
		expect(without("package/dist/reference.json")).toEqual([
			"missing dist/reference.json (named by package.json exports)",
		]);
		expect(without("package/skills/relay/SKILL.md")).toEqual([
			"missing skills (named by package.json files)",
		]);
		expect(without("package/README.md")).toEqual(["missing README.md"]);
		expect(without("package/LICENSE")).toEqual(["missing LICENSE"]);
	});

	test("fails with a source map", () => {
		expect(packProblems(pkg, [...complete, "package/dist/index.js.map"])).toEqual([
			"ships the source map dist/index.js.map",
		]);
	});
});
