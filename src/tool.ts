import type { RelayCall, RelayToolResult } from "./connection";
import { RelayManifestError } from "./errors";
import type { RelayJsonObject, RelayObjectSchema, RelayTool, RelayToolAnnotations } from "./frames";

export interface RelayStandardPathSegment {
	readonly key: PropertyKey;
}

export interface RelayStandardIssue {
	readonly message: string;
	readonly path?: readonly (PropertyKey | RelayStandardPathSegment)[] | undefined;
}

export interface RelayStandardSuccess<TOutput> {
	readonly value: TOutput;
	readonly issues?: undefined;
}

export interface RelayStandardFailure {
	readonly issues: readonly RelayStandardIssue[];
}

export type RelayStandardResult<TOutput> = RelayStandardSuccess<TOutput> | RelayStandardFailure;

export interface RelayStandardTypes<TOutput> {
	readonly input: unknown;
	readonly output: TOutput;
}

export interface RelayJsonSchemaOptions {
	readonly target: string;
}

export interface RelayJsonSchemaConverter {
	readonly input: (options: RelayJsonSchemaOptions) => Record<string, unknown>;
	readonly output: (options: RelayJsonSchemaOptions) => Record<string, unknown>;
}

export interface RelayStandardProps<TOutput> {
	readonly version: 1;
	readonly vendor: string;
	readonly validate: (
		value: unknown,
	) => RelayStandardResult<TOutput> | Promise<RelayStandardResult<TOutput>>;
	readonly types?: RelayStandardTypes<TOutput> | undefined;
	readonly jsonSchema: RelayJsonSchemaConverter;
}

export interface RelayStandardSchema<TOutput> {
	readonly "~standard": RelayStandardProps<TOutput>;
}

/** A zod 4 object schema, any schema that implements Standard JSON Schema, or a plain JSON Schema object. */
export type RelayToolSchema = RelayStandardSchema<RelayJsonObject> | RelayObjectSchema;

/** What a handler gets for a schema: its parsed output, or a plain object for a JSON Schema. */
export type RelayArgumentsOf<TInput extends RelayToolSchema> =
	TInput extends RelayStandardSchema<infer TOutput> ? TOutput : RelayJsonObject;

/** The call a handler answers, without its arguments. */
export type RelayToolCall = Omit<RelayCall, "arguments">;

/** What a handler returns. A string becomes one text item. */
export type RelayToolAnswer = string | RelayToolResult;

/** What `tool` takes. */
export interface RelayToolDefinition<TInput extends RelayToolSchema> {
	/** 1 to 64 letters, digits, `_` or `-`. Unique within the app. */
	name: string;
	/** A name for people, up to 128 characters. */
	title?: string;
	/** What the tool does and when to use it, up to 1024 characters. The assistant reads it to choose the tool. */
	description: string;
	/** The arguments. With a schema library they are checked and typed before the handler runs. */
	input: TInput;
	/** The structured content. A tool that has it must return `structuredContent`. */
	output?: RelayToolSchema;
	/** Hints about what the tool does. An assistant treats a tool without them as a write. */
	annotations: RelayToolAnnotations;
	/** Answers a call. */
	handler: (
		args: RelayArgumentsOf<TInput>,
		call: RelayToolCall,
	) => RelayToolAnswer | Promise<RelayToolAnswer>;
}

/** A tool ready for `createRelayApp`. Make one with `tool`. */
export interface RelayAppTool {
	/** The tool as the assistant sees it. */
	definition: RelayTool;
	/** Checks the arguments, then runs the handler. */
	run: (args: RelayJsonObject, call: RelayToolCall) => Promise<RelayToolResult>;
}

const JSON_SCHEMA_TARGET = "draft-2020-12";

const standardOf = (schema: RelayToolSchema): RelayStandardProps<RelayJsonObject> | null => {
	return "~standard" in schema
		? (schema["~standard"] as RelayStandardProps<RelayJsonObject>)
		: null;
};

const objectSchemaOf = (
	name: string,
	schema: RelayToolSchema,
	side: "input" | "output",
): RelayObjectSchema => {
	const standard = standardOf(schema);
	const json: Record<string, unknown> =
		standard === null
			? (schema as RelayObjectSchema)
			: standard.jsonSchema[side]({ target: JSON_SCHEMA_TARGET });

	if (json.type !== "object") {
		throw new RelayManifestError(`tool ${name} needs an ${side} schema of type object`);
	}

	return json as RelayObjectSchema;
};

const issueTextOf = (issue: RelayStandardIssue): string => {
	const path = (issue.path ?? []).map((segment) =>
		String(typeof segment === "object" ? segment.key : segment),
	);

	return path.length > 0 ? `${path.join(".")}: ${issue.message}` : issue.message;
};

const resultOf = (answer: RelayToolAnswer): RelayToolResult => {
	if (typeof answer === "string") {
		return { content: [{ type: "text", text: answer }] };
	}

	return answer;
};

/** Define a tool. */
export const tool = <TInput extends RelayToolSchema>(
	definition: RelayToolDefinition<TInput>,
): RelayAppTool => {
	const { name, title, description, input, output, annotations, handler } = definition;

	const relayTool: RelayTool = {
		name,
		description,
		inputSchema: objectSchemaOf(name, input, "input"),
		annotations,
	};

	if (title !== undefined) {
		relayTool.title = title;
	}

	if (output !== undefined) {
		relayTool.outputSchema = objectSchemaOf(name, output, "output");
	}

	const standard = standardOf(input);

	const run = async (args: RelayJsonObject, call: RelayToolCall): Promise<RelayToolResult> => {
		let value = args;

		if (standard !== null) {
			const outcome = await standard.validate(args);

			if (outcome.issues !== undefined) {
				return {
					content: [
						{
							type: "text",
							text: `invalid arguments: ${outcome.issues.map(issueTextOf).join("; ")}`,
						},
					],
					isError: true,
				};
			}

			value = outcome.value;
		}

		const result = resultOf(await handler(value as RelayArgumentsOf<TInput>, call));

		if (output !== undefined && result.structuredContent === undefined && result.isError !== true) {
			throw new Error(`tool ${name} declares an output schema and must return structuredContent`);
		}

		return result;
	};

	return { definition: relayTool, run };
};
