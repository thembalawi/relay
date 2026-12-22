import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { type RelayApp, relayAppWith, type RelayAppOptions } from "../src/app";
import {
	type RelayCall,
	type RelayCloseEvent,
	type RelayAppError,
	type RelayPairCode,
	type RelayPairRequest,
	type RelayState,
	TOOL_FAILED_MESSAGE,
} from "../src/connection";
import {
	RelayCancelReasonEnum,
	RelayFrameErrorCodeEnum,
	RelayOAuthClientEnum,
	RelayPairNetworkEnum,
	RelayStatusEnum,
} from "../src/enums";
import {
	RelayCancelledError,
	RelayClosedError,
	RelayCommandError,
	RelayCommandTimeoutError,
	RelayHandlerError,
	RelayManifestError,
	RelayNotConnectedError,
	RelayProtocolError,
	RelayToolError,
} from "../src/errors";
import type { RelayAssistantConnection, RelayJsonObject } from "../src/frames";
import { tool } from "../src/tool";
import {
	createFakeRelayRuntime,
	type FakeRelayRuntime,
	type FakeRelaySocket,
} from "./fake-runtime";
import {
	APP_ADDRESS,
	CONNECTION_ID,
	LINK_ID,
	LINK_TOKEN,
	MCP_URL,
	PAIR_CODE,
	PAIR_REQUEST_ID,
	sentOf,
} from "./wire";

const OTHER_MCP_URL = `https://api.mbalawi.com/relay/v1/mcp/mbu_${"C".repeat(43)}`;

const say = tool({
	name: "say",
	description: "Show a line of text in the app.",
	input: z.object({ text: z.string().max(200) }),
	annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
	handler: (args) => `Shown: ${args.text}`,
});

interface Harness {
	fake: FakeRelayRuntime;
	app: RelayApp;
	closes: RelayCloseEvent[];
	states: RelayState[];
	errors: RelayAppError[];
	calls: RelayCall[];
}

const flush = async () => {
	for (let round = 0; round < 5; round += 1) {
		await Bun.sleep(0);
	}
};

const harnessOf = (overrides: Partial<RelayAppOptions> = {}): Harness => {
	const fake = createFakeRelayRuntime();
	const closes: RelayCloseEvent[] = [];
	const states: RelayState[] = [];
	const errors: RelayAppError[] = [];
	const calls: RelayCall[] = [];

	const app = relayAppWith(
		{
			linkToken: LINK_TOKEN,
			app: { name: "Notes", version: "1.2.0" },
			tools: [say],
			socketUrl: "wss://relay.test/relay/v1/socket",
			onClose: (event) => closes.push(event),
			onState: (state) => states.push(state),
			onError: (error) => errors.push(error),
			onCall: (call) => calls.push(call),
			...overrides,
		},
		fake.runtime,
	);

	return { fake, app, closes, states, errors, calls };
};

const readyFrameOf = (resultMaxBytes = 131_072) => {
	return {
		type: "ready",
		protocol: 1,
		linkId: LINK_ID,
		paused: false,
		mcpUrl: MCP_URL,
		limits: {
			callTimeoutSeconds: 110,
			resultMaxBytes,
			toolsMax: 64,
			manifestMaxBytes: 65_536,
			inFlightMax: 8,
		},
	};
};

const connect = (socket: FakeRelaySocket, resultMaxBytes?: number) => {
	socket.open();
	socket.receive(readyFrameOf(resultMaxBytes));
};

const callFrameOf = (id: string, args: RelayJsonObject, toolName = "say") => {
	return {
		type: "call",
		id,
		tool: toolName,
		arguments: args,
		deadline: "2026-12-10T12:01:50.000Z",
		host: { name: "claude-ai" },
	};
};

const lastSentOf = (socket: FakeRelaySocket) => {
	return sentOf(socket).at(-1);
};

describe("connecting", () => {
	test("sends a hello and reports ready", () => {
		const { fake, app, states } = harnessOf({ instructions: "Use say to show text." });
		const socket = fake.last();

		expect(socket.url).toBe("wss://relay.test/relay/v1/socket");
		expect(app.state.status).toBe(RelayStatusEnum.CONNECTING);

		socket.open();

		const [hello] = sentOf(socket);

		expect(hello).toMatchObject({
			type: "hello",
			protocol: 1,
			token: LINK_TOKEN,
			instructions: "Use say to show text.",
			tools: [{ name: "say", inputSchema: { type: "object" } }],
		});

		socket.receive(readyFrameOf());

		expect(app.state).toEqual({
			status: RelayStatusEnum.READY,
			linkId: LINK_ID,
			paused: false,
			mcpUrl: MCP_URL,
			limits: readyFrameOf().limits,
			closeCode: null,
		});
		expect(states.at(-1)?.status).toBe(RelayStatusEnum.READY);
	});

	test("refuses an invalid tool list before it opens a socket", () => {
		expect(() =>
			relayAppWith(
				{ linkToken: LINK_TOKEN, app: { name: "Notes", version: "1" }, tools: [say, say] },
				createFakeRelayRuntime().runtime,
			),
		).toThrow(RelayManifestError);
		expect(() =>
			relayAppWith(
				{ linkToken: LINK_TOKEN, app: { name: "Notes", version: "1" }, tools: [] },
				createFakeRelayRuntime().runtime,
			),
		).toThrow(RelayManifestError);
	});

	test("sends a ping every 20 s and reconnects when relay sends nothing for 90 s", () => {
		const { fake, closes } = harnessOf();
		const socket = fake.last();
		const pings = () => sentOf(socket).filter((frame) => frame.type === "ping").length;

		connect(socket);
		fake.advance(19_999);

		expect(pings()).toBe(0);

		fake.advance(1);

		expect(pings()).toBe(1);

		fake.advance(20_000);

		expect(pings()).toBe(2);

		socket.receive({ type: "pong" });
		fake.advance(89_000);

		expect(fake.sockets).toHaveLength(1);

		fake.advance(1000);

		expect(closes.at(-1)?.code).toBe(1006);
		expect(socket.closedWith).toBe(1000);
		expect(closes.at(-1)?.reconnectInMs).toBe(1000);

		fake.advance(1000);

		expect(fake.sockets).toHaveLength(2);
	});
});

