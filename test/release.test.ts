import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Workflow {
	env: Record<string, string>;
	jobs: { version: { steps: { id?: string; run?: string }[] } };
}

const workflow = Bun.YAML.parse(
	readFileSync(join(import.meta.dir, "..", ".github", "workflows", "release.yml"), "utf8"),
) as Workflow;

const compare = workflow.jobs.version.steps.find((step) => step.id === "compare")?.run ?? "";

/** Answers npm with the packument in the folder, or 404 when there is none, and GitHub with 404. */
const FAKE_CURL = `#!/usr/bin/env bash
out=/dev/null
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out=$2; shift ;;
    https://registry.npmjs.org/*) npm=true ;;
  esac
  shift
done
if [ "\${npm:-}" = true ] && [ -f npm.json ]; then
  cat npm.json > "$out"
  printf 200
else
  printf 404
fi
`;

let folder = "";

beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), "relay-release-"));
	writeFileSync(join(folder, "curl"), FAKE_CURL);
	chmodSync(join(folder, "curl"), 0o755);
});

afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

const compared = (version: string, published: string[] | null) => {
	const output = join(folder, "output");

	writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "@mbalawi/relay", version }));
	writeFileSync(output, "");
	rmSync(join(folder, "npm.json"), { force: true });

	if (published !== null) {
		writeFileSync(
			join(folder, "npm.json"),
			JSON.stringify({
				"dist-tags": { latest: published.at(-1) },
				versions: Object.fromEntries(published.map((entry) => [entry, {}])),
			}),
		);
	}

	const { exitCode, stdout } = Bun.spawnSync(["bash", "-c", compare], {
		cwd: folder,
		env: {
			...workflow.env,
			PATH: `${folder}:${process.env.PATH ?? ""}`,
			RUNNER_TEMP: folder,
			GITHUB_OUTPUT: output,
			GITHUB_STEP_SUMMARY: join(folder, "summary"),
			GITHUB_API_URL: "https://api.github.test",
			GITHUB_REPOSITORY: "thembalawi/relay",
			GH_TOKEN: "none",
		},
	});

	return {
		exitCode,
		errors: stdout.toString().includes("::error::"),
		publish: /^publish=(.+)$/m.exec(readFileSync(output, "utf8"))?.[1] ?? null,
	};
};

const PUBLISHES = { exitCode: 0, errors: false, publish: "true" };

const NOTHING_TO_DO = { exitCode: 0, errors: false, publish: "false" };

const REFUSED = { exitCode: 1, errors: true, publish: null };

describe("the version check of the release workflow", () => {
	test("publishes the release a prerelease led to", () => {
		expect(compared("0.1.0", ["0.1.0-rc.0"])).toEqual(PUBLISHES);
		expect(compared("0.1.0", ["0.1.0-rc.0", "0.1.0-rc.1"])).toEqual(PUBLISHES);
	});

	test("publishes a newer version, by number and not by text", () => {
		expect(compared("0.1.1", ["0.1.0"])).toEqual(PUBLISHES);
		expect(compared("0.10.0", ["0.9.0"])).toEqual(PUBLISHES);
	});

	test("ends quietly on a prerelease, published or not", () => {
		expect(compared("0.1.0-rc.0", null)).toEqual(NOTHING_TO_DO);
		expect(compared("0.1.0-rc.0", ["0.1.0-rc.0"])).toEqual(NOTHING_TO_DO);
		expect(compared("0.2.0-rc.1", ["0.1.0"])).toEqual(NOTHING_TO_DO);
	});

	test("ends quietly on a version npm has, and before the first one", () => {
		expect(compared("0.1.0", ["0.1.0"])).toEqual(NOTHING_TO_DO);
		expect(compared("0.1.0", null)).toEqual(NOTHING_TO_DO);
	});

	test("refuses an older version and one that is not a version", () => {
		expect(compared("0.1.0", ["0.1.1"])).toEqual(REFUSED);
		expect(compared("0.1.0", ["0.2.0-rc.0"])).toEqual(REFUSED);
		expect(compared("v0.1.0", ["0.1.0-rc.0"])).toEqual(REFUSED);
		expect(compared("0.01.0", ["0.1.0-rc.0"])).toEqual(REFUSED);
	});
});
