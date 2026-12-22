import { RelayManifestError } from "./errors";
import type { RelayAppInfo, RelayTool } from "./frames";
import { RELAY_CLIENT_LIMITS } from "./limits";

export interface RelayManifest {
	app: RelayAppInfo;
	instructions: string | null;
	tools: RelayTool[];
}

const TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const ENCODER = new TextEncoder();

export const byteLengthOf = (value: unknown): number => {
	return ENCODER.encode(JSON.stringify(value)).byteLength;
};

const toolProblemOf = (tool: RelayTool): string | null => {
	if (!TOOL_NAME_PATTERN.test(tool.name)) {
		return `tool name ${JSON.stringify(tool.name)} must be 1 to ${RELAY_CLIENT_LIMITS.toolNameMaxChars} letters, digits, _ or -`;
	}

	if (tool.description.length > RELAY_CLIENT_LIMITS.toolDescriptionMaxChars) {
		return `tool ${tool.name} has a description over ${RELAY_CLIENT_LIMITS.toolDescriptionMaxChars} characters`;
	}

	if (
		tool.title !== undefined &&
		(tool.title.length === 0 || tool.title.length > RELAY_CLIENT_LIMITS.toolTitleMaxChars)
	) {
		return `tool ${tool.name} needs a title of 1 to ${RELAY_CLIENT_LIMITS.toolTitleMaxChars} characters`;
	}

	if (tool.inputSchema.type !== "object") {
		return `tool ${tool.name} needs an input schema of type object`;
	}

	if (tool.outputSchema !== undefined && tool.outputSchema.type !== "object") {
		return `tool ${tool.name} needs an output schema of type object`;
	}

	const annotations = tool.annotations;

	if (
		typeof annotations.readOnlyHint !== "boolean" ||
		typeof annotations.destructiveHint !== "boolean" ||
		typeof annotations.openWorldHint !== "boolean"
	) {
		return `tool ${tool.name} needs readOnlyHint, destructiveHint and openWorldHint`;
	}

	return null;
};

export const manifestProblemOf = (manifest: RelayManifest): string | null => {
	const { app, instructions, tools } = manifest;

	if (app.name.length === 0 || app.name.length > RELAY_CLIENT_LIMITS.appNameMaxChars) {
		return `app name must be 1 to ${RELAY_CLIENT_LIMITS.appNameMaxChars} characters`;
	}

	if (app.version.length === 0 || app.version.length > RELAY_CLIENT_LIMITS.appVersionMaxChars) {
		return `app version must be 1 to ${RELAY_CLIENT_LIMITS.appVersionMaxChars} characters`;
	}

	if (instructions !== null && instructions.length > RELAY_CLIENT_LIMITS.instructionsMaxChars) {
		return `instructions must be at most ${RELAY_CLIENT_LIMITS.instructionsMaxChars} characters`;
	}

	if (tools.length === 0 || tools.length > RELAY_CLIENT_LIMITS.toolsMax) {
		return `an app needs 1 to ${RELAY_CLIENT_LIMITS.toolsMax} tools`;
	}

	const names = new Set<string>();

	for (const tool of tools) {
		const problem = toolProblemOf(tool);

		if (problem !== null) {
			return problem;
		}

		if (names.has(tool.name)) {
			return `tool name ${tool.name} is used twice`;
		}

		names.add(tool.name);
	}

	const bytes = byteLengthOf({ instructions, tools });

	if (bytes > RELAY_CLIENT_LIMITS.manifestMaxBytes) {
		return `the tool list is ${bytes} bytes, over the limit of ${RELAY_CLIENT_LIMITS.manifestMaxBytes}`;
	}

	return null;
};

export const assertManifest = (manifest: RelayManifest): RelayManifest => {
	const problem = manifestProblemOf(manifest);

	if (problem !== null) {
		throw new RelayManifestError(problem);
	}

	return manifest;
};