describe("reconnecting", () => {
	test("backs off from 1 s to 30 s and starts over after ready", () => {
		const { fake, closes } = harnessOf();

		for (let attempt = 0; attempt < 7; attempt += 1) {
			fake.last().drop(1006);
			fake.advance(closes.at(-1)?.reconnectInMs ?? 0);
		}

		expect(closes.map((event) => event.reconnectInMs)).toEqual([
			1000, 2000, 4000, 8000, 16_000, 30_000, 30_000,
		]);
		expect(fake.sockets).toHaveLength(8);

		connect(fake.last());
		fake.last().drop(1006);

		expect(closes.at(-1)?.reconnectInMs).toBe(1000);
	});

	test("jitters each wait within 20 percent and keeps it between 1 s and 30 s", () => {
		const low = harnessOf();

		low.fake.setRandom(0);
		low.fake.last().drop(1006);
		low.fake.advance(1000);
		low.fake.last().drop(1006);

		const high = harnessOf();

		high.fake.setRandom(0.75);

		for (let attempt = 0; attempt < 6; attempt += 1) {
			high.fake.last().drop(1006);
			high.fake.advance(high.closes.at(-1)?.reconnectInMs ?? 0);
		}

		expect(low.closes.map((event) => event.reconnectInMs)).toEqual([1000, 1600]);
		expect(high.closes.map((event) => event.reconnectInMs)).toEqual([
			1100, 2200, 4400, 8800, 17_600, 30_000,
		]);
	});

	test("stops for good on 4400, 4401, 4403, 4410 and a newer socket", () => {
		for (const code of [4400, 4401, 4403, 4410, 4001]) {
			const { fake, app, closes } = harnessOf();

			connect(fake.last());
			fake.last().drop(code, "final");
			fake.advance(120_000);

			expect(closes).toEqual([{ code, reason: "final", reconnectInMs: null }]);
			expect(fake.sockets).toHaveLength(1);
			expect(app.state.status).toBe(RelayStatusEnum.CLOSED);
			expect(app.state.closeCode).toBe(code);
		}
	});

	test("tells onError why relay refused the app with 4400, once it has stopped", () => {
		const errors: RelayAppError[] = [];
		const { fake, app } = harnessOf({
			onError: (error) => {
				expect(app.state.status).toBe(RelayStatusEnum.CLOSED);
				errors.push(error);
			},
		});

		fake.last().open();
		fake.last().drop(4400, "tools refused");

		expect(errors).toHaveLength(1);
		expect(errors[0]).toBeInstanceOf(RelayClosedError);
		expect(errors[0]).toMatchObject({
			closeCode: 4400,
			message: "relay closed the link with 4400: tools refused",
		});
	});

	test("leaves the other final closes to onClose", () => {
		for (const code of [4401, 4403, 4410, 4001]) {
			const { fake, errors } = harnessOf();

			connect(fake.last());
			fake.last().drop(code);

			expect(errors).toEqual([]);
		}
	});

	test("keeps reconnecting after a suspended project or a full project", () => {
		for (const code of [4423, 4429]) {
			const { fake, closes } = harnessOf();

			fake.last().drop(code);
			fake.advance(1000);

			expect(closes.at(-1)?.reconnectInMs).toBe(1000);
			expect(fake.sockets).toHaveLength(2);
		}
	});

	test("after going-away waits the hint, retries every 2 s for 60 s without growing, then backs off as usual", async () => {
		const { fake, closes } = harnessOf();
		const first = fake.last();

		connect(first);
		first.receive(callFrameOf("c1", { text: "before restart" }));
		first.receive({ type: "going-away", reason: "restart", retryAfterMs: 10_000 });
		await flush();

		expect(lastSentOf(first)).toMatchObject({ type: "result", id: "c1" });

		fake.advance(1000);
		first.drop(1012);

		expect(closes.at(-1)?.reconnectInMs).toBe(9000);

		fake.advance(8999);

		expect(fake.sockets).toHaveLength(1);

		fake.advance(1);

		expect(fake.sockets).toHaveLength(2);

		const windowWaits: number[] = [];

		while (fake.now() < 70_000) {
			fake.last().drop(1006);

			const wait = closes.at(-1)?.reconnectInMs ?? 0;

			windowWaits.push(wait);
			fake.advance(wait);
		}

		expect(windowWaits).toHaveLength(24);
		expect(windowWaits.every((wait) => wait === 2500)).toBe(true);

		fake.last().drop(1006);
		fake.advance(closes.at(-1)?.reconnectInMs ?? 0);
		fake.last().drop(1006);

		expect(closes.slice(-2).map((event) => event.reconnectInMs)).toEqual([1000, 2000]);
	});
});

