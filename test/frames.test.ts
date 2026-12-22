import { describe, expect, test } from "bun:test";

import { serverFrameOf } from "../src/frames";
import { APP_FRAMES, INVALID_SERVER_FRAMES, sampleOf, SERVER_FRAMES } from "./wire";

const decodedOf = (frame: unknown): unknown => {
	return serverFrameOf(JSON.stringify(frame));
};

const changed = (type: string, changes: Record<string, unknown>) => {
	return { ...sampleOf(SERVER_FRAMES, type), ...changes };
};

const connection = {
	connectionId: "0193e3a0-7c2a-7cc1-9b6e-3f1c2d4e5f62",
	client: "claude",
	createdAt: "2026-12-10T12:00:00.000Z",
	lastUsedAt: "2026-12-10T13:00:00.000Z",
};

describe("frames from relay", () => {
	test("every valid sample decodes to itself", () => {
		for (const sample of SERVER_FRAMES) {
			expect(decodedOf(sample)).toEqual(sample);
		}
	});

	test("every valid sample decodes with an extra field, which is left out", () => {
		for (const sample of SERVER_FRAMES) {
			expect(decodedOf({ ...sample, addedLater: { by: "relay" } })).toEqual(sample);
		}
	});

	test("every invalid sample is ignored", () => {
		for (const { name, frame } of INVALID_SERVER_FRAMES) {
			expect({ name, frame: decodedOf(frame) }).toEqual({ name, frame: null });
		}
	});

	test("a value this version does not know is kept as it came", () => {
		const frames = [
			changed("error", { code: "link-locked" }),
			changed("cancel", { reason: "quota" }),
			changed("going-away", { reason: "moving" }),
			changed("pair-request", { client: "cursor", network: "nearby" }),
			changed("connections", { items: [{ ...connection, client: "cursor" }] }),
		];

		for (const frame of frames) {
			expect(decodedOf(frame)).toEqual(frame);
		}
	});

	test("a value that is empty or not text is ignored", () => {
		const frames = [
			changed("error", { code: "" }),
			changed("cancel", { reason: 5 }),
			changed("going-away", { reason: null }),
			changed("pair-request", { client: "" }),
			changed("pair-request", { network: 1 }),
			changed("connections", { items: [{ ...connection, client: null }] }),
		];

		for (const frame of frames) {
			expect({ frame, decoded: decodedOf(frame) }).toEqual({ frame, decoded: null });
		}
	});

	test("a list longer than today's limit of assistants is kept", () => {
		const items = Array.from({ length: 25 }, () => connection);

		expect(decodedOf(changed("connections", { items }))).toEqual(changed("connections", { items }));
	});

	test("a time that does not parse is refused", () => {
		expect(decodedOf(changed("pair-code", { expiresAt: "soon" }))).toBeNull();
		expect(decodedOf(changed("pair-request", { expiresAt: "soon" }))).toBeNull();
	});

	test("text that is not a frame, and a frame type this version does not know, are ignored", () => {
		for (const text of ["not json", "[]", "null", '{"type":"later","id":"x"}']) {
			expect(serverFrameOf(text)).toBeNull();
		}
	});
});

describe("wire-samples.json", () => {
	test("holds a sample of every frame type", () => {
		expect([...new Set(APP_FRAMES.map((frame) => frame.type))].sort()).toEqual([
			"connection-revoke",
			"error",
			"hello",
			"link-pause",
			"link-resume",
			"link-revoke",
			"link-rotate",
			"pair-approve",
			"pair-start",
			"ping",
			"result",
			"tools-update",
		]);
		expect([...new Set(SERVER_FRAMES.map((frame) => frame.type))].sort()).toEqual([
			"call",
			"cancel",
			"connections",
			"error",
			"going-away",
			"link-revoked",
			"link-rotated",
			"link-state",
			"pair-code",
			"pair-request",
			"pong",
			"ready",
			"tools-updated",
		]);
	});
});
