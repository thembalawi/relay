import { expect } from "bun:test";

import wire from "../wire-samples.json";
import type { FakeRelaySocket } from "./fake-runtime";

type Frame = Record<string, unknown>;

export const APP_FRAMES: Frame[] = wire.appFrames;

export const SERVER_FRAMES: Frame[] = wire.serverFrames;

export const INVALID_SERVER_FRAMES: { name: string; frame: unknown }[] = wire.invalidServerFrames;

export const sampleOf = (frames: Frame[], type: string): Frame => {
	const sample = frames.find((frame) => frame.type === type);

	if (sample === undefined) {
		throw new Error(`wire-samples.json has no ${type} frame`);
	}

	return sample;
};

const textAt = (frame: Frame, key: string): string => {
	const value = frame[key];

	if (typeof value !== "string") {
		throw new Error(`the ${String(frame.type)} sample has no text at ${key}`);
	}

	return value;
};

const ready = sampleOf(SERVER_FRAMES, "ready");
const pairCode = sampleOf(SERVER_FRAMES, "pair-code");

export const LINK_TOKEN = textAt(sampleOf(APP_FRAMES, "hello"), "token");

export const LINK_ID = textAt(ready, "linkId");

export const MCP_URL = textAt(ready, "mcpUrl");

export const PAIR_CODE = textAt(pairCode, "pairCode");

export const APP_ADDRESS = textAt(pairCode, "pairUrl");

export const PAIR_REQUEST_ID = textAt(sampleOf(SERVER_FRAMES, "pair-request"), "requestId");

export const CONNECTION_ID = textAt(sampleOf(APP_FRAMES, "connection-revoke"), "connectionId");

const kindOf = (value: unknown): string => {
	return Array.isArray(value) ? "array" : typeof value;
};

/** What is wrong with `value` beside samples of the same thing: a key none has, a key all have, another kind. */
const problemsOf = (name: string, value: Frame, samples: Frame[]): string[] => {
	const problems: string[] = [];

	for (const [key, field] of Object.entries(value)) {
		const sample = samples.find((entry) => key in entry);

		if (sample === undefined) {
			problems.push(`${name} has the unknown field ${key}`);
		} else if (kindOf(sample[key]) !== kindOf(field)) {
			problems.push(`${name} has ${kindOf(field)} at ${key}`);
		}
	}

	for (const key of Object.keys(samples[0] ?? {})) {
		if (samples.every((entry) => key in entry) && !(key in value)) {
			problems.push(`${name} lacks ${key}`);
		}
	}

	return problems;
};

const toolsOf = (frame: Frame): Frame[] => {
	return Array.isArray(frame.tools) ? (frame.tools as Frame[]) : [];
};

export const appFrameProblemsOf = (frame: Frame): string[] => {
	const samples = APP_FRAMES.filter((sample) => sample.type === frame.type);

	if (samples.length === 0) {
		return [`${String(frame.type)} is not a frame the app sends`];
	}

	const tools = APP_FRAMES.flatMap(toolsOf);

	return [
		...problemsOf(String(frame.type), frame, samples),
		...toolsOf(frame).flatMap((entry) => problemsOf("a tool", entry, tools)),
	];
};

export const sentOf = (socket: FakeRelaySocket): Frame[] => {
	expect(socket.sent.flatMap(appFrameProblemsOf)).toEqual([]);

	return socket.sent;
};