describe("calls", () => {
	test("answers a call with the tool's result and tells onCall first", async () => {
		const { fake, calls } = harnessOf();
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", { text: "hello" }));
		await flush();

		expect(calls.map((call) => call.tool)).toEqual(["say"]);
		expect(lastSentOf(socket)).toEqual({
			type: "result",
			id: "c1",
			content: [{ type: "text", text: "Shown: hello" }],
		});
	});

	test("answers invalid arguments with a tool error and never runs the handler", async () => {
		let runs = 0;

		const counted = tool({
			name: "say",
			description: "Show text.",
			input: z.object({ text: z.string() }),
			annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
			handler: () => {
				runs += 1;

				return "ran";
			},
		});
		const { fake } = harnessOf({ tools: [counted] });
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", { text: 5 }));
		await flush();

		expect(runs).toBe(0);
		expect(lastSentOf(socket)).toMatchObject({ type: "result", id: "c1", isError: true });
	});

	test("refuses a result over the link's limit locally and sends an error the host will see", async () => {
		const big = tool({
			name: "say",
			description: "Show text.",
			input: { type: "object" },
			annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
			handler: () => "x".repeat(400),
		});
		const { fake } = harnessOf({ tools: [big] });
		const socket = fake.last();

		connect(socket, 300);
		socket.receive(callFrameOf("c1", {}));
		await flush();

		const reply = lastSentOf(socket);

		expect(reply?.type).toBe("error");
		expect(reply).toMatchObject({ id: "c1" });
		expect(JSON.stringify(reply)).toContain("over the limit of 300 bytes");
	});

	test("sends a RelayToolError's message and only a generic message for any other thrown error", async () => {
		const toolOf = (name: string, error: Error) => {
			return tool({
				name,
				description: "Show text.",
				input: { type: "object" },
				annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
				handler: () => {
					throw error;
				},
			});
		};
		const { fake } = harnessOf({
			tools: [
				toolOf("locked", new RelayToolError("the note store is locked")),
				toolOf("leaky", new Error("connect ECONNREFUSED 10.0.0.5:5432 as admin")),
			],
		});
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", {}, "locked"));
		await flush();

		expect(lastSentOf(socket)).toEqual({
			type: "error",
			id: "c1",
			message: "the note store is locked",
		});

		socket.receive(callFrameOf("c2", {}, "leaky"));
		await flush();

		expect(lastSentOf(socket)).toEqual({ type: "error", id: "c2", message: TOOL_FAILED_MESSAGE });
	});

	test("hands an unexpected handler error to onError as it was thrown, and never a RelayToolError", async () => {
		const thrown = new Error("connect ECONNREFUSED 10.0.0.5:5432 as admin");
		const toolOf = (name: string, error: Error) => {
			return tool({
				name,
				description: "Show text.",
				input: { type: "object" },
				annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
				handler: () => {
					throw error;
				},
			});
		};
		const { fake, errors } = harnessOf({
			tools: [toolOf("locked", new RelayToolError("locked")), toolOf("leaky", thrown)],
		});
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", {}, "locked"));
		socket.receive(callFrameOf("c2", {}, "leaky"));
		await flush();

		expect(errors).toHaveLength(1);

		const [error] = errors;

		expect(error).toBeInstanceOf(RelayHandlerError);
		expect((error as RelayHandlerError).cause).toBe(thrown);
		expect((error as RelayHandlerError).tool).toBe("leaky");
		expect(lastSentOf(socket)).toEqual({ type: "error", id: "c2", message: TOOL_FAILED_MESSAGE });
	});

	test("does not report a handler that stops because its call was cancelled", async () => {
		const stopping = tool({
			name: "say",
			description: "Show text.",
			input: { type: "object" },
			annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
			handler: async (_args, call) => {
				return await new Promise<string>((_resolve, reject) => {
					call.signal.addEventListener("abort", () => reject(new Error("aborted")));
				});
			},
		});
		const { fake, errors } = harnessOf({ tools: [stopping] });
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", {}));
		await flush();
		socket.receive({ type: "cancel", id: "c1", reason: "host" });
		await flush();

		expect(errors).toEqual([]);
	});

	test("aborts the call on a cancel reason this version does not know, and keeps the reason", async () => {
		let reason: unknown = null;

		const slow = tool({
			name: "say",
			description: "Show text.",
			input: { type: "object" },
			annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
			handler: async (_args, call) => {
				await new Promise<void>((resolve) => {
					call.signal.addEventListener("abort", () => {
						reason = call.signal.reason;
						resolve();
					});
				});

				return "late";
			},
		});
		const { fake } = harnessOf({ tools: [slow] });
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", {}));
		await flush();
		socket.receive({ type: "cancel", id: "c1", reason: "quota" });

		expect(reason).toBeInstanceOf(RelayCancelledError);
		expect((reason as RelayCancelledError).reason).toBe("quota");
	});

	test("aborts the call's signal on cancel and drops its late answer", async () => {
		let release: (() => void) | null = null;
		let reason: unknown = null;

		const slow = tool({
			name: "say",
			description: "Show text.",
			input: { type: "object" },
			annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
			handler: async (_args, call) => {
				call.signal.addEventListener("abort", () => {
					reason = call.signal.reason;
				});
				await new Promise<void>((resolve) => {
					release = resolve;
				});

				return "late";
			},
		});
		const { fake } = harnessOf({ tools: [slow] });
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", {}));
		await flush();
		socket.receive({ type: "cancel", id: "c1", reason: "host" });

		expect(reason).toBeInstanceOf(RelayCancelledError);
		expect((reason as RelayCancelledError).reason).toBe(RelayCancelReasonEnum.HOST);

		(release as (() => void) | null)?.();
		await flush();

		expect(sentOf(socket).map((frame) => frame.type)).toEqual(["hello"]);
	});

	test("aborts calls in flight when the socket drops", async () => {
		let aborted = false;

		const slow = tool({
			name: "say",
			description: "Show text.",
			input: { type: "object" },
			annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
			handler: async (_args, call) => {
				await new Promise<void>((resolve) => {
					call.signal.addEventListener("abort", () => {
						aborted = true;
						resolve();
					});
				});

				return "late";
			},
		});
		const { fake } = harnessOf({ tools: [slow] });
		const socket = fake.last();

		connect(socket);
		socket.receive(callFrameOf("c1", {}));
		await flush();
		socket.drop(1006);
		await flush();

		expect(aborted).toBe(true);
		expect(sentOf(socket).map((frame) => frame.type)).toEqual(["hello"]);
	});
});

