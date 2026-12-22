import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dir, "..");

/** Run a command, show its output only when it fails, and return what it printed. */
export const run = async (command: string[], cwd: string): Promise<string> => {
	const child = Bun.spawn(command, { cwd, stdout: "pipe", stderr: "pipe" });
	const [out, problems, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);

	if (code !== 0) {
		throw new Error(`${command.join(" ")} exited with code ${code}\n${out}${problems}`);
	}

	return out;
};

/** Pack the built package into an empty `folder` and return the tarball's path. */
export const packInto = async (folder: string): Promise<string> => {
	rmSync(folder, { recursive: true, force: true });
	mkdirSync(folder, { recursive: true });
	await run([process.execPath, "pm", "pack", "--ignore-scripts", "--destination", folder], ROOT);

	const [tarball, ...others] = readdirSync(folder);

	if (tarball === undefined || others.length > 0) {
		throw new Error(`expected one tarball in ${folder}`);
	}

	return join(folder, tarball);
};