describe("link commands", () => {
	test("pause, resume and rotate resolve on relay's answer and update the state", async () => {
		const { fake, app } = harnessOf();
		const socket = fake.last();

		connect(socket);

		const pausing = app.pause();
		const pause = lastSentOf(socket);

		expect(pause?.type).toBe("link-pause");

		socket.receive({ type: "link-state", id: (pause as { id: string }).id, paused: true });
		await pausing;

		expect(app.state.paused).toBe(true);

		const rotating = app.rotate();
		const rotate = lastSentOf(socket) as { id: string };

		socket.receive({ type: "link-rotated", id: rotate.id, mcpUrl: OTHER_MCP_URL });

		expect(await rotating).toBe(OTHER_MCP_URL);
		expect(app.state.mcpUrl).toBe(OTHER_MCP_URL);

		const resuming = app.resume();
		const resume = lastSentOf(socket) as { id: string };

		socket.receive({
			type: "error",
			id: resume.id,
			code: "rate-limited",
			message: "too many link commands",
		});

		await expect(resuming).rejects.toBeInstanceOf(RelayCommandError);
	});

	test("revoke resolves on link-revoked and the 4410 close ends the app", async () => {
		const { fake, app } = harnessOf();
		const socket = fake.last();

		connect(socket);

		const revoking = app.revoke();

		socket.receive({ type: "link-revoked" });
		await revoking;
		socket.drop(4410);

		expect(app.state.status).toBe(RelayStatusEnum.CLOSED);
	});

	test("refuses a command while the socket is down", async () => {
		const { app } = harnessOf();

		await expect(app.pause()).rejects.toBeInstanceOf(RelayNotConnectedError);
	});

	test("a command relay never answers rejects after 15 s, and a late answer still updates the state", async () => {
		const { fake, app, errors } = harnessOf();
		const socket = fake.last();

		connect(socket);

		const outcomes: unknown[] = [];
		const rotating = app.rotate().catch((error: unknown) => outcomes.push(error));
		const rotate = lastSentOf(socket) as { id: string };

		fake.advance(14_999);
		await flush();

		expect(outcomes).toEqual([]);

		fake.advance(1);
		await flush();

		expect(outcomes).toHaveLength(1);
		expect(outcomes[0]).toBeInstanceOf(RelayCommandTimeoutError);
		await rotating;

		socket.receive({ type: "link-rotated", id: rotate.id, mcpUrl: OTHER_MCP_URL });

		expect(app.state.mcpUrl).toBe(OTHER_MCP_URL);
		expect(errors).toEqual([]);
	});

	test("every kind of command times out", async () => {
		const { fake, app } = harnessOf();

		connect(fake.last());

		const settled = Promise.allSettled([
			app.pause(),
			app.resume(),
			app.rotate(),
			app.revoke(),
			app.startPairing(),
			app.revokeConnection(CONNECTION_ID),
			app.updateTools([say]),
		]);

		fake.advance(15_000);

		for (const outcome of await settled) {
			expect(outcome.status).toBe("rejected");
			expect((outcome as PromiseRejectedResult).reason).toBeInstanceOf(RelayCommandTimeoutError);
		}
	});

	test("a socket that closes rejects every pending command at once, and says the answer is missing", async () => {
		const { fake, app } = harnessOf();

		connect(fake.last());

		const settled = Promise.allSettled([app.rotate(), app.startPairing()]);

		fake.last().drop(1006);

		for (const outcome of await settled) {
			expect(outcome.status).toBe("rejected");

			const { reason } = outcome as PromiseRejectedResult;

			expect(reason).toBeInstanceOf(RelayNotConnectedError);
			expect((reason as Error).message).toBe("the connection to relay closed before it answered");
		}
	});

	test("a command rejects with an error code this version does not know", async () => {
		const { fake, app, errors } = harnessOf();
		const socket = fake.last();

		connect(socket);

		const pausing = app.pause().catch((error: unknown) => error);
		const pause = lastSentOf(socket) as { id: string };

		socket.receive({ type: "error", id: pause.id, code: "link-locked", message: "locked" });

		const error = await pausing;

		expect(error).toBeInstanceOf(RelayCommandError);
		expect((error as RelayCommandError).code).toBe("link-locked");
		expect(errors).toEqual([]);
	});

	test("a state change from the console reaches onState", () => {
		const { fake, app, states } = harnessOf();

		connect(fake.last());
		fake.last().receive({ type: "link-state", id: null, paused: true });

		expect(app.state.paused).toBe(true);
		expect(states.at(-1)?.paused).toBe(true);
	});

	test("an error frame that answers no command reaches onError", () => {
		const { fake, errors } = harnessOf();

		connect(fake.last());
		fake
			.last()
			.receive({
				type: "error",
				id: null,
				code: "invalid-message",
				message: "frame is not valid JSON",
			});

		expect(errors).toHaveLength(1);
		expect(errors[0]).toBeInstanceOf(RelayProtocolError);
		expect(errors[0]).toMatchObject({
			id: null,
			code: "invalid-message",
			message: "frame is not valid JSON",
		});
	});
});

const rejectionOf = async (promise: Promise<unknown>): Promise<unknown> => {
	try {
		await promise;
	} catch (error) {
		return error;
	}

	throw new Error("the promise did not reject");
};

const namedTool = (name: string, answer = name) => {
	return tool({
		name,
		description: "Answer with a word.",
		input: { type: "object" },
		annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
		handler: () => answer,
	});
};

const toolNamesOf = (frame: unknown): string[] => {
	return (frame as { tools: { name: string }[] }).tools.map((entry) => entry.name);
};

const updatesOf = (socket: FakeRelaySocket) => {
	return sentOf(socket).filter((frame) => frame.type === "tools-update") as {
		id: string;
		tools: { name: string }[];
	}[];
};

const acceptUpdate = (socket: FakeRelaySocket, index = -1) => {
	socket.receive({
		type: "tools-updated",
		id: updatesOf(socket).at(index)?.id,
		hash: "a".repeat(64),
	});
};

const refuseUpdate = (socket: FakeRelaySocket, index = -1) => {
	socket.receive({
		type: "error",
		id: updatesOf(socket).at(index)?.id,
		code: "invalid-message",
		message: "a schema is too deep",
	});
};

const answerOf = async (socket: FakeRelaySocket, id: string, toolName: string) => {
	socket.receive(callFrameOf(id, {}, toolName));
	await flush();

	const reply = lastSentOf(socket) as { content?: { text: string }[]; message?: string };

	return reply.content?.[0]?.text ?? reply.message;
};

const reopenedOf = (fake: FakeRelayRuntime) => {
	fake.last().drop(1006);
	fake.advance(30_000);
	fake.last().open();

	return fake.last();
};

describe("tool updates", () => {
	test("sends tools-update, resolves with the hash, and says hello with the new tools after a reconnect", async () => {
		const { fake, app } = harnessOf();
		const socket = fake.last();
		const shout = tool({
			name: "shout",
			description: "Show loud text.",
			input: { type: "object" },
			annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
			handler: () => "LOUD",
		});

		connect(socket);

		const updating = app.updateTools([say, shout]);
		const update = lastSentOf(socket) as { id: string; tools: { name: string }[] };

		expect(update.tools.map((entry) => entry.name)).toEqual(["say", "shout"]);

		socket.receive({ type: "tools-updated", id: update.id, hash: "a".repeat(64) });

		expect(await updating).toBe("a".repeat(64));

		socket.drop(1006);
		fake.advance(1000);
		fake.last().open();

		expect(lastSentOf(fake.last())).toMatchObject({
			type: "hello",
			tools: [{ name: "say" }, { name: "shout" }],
		});
	});

	test("sends a list changed between hello and ready once relay is ready", async () => {
		const { fake, app, errors } = harnessOf({ tools: [namedTool("old")] });
		const socket = fake.last();

		socket.open();

		expect(await app.updateTools([namedTool("new")])).toBeNull();

		socket.receive(readyFrameOf());

		expect(updatesOf(socket).map(toolNamesOf)).toEqual([["new"]]);

		acceptUpdate(socket);

		expect(await answerOf(socket, "c1", "new")).toBe("new");
		expect(toolNamesOf(sentOf(reopenedOf(fake))[0])).toEqual(["new"]);
		expect(errors).toEqual([]);
	});

	test("sends no update on ready when the list is the one hello carried", () => {
		const { fake } = harnessOf();

		connect(fake.last());
		connect(reopenedOf(fake));

		expect(updatesOf(fake.last())).toEqual([]);
	});

	test("a list changed while disconnected goes as an update, so relay can refuse it without ending the link", async () => {
		const { fake, app, errors } = harnessOf({ tools: [namedTool("old")] });

		connect(fake.last());
		fake.last().drop(1006);
		await app.updateTools([namedTool("bad")]);
		fake.advance(30_000);

		const socket = fake.last();

		socket.open();

		expect(toolNamesOf(sentOf(socket)[0])).toEqual(["old"]);

		socket.receive(readyFrameOf());

		expect(updatesOf(socket).map(toolNamesOf)).toEqual([["bad"]]);

		refuseUpdate(socket);
		await flush();

		expect(errors).toEqual([expect.any(RelayCommandError)]);
		expect(await answerOf(socket, "c1", "old")).toBe("old");
	});

	test("says on onError when relay never answers a list sent on ready", async () => {
		const { fake, app, errors } = harnessOf({ tools: [namedTool("old")] });

		fake.last().open();
		await app.updateTools([namedTool("new")]);
		fake.last().receive(readyFrameOf());
		fake.advance(15_000);
		await flush();

		expect(errors).toEqual([expect.any(RelayCommandTimeoutError)]);
	});

	test("goes back to the last accepted tools when relay refuses a list", async () => {
		const { fake, app } = harnessOf({ tools: [namedTool("old")] });
		const socket = fake.last();

		connect(socket);

		const first = app.updateTools([namedTool("kept", "first")]);

		acceptUpdate(socket);
		await first;

		const refused = rejectionOf(app.updateTools([namedTool("kept", "second"), namedTool("bad")]));

		refuseUpdate(socket);

		expect(await refused).toBeInstanceOf(RelayCommandError);
		expect(await answerOf(socket, "c1", "kept")).toBe("first");
		expect(toolNamesOf(sentOf(reopenedOf(fake))[0])).toEqual(["kept"]);
	});

	test("keeps a newer list when relay refuses an older one", async () => {
		const { fake, app } = harnessOf({ tools: [namedTool("old")] });
		const socket = fake.last();

		connect(socket);

		const refused = rejectionOf(app.updateTools([namedTool("bad")]));
		const accepted = app.updateTools([namedTool("new")]);

		refuseUpdate(socket, 0);
		acceptUpdate(socket, 1);

		expect(await refused).toBeInstanceOf(RelayCommandError);
		expect(await accepted).toBe("a".repeat(64));
		expect(await answerOf(socket, "c1", "new")).toBe("new");
		expect(toolNamesOf(sentOf(reopenedOf(fake))[0])).toEqual(["new"]);
	});

	test("goes back to a list still waiting when relay refuses a newer one first", async () => {
		const { fake, app } = harnessOf({ tools: [namedTool("old")] });
		const socket = fake.last();

		connect(socket);

		const accepted = app.updateTools([namedTool("first")]);
		const refused = rejectionOf(app.updateTools([namedTool("second")]));

		refuseUpdate(socket, 1);
		acceptUpdate(socket, 0);

		expect(await refused).toBeInstanceOf(RelayCommandError);
		expect(await accepted).toBe("a".repeat(64));
		expect(await answerOf(socket, "c1", "first")).toBe("first");
		expect(toolNamesOf(sentOf(reopenedOf(fake))[0])).toEqual(["first"]);
	});

	test("never goes back to an unanswered list older than the accepted one", async () => {
		const { fake, app } = harnessOf({ tools: [namedTool("old")] });
		const socket = fake.last();

		connect(socket);

		const unanswered = rejectionOf(app.updateTools([namedTool("first")]));
		const accepted = app.updateTools([namedTool("second")]);

		acceptUpdate(socket, 1);
		await accepted;

		const refused = rejectionOf(app.updateTools([namedTool("third")]));

		refuseUpdate(socket, 2);

		expect(await refused).toBeInstanceOf(RelayCommandError);
		expect(await answerOf(socket, "c1", "second")).toBe("second");

		app.close();
		await unanswered;
	});

	test("keeps a list relay did not answer in time, and follows a late answer", async () => {
		const { fake, app, errors } = harnessOf({ tools: [namedTool("old")] });
		const socket = fake.last();

		connect(socket);

		const updating = rejectionOf(app.updateTools([namedTool("new")]));

		fake.advance(15_000);

		expect(await updating).toBeInstanceOf(RelayCommandTimeoutError);
		expect(await answerOf(socket, "c1", "new")).toBe("new");

		refuseUpdate(socket);

		expect(errors).toEqual([expect.any(RelayProtocolError)]);
		expect(await answerOf(socket, "c2", "old")).toBe("old");
	});

	test("offers a list again when the socket closed before the answer, behind the accepted one", async () => {
		const { fake, app } = harnessOf({ tools: [namedTool("old")] });

		connect(fake.last());

		const updating = rejectionOf(app.updateTools([namedTool("new")]));
		const socket = reopenedOf(fake);

		expect(await updating).toBeInstanceOf(RelayNotConnectedError);
		expect(toolNamesOf(sentOf(socket)[0])).toEqual(["old"]);

		socket.receive(readyFrameOf());

		expect(updatesOf(socket).map(toolNamesOf)).toEqual([["new"]]);
	});

	test("a removed tool stops at once, before relay answers", async () => {
		const { fake, app } = harnessOf({ tools: [namedTool("old")] });

		connect(fake.last());

		const updating = rejectionOf(app.updateTools([namedTool("new")]));

		expect(await answerOf(fake.last(), "c1", "old")).toBe("the app has no tool named old");

		app.close();
		await updating;
	});
});

describe("closing", () => {
	test("close ends the socket, reports it once and never reconnects", () => {
		const { fake, app, closes } = harnessOf();
		const socket = fake.last();

		connect(socket);
		app.close();
		app.close();
		fake.advance(120_000);

		expect(socket.closedWith).toBe(1000);
		expect(closes).toEqual([{ code: 1000, reason: "closed by the app", reconnectInMs: null }]);
		expect(fake.sockets).toHaveLength(1);
		expect(app.state.status).toBe(RelayStatusEnum.CLOSED);
	});

	test("close inside onClose stops the reconnect", () => {
		const closes: (number | null)[] = [];
		const harness = harnessOf({
			onClose: (event) => {
				closes.push(event.reconnectInMs);
				harness.app.close();
			},
		});

		connect(harness.fake.last());
		harness.fake.last().drop(1006);
		harness.fake.advance(120_000);

		expect(harness.fake.sockets).toHaveLength(1);
		expect(closes).toEqual([1000, null]);
		expect(harness.states.at(-1)?.status).toBe(RelayStatusEnum.CLOSED);
		expect(harness.states.filter((state) => state.status !== RelayStatusEnum.READY)).toHaveLength(
			1,
		);
	});

	test("close inside onState stops the reconnect", () => {
		const harness = harnessOf({
			onState: (state) => {
				if (state.status === RelayStatusEnum.RECONNECTING) {
					harness.app.close();
				}
			},
		});

		connect(harness.fake.last());
		harness.fake.last().drop(1006);
		harness.fake.advance(120_000);

		expect(harness.fake.sockets).toHaveLength(1);
		expect(harness.app.state.status).toBe(RelayStatusEnum.CLOSED);
	});

	test("reconnects although onClose or onState throws", () => {
		const fail = () => {
			throw new Error("the page broke");
		};

		for (const overrides of [{ onClose: fail }, { onState: fail }]) {
			const { fake } = harnessOf(overrides);

			fake.last().open();
			expect(() => fake.last().drop(1006)).toThrow("the page broke");
			fake.advance(1000);

			expect(fake.sockets).toHaveLength(2);
		}
	});

	test("a throwing onClose hides neither the final state nor the error of a 4400", () => {
		const { fake, states, errors } = harnessOf({
			onClose: () => {
				throw new Error("the page broke");
			},
		});

		connect(fake.last());

		expect(() => fake.last().drop(4400, "bad hello")).toThrow("the page broke");
		expect(states.at(-1)?.status).toBe(RelayStatusEnum.CLOSED);
		expect(errors).toEqual([expect.any(RelayClosedError)]);
	});

	test("closes a silent socket although onClose throws", () => {
		const { fake } = harnessOf({
			onClose: () => {
				throw new Error("the page broke");
			},
		});
		const socket = fake.last();

		connect(socket);

		expect(() => fake.advance(90_000)).toThrow("the page broke");
		expect(socket.closedWith).toBe(1000);
	});
});

const PAIR_EXPIRES_AT = "2026-12-10T12:10:00.000Z";

const OTHER_PAIR_REQUEST_ID = "YmF6cXV4Zm9vYmFyMTIzNA";

const pairCodeFrameOf = (id: string | null) => {
	return {
		type: "pair-code",
		id,
		pairCode: PAIR_CODE,
		expiresAt: PAIR_EXPIRES_AT,
		pairUrl: APP_ADDRESS,
	};
};

const pairRequestFrameOf = (requestId = PAIR_REQUEST_ID) => {
	return {
		type: "pair-request",
		requestId,
		client: "claude",
		network: "different",
		expiresAt: PAIR_EXPIRES_AT,
	};
};

const CONNECTION: RelayAssistantConnection = {
	connectionId: CONNECTION_ID,
	client: RelayOAuthClientEnum.CLAUDE,
	createdAt: "2026-12-10T12:00:00.000Z",
	lastUsedAt: "2026-12-10T13:00:00.000Z",
};

const approvalsOf = (socket: FakeRelaySocket) => {
	return sentOf(socket)
		.filter((frame) => frame.type === "pair-approve")
		.map((frame) => ({ requestId: frame.requestId, allow: frame.allow }));
};

const startedPairing = async (harness: Harness) => {
	const socket = harness.fake.last();
	const starting = harness.app.startPairing();
	const start = lastSentOf(socket) as { type: string; id: string };

	socket.receive(pairCodeFrameOf(start.id));

	return { start, code: await starting };
};

describe("pairing", () => {
	test("startPairing sends pair-start and resolves with the code, its expiry and the app address", async () => {
		const codes: RelayPairCode[] = [];
		const harness = harnessOf({ onPairCode: (code) => codes.push(code) });

		connect(harness.fake.last());

		const { start, code } = await startedPairing(harness);
		const expected: RelayPairCode = {
			code: PAIR_CODE,
			expiresAt: PAIR_EXPIRES_AT,
			pairUrl: APP_ADDRESS,
		};

		expect(start.type).toBe("pair-start");
		expect(code).toEqual(expected);
		expect(codes).toEqual([expected]);
	});

	test("startPairing rejects with pairing-off when the project does not allow pairing", async () => {
		const { fake, app } = harnessOf();
		const socket = fake.last();

		connect(socket);

		const starting = app.startPairing();
		const start = lastSentOf(socket) as { id: string };

		socket.receive({
			type: "error",
			id: start.id,
			code: "pairing-off",
			message: "assistants cannot connect to this project with a code",
		});

		const error = await starting.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(RelayCommandError);
		expect((error as RelayCommandError).code).toBe(RelayFrameErrorCodeEnum.PAIRING_OFF);
	});

	test("startPairing refuses while the socket is down", async () => {
		const { app } = harnessOf();

		await expect(app.startPairing()).rejects.toBeInstanceOf(RelayNotConnectedError);
	});

	test("hands a request to onPairRequest and sends one answer however often the app answers", async () => {
		const requests: RelayPairRequest[] = [];
		const harness = harnessOf({ onPairRequest: (request) => requests.push(request) });
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		socket.receive(pairRequestFrameOf());

		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({
			requestId: PAIR_REQUEST_ID,
			client: RelayOAuthClientEnum.CLAUDE,
			network: RelayPairNetworkEnum.DIFFERENT,
			expiresAt: PAIR_EXPIRES_AT,
		});
		expect(approvalsOf(socket)).toEqual([]);

		requests[0]?.allow();
		requests[0]?.deny();
		requests[0]?.allow();

		expect(approvalsOf(socket)).toEqual([{ requestId: PAIR_REQUEST_ID, allow: true }]);
	});

	test("asks about an assistant and a network hint this version does not know", async () => {
		const requests: RelayPairRequest[] = [];
		const harness = harnessOf({ onPairRequest: (request) => requests.push(request) });
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		socket.receive({
			...pairRequestFrameOf(),
			client: "cursor",
			network: "nearby",
			ip: "203.0.113.7",
		});

		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({ client: "cursor", network: "nearby" });
		expect(requests[0]).not.toHaveProperty("ip");
	});

	test("deny sends a refusal", async () => {
		const harness = harnessOf({ onPairRequest: (request) => request.deny() });
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		socket.receive(pairRequestFrameOf());

		expect(approvalsOf(socket)).toEqual([{ requestId: PAIR_REQUEST_ID, allow: false }]);
	});

	test("denies a request by itself when no handler is set", async () => {
		const harness = harnessOf();
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		socket.receive(pairRequestFrameOf());

		expect(approvalsOf(socket)).toEqual([{ requestId: PAIR_REQUEST_ID, allow: false }]);
	});

	test("after stopPairing denies every request without asking, until pairing starts again", async () => {
		const requests: RelayPairRequest[] = [];
		const codes: RelayPairCode[] = [];
		const harness = harnessOf({
			onPairRequest: (request) => requests.push(request),
			onPairCode: (code) => codes.push(code),
		});
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		harness.app.stopPairing();
		socket.receive(pairCodeFrameOf(null));
		socket.receive(pairRequestFrameOf());

		expect(requests).toEqual([]);
		expect(codes).toHaveLength(1);
		expect(approvalsOf(socket)).toEqual([{ requestId: PAIR_REQUEST_ID, allow: false }]);

		await startedPairing(harness);
		socket.receive(pairRequestFrameOf(OTHER_PAIR_REQUEST_ID));

		expect(requests.map((request) => request.requestId)).toEqual([OTHER_PAIR_REQUEST_ID]);
	});

	test("stopPairing denies an open request, and a later allow does nothing", async () => {
		const requests: RelayPairRequest[] = [];
		const harness = harnessOf({ onPairRequest: (request) => requests.push(request) });
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		socket.receive(pairRequestFrameOf());
		harness.app.stopPairing();
		requests[0]?.allow();

		expect(approvalsOf(socket)).toEqual([{ requestId: PAIR_REQUEST_ID, allow: false }]);
	});

	test("stopPairing while the socket is down denies the request once relay sends it again", async () => {
		const requests: RelayPairRequest[] = [];
		const harness = harnessOf({ onPairRequest: (request) => requests.push(request) });

		connect(harness.fake.last());
		await startedPairing(harness);
		harness.fake.last().receive(pairRequestFrameOf());
		harness.fake.last().drop(1006);
		harness.app.stopPairing();
		harness.fake.advance(30_000);
		connect(harness.fake.last());
		harness.fake.last().receive(pairRequestFrameOf());

		expect(approvalsOf(harness.fake.last())).toEqual([
			{ requestId: PAIR_REQUEST_ID, allow: false },
		]);
	});

	test("stopPairing sends nothing for a request that expired, and it can no longer be allowed", async () => {
		const requests: RelayPairRequest[] = [];
		const harness = harnessOf({ onPairRequest: (request) => requests.push(request) });
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		socket.receive({ ...pairRequestFrameOf(), expiresAt: new Date(5000).toISOString() });
		harness.fake.advance(5000);
		harness.app.stopPairing();
		requests[0]?.allow();

		expect(approvalsOf(socket)).toEqual([]);
	});

	test("after a reconnect takes a code sent again with no id and never asks twice for one request", async () => {
		const requests: RelayPairRequest[] = [];
		const codes: RelayPairCode[] = [];
		const harness = harnessOf({
			onPairRequest: (request) => requests.push(request),
			onPairCode: (code) => codes.push(code),
		});
		const { fake } = harness;

		connect(fake.last());
		await startedPairing(harness);
		fake.last().receive(pairRequestFrameOf());
		fake.last().drop(1006);
		fake.advance(1000);
		connect(fake.last());
		fake.last().receive(pairCodeFrameOf(null));
		fake.last().receive(pairRequestFrameOf());

		expect(codes).toHaveLength(2);
		expect(codes[1]?.code).toBe(PAIR_CODE);
		expect(requests).toHaveLength(1);
		expect(approvalsOf(fake.last())).toEqual([]);

		requests[0]?.allow();

		expect(approvalsOf(fake.last())).toEqual([{ requestId: PAIR_REQUEST_ID, allow: true }]);
	});

	test("sends an answer given while the socket was down again when relay sends the request after the reconnect", async () => {
		const requests: RelayPairRequest[] = [];
		const harness = harnessOf({ onPairRequest: (request) => requests.push(request) });
		const { fake } = harness;

		connect(fake.last());
		await startedPairing(harness);
		fake.last().receive(pairRequestFrameOf());
		fake.last().drop(1006);
		requests[0]?.allow();
		fake.advance(1000);
		connect(fake.last());

		expect(approvalsOf(fake.last())).toEqual([]);

		fake.last().receive(pairRequestFrameOf());

		expect(requests).toHaveLength(1);
		expect(approvalsOf(fake.last())).toEqual([{ requestId: PAIR_REQUEST_ID, allow: true }]);
	});

	test("forgets a request an hour after it expired", () => {
		const requests: RelayPairRequest[] = [];
		const { fake } = harnessOf({ onPairRequest: (request) => requests.push(request) });
		const expiring = { ...pairRequestFrameOf(), expiresAt: "1970-01-01T00:10:00.000Z" };

		connect(fake.last());
		fake.last().receive(expiring);
		fake.advance(69 * 60_000);
		connect(fake.last());
		fake.last().receive(expiring);

		expect(requests).toHaveLength(1);

		fake.advance(2 * 60_000);
		connect(fake.last());
		fake.last().receive(expiring);

		expect(requests).toHaveLength(2);
	});

	test("asks about a request sent after a restart of the app, before it starts pairing", () => {
		const requests: RelayPairRequest[] = [];
		const { fake } = harnessOf({ onPairRequest: (request) => requests.push(request) });

		connect(fake.last());
		fake.last().receive(pairRequestFrameOf());

		expect(requests).toHaveLength(1);
	});

	test("an error answering an approval reaches onError", async () => {
		const harness = harnessOf({ onPairRequest: (request) => request.allow() });
		const socket = harness.fake.last();

		connect(socket);
		await startedPairing(harness);
		socket.receive(pairRequestFrameOf());

		const approval = lastSentOf(socket) as { id: string };

		socket.receive({
			type: "error",
			id: approval.id,
			code: "rate-limited",
			message: "too many link commands",
		});

		expect(harness.errors).toHaveLength(1);
		expect(harness.errors[0]).toBeInstanceOf(RelayProtocolError);
		expect(harness.errors[0]).toMatchObject({
			id: approval.id,
			code: RelayFrameErrorCodeEnum.RATE_LIMITED,
			message: "too many link commands",
		});
	});
});

describe("assistant connections", () => {
	test("each push reaches onConnections and listConnections returns the last one", () => {
		const pushes: RelayAssistantConnection[][] = [];
		const { fake, app } = harnessOf({ onConnections: (connections) => pushes.push(connections) });

		expect(app.listConnections()).toEqual([]);

		connect(fake.last());
		fake.last().receive({ type: "connections", id: null, items: [CONNECTION] });

		expect(pushes).toEqual([[CONNECTION]]);
		expect(app.listConnections()).toEqual([CONNECTION]);

		app.listConnections().pop();

		expect(app.listConnections()).toHaveLength(1);
	});

	test("an assistant this version does not know stays in the list with the others", () => {
		const { fake, app } = harnessOf();
		const other = { ...CONNECTION, client: "cursor", region: "eu" };

		connect(fake.last());
		fake.last().receive({ type: "connections", id: null, items: [CONNECTION, other] });

		expect(app.listConnections()).toEqual([CONNECTION, { ...CONNECTION, client: "cursor" }]);
	});

	test("revokeConnection sends connection-revoke and resolves on the list that answers it", async () => {
		const pushes: RelayAssistantConnection[][] = [];
		const { fake, app } = harnessOf({ onConnections: (connections) => pushes.push(connections) });
		const socket = fake.last();

		connect(socket);
		socket.receive({ type: "connections", id: null, items: [CONNECTION] });

		const revoking = app.revokeConnection(CONNECTION_ID);
		const revoke = lastSentOf(socket) as { type: string; id: string; connectionId: string };

		expect(revoke.type).toBe("connection-revoke");
		expect(revoke.connectionId).toBe(CONNECTION_ID);

		socket.receive({ type: "connections", id: revoke.id, items: [] });
		await revoking;

		expect(app.listConnections()).toEqual([]);
		expect(pushes.at(-1)).toEqual([]);
	});

	test("revokeConnection refuses an id that is not a UUID without sending anything", async () => {
		const { fake, app } = harnessOf();
		const socket = fake.last();

		connect(socket);

		const sent = socket.sent.length;

		await expect(app.revokeConnection("claude")).rejects.toBeInstanceOf(RelayCommandError);
		expect(socket.sent).toHaveLength(sent);
	});
});
