import { describe, expect, test } from "bun:test";

import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { RelayAppError, RelayPairRequest } from "../src/connection";
import { RelayOAuthClientEnum, RelayStatusEnum } from "../src/enums";
import { RelayClosedError, RelayNotConnectedError } from "../src/errors";
import type { RelayAssistantConnection } from "../src/frames";
import { relayTransportWith, type RelayTransportOptions } from "../src/transport";
import { createFakeRelayRuntime, type FakeRelaySocket } from "./fake-runtime";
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

const READY = {
	type: "ready",
	protocol: 1,
	linkId: LINK_ID,
	paused: false,
	mcpUrl: MCP_URL,
	limits: {
		callTimeoutSeconds: 110,
		resultMaxBytes: 131_072,
		toolsMax: 64,
		manifestMaxBytes: 65_536,
		inFlightMax: 8,
	},
};

const flush = async () => {
	for (let round = 0; round < 20; round += 1) {
		await Bun.sleep(0);
	}
};

const serverOf = () => {
	const server = new McpServer(
		{ name: "Notes", version: "1.2.0" },
		{ instructions: "Use echo to repeat text." },
	);

	server.registerTool(
		"echo",
		{
			description: "Repeat text.",
			inputSchema: z.object({ text: z.string() }),
			annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
		},
		async (args) => {
			return { content: [{ type: "text", text: args.text }] };
		},
	);

	return server;
};

const connectedOf = async (overrides: Partial<RelayTransportOptions> = {}) => {
	const fake = createFakeRelayRuntime();
	const server = serverOf();
	const errors: Error[] = [];
	let closed = false;
	const transport = relayTransportWith(
		{ linkToken: LINK_TOKEN, socketUrl: "wss://relay.test/relay/v1/socket", ...overrides },
		fake.runtime,
	);

	await server.connect(transport);
	transport.onerror = (error) => {
		errors.push(error);
	};

	const onclose = transport.onclose;

	transport.onclose = () => {
		closed = true;
		onclose?.();
	};
	await flush();

	return { fake, server, transport, errors, closed: () => closed };
};

describe("RelayTransport with an McpServer 2.x", () => {
	test("initializes the server, says hello with its tools and instructions, and answers a call through tools/call", async () => {
		const { fake, transport } = await connectedOf();
		const socket = fake.last();

		socket.open();

		const [hello] = sentOf(socket);

		expect(hello).toMatchObject({
			type: "hello",
			app: { name: "Notes", version: "1.2.0" },
			instructions: "Use echo to repeat text.",
			tools: [
				{
					name: "echo",
					description: "Repeat text.",
					inputSchema: { type: "object" },
					annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
				},
			],
		});

		socket.receive(READY);

		expect(transport.state.status).toBe(RelayStatusEnum.READY);

		socket.receive({
			type: "call",
			id: "c1",
			tool: "echo",
			arguments: { text: "hi" },
			deadline: "2026-12-10T12:01:50.000Z",
			host: null,
		});
		await flush();

		expect(sentOf(socket).at(-1)).toEqual({
			type: "result",
			id: "c1",
			content: [{ type: "text", text: "hi" }],
		});
	});

	test("fills missing tool hints with the MCP defaults", async () => {
		const fake = createFakeRelayRuntime();
		const server = new McpServer({ name: "Bare", version: "1" });

		server.registerTool("wipe", { description: "Wipe everything." }, async () => {
			return { content: [] };
		});
		await server.connect(relayTransportWith({ linkToken: LINK_TOKEN }, fake.runtime));
		await flush();
		fake.last().open();

		expect(sentOf(fake.last())[0]).toMatchObject({
			type: "hello",
			tools: [
				{
					name: "wipe",
					annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
				},
			],
		});
	});

	test("sends tools-update when the server's tool list changes", async () => {
		const { fake, server } = await connectedOf();
		const socket = fake.last();

		socket.open();
		socket.receive(READY);
		server.registerTool(
			"shout",
			{
				description: "Repeat text loudly.",
				annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
			},
			async () => {
				return { content: [] };
			},
		);
		await flush();

		const update = sentOf(socket).at(-1);

		expect(update?.type).toBe("tools-update");
		expect(update).toMatchObject({ tools: [{ name: "echo" }, { name: "shout" }] });
	});

	test("answers a request from the server to the host with method not found", async () => {
		const { fake, server } = await connectedOf();

		fake.last().open();
		fake.last().receive(READY);

		await expect(server.server.listRoots()).rejects.toThrow("relay carries tools only");
	});

	test("reports a final close to onerror and closes the server's transport", async () => {
		const { fake, errors, closed } = await connectedOf();

		fake.last().open();
		fake.last().receive(READY);
		fake.last().drop(4410, "revoked");

		expect(errors).toHaveLength(1);
		expect(errors[0]).toBeInstanceOf(RelayClosedError);
		expect((errors[0] as RelayClosedError).closeCode).toBe(4410);
		expect(closed()).toBe(true);
	});
});

describe("RelayTransport closing", () => {
	test("close inside onClose or onState stops the reconnect", async () => {
		for (const event of ["onClose", "onState"] as const) {
			const harness = await connectedOf({
				[event]: () => {
					if (harness.transport.state.status === RelayStatusEnum.RECONNECTING) {
						void harness.transport.close();
					}
				},
			});

			harness.fake.last().open();
			harness.fake.last().receive(READY);
			harness.fake.last().drop(1006);
			harness.fake.advance(120_000);

			expect(harness.fake.sockets).toHaveLength(1);
			expect(harness.closed()).toBe(true);
			expect(harness.errors).toEqual([]);
		}
	});

	test("reconnects, and still ends the server on a final close, although onClose throws", async () => {
		const { fake, errors, closed } = await connectedOf({
			onClose: () => {
				throw new Error("the page broke");
			},
		});

		expect(() => fake.last().drop(1006)).toThrow("the page broke");
		fake.advance(1000);

		expect(fake.sockets).toHaveLength(2);
		expect(() => fake.last().drop(4410, "revoked")).toThrow("the page broke");
		expect(errors).toEqual([expect.any(RelayClosedError)]);
		expect(closed()).toBe(true);
	});
});

describe("RelayTransport errors", () => {
	test("the server answers a thrown error with its message, and onError never hears of it", async () => {
		const reported: RelayAppError[] = [];
		const { fake, server } = await connectedOf({ onError: (error) => reported.push(error) });

		server.registerTool("boom", { description: "Fail.", inputSchema: z.object({}) }, async () => {
			throw new Error("database password");
		});
		fake.last().open();
		fake.last().receive(READY);
		fake
			.last()
			.receive({
				type: "call",
				id: "c1",
				tool: "boom",
				arguments: {},
				deadline: "2026-12-10T12:01:50.000Z",
				host: null,
			});
		await flush();

		expect(sentOf(fake.last())).toContainEqual({
			type: "result",
			id: "c1",
			content: [{ type: "text", text: "database password" }],
			isError: true,
		});
		expect(reported).toEqual([]);
	});

	test("a 4400 close reaches both the server's onerror and onError", async () => {
		const reported: RelayAppError[] = [];
		const { fake, errors } = await connectedOf({ onError: (error) => reported.push(error) });

		fake.last().open();
		fake.last().drop(4400, "tools refused");

		for (const [error] of [errors, reported]) {
			expect(error).toBeInstanceOf(RelayClosedError);
			expect((error as RelayClosedError).closeCode).toBe(4400);
		}
	});

	test("a call relay cancelled is not reported as a failure", async () => {
		const reported: RelayAppError[] = [];
		const fake = createFakeRelayRuntime();
		const server = new McpServer({ name: "Slow", version: "1" });

		server.registerTool("wait", { description: "Never answers." }, async () => {
			return await new Promise<never>(() => {});
		});
		await server.connect(
			relayTransportWith(
				{ linkToken: LINK_TOKEN, onError: (error) => reported.push(error) },
				fake.runtime,
			),
		);
		await flush();
		fake.last().open();
		fake.last().receive(READY);
		fake
			.last()
			.receive({
				type: "call",
				id: "c1",
				tool: "wait",
				arguments: {},
				deadline: "2026-12-10T12:01:50.000Z",
				host: null,
			});
		await flush();
		fake.last().receive({ type: "cancel", id: "c1", reason: "host" });
		await flush();

		expect(reported).toEqual([]);
		expect(sentOf(fake.last()).map((frame) => frame.type)).toEqual(["hello"]);
	});
});

const PAIR_EXPIRES_AT = "2026-12-10T12:10:00.000Z";

const PAIR_REQUEST = {
	type: "pair-request",
	requestId: PAIR_REQUEST_ID,
	client: "claude-code",
	network: "same",
	expiresAt: PAIR_EXPIRES_AT,
};

const CONNECTION: RelayAssistantConnection = {
	connectionId: CONNECTION_ID,
	client: RelayOAuthClientEnum.CLAUDE_CODE,
	createdAt: "2026-12-10T12:00:00.000Z",
	lastUsedAt: "2026-12-10T12:00:00.000Z",
};

const approvalsOf = (socket: FakeRelaySocket) => {
	return sentOf(socket)
		.filter((frame) => frame.type === "pair-approve")
		.map((frame) => frame.allow);
};

describe("RelayTransport pairing", () => {
	test("starts pairing, asks onPairRequest, lists and revokes assistant connections", async () => {
		const requests: RelayPairRequest[] = [];
		const pushes: RelayAssistantConnection[][] = [];
		const { fake, transport } = await connectedOf({
			onPairRequest: (request) => requests.push(request),
			onConnections: (connections) => pushes.push(connections),
		});
		const socket = fake.last();

		expect(transport.listConnections()).toEqual([]);
		await expect(transport.startPairing()).rejects.toBeInstanceOf(RelayNotConnectedError);

		socket.open();
		socket.receive(READY);

		const starting = transport.startPairing();
		const start = sentOf(socket).at(-1) as { type: string; id: string };

		expect(start.type).toBe("pair-start");

		socket.receive({
			type: "pair-code",
			id: start.id,
			pairCode: PAIR_CODE,
			expiresAt: PAIR_EXPIRES_AT,
			pairUrl: APP_ADDRESS,
		});

		expect(await starting).toEqual({
			code: PAIR_CODE,
			expiresAt: PAIR_EXPIRES_AT,
			pairUrl: APP_ADDRESS,
		});

		socket.receive(PAIR_REQUEST);
		requests[0]?.allow();

		expect(approvalsOf(socket)).toEqual([true]);

		socket.receive({ type: "connections", id: null, items: [CONNECTION] });

		expect(transport.listConnections()).toEqual([CONNECTION]);

		const revoking = transport.revokeConnection(CONNECTION_ID);
		const revoke = sentOf(socket).at(-1) as { id: string };

		socket.receive({ type: "connections", id: revoke.id, items: [] });
		await revoking;

		expect(transport.listConnections()).toEqual([]);
		expect(pushes).toEqual([[CONNECTION], []]);
	});

	test("denies a request by itself when no handler is set", async () => {
		const { fake } = await connectedOf();
		const socket = fake.last();

		socket.open();
		socket.receive(READY);
		socket.receive(PAIR_REQUEST);

		expect(approvalsOf(socket)).toEqual([false]);
	});

	test("keeps a stop asked for before the server finished starting", async () => {
		const requests: RelayPairRequest[] = [];
		const fake = createFakeRelayRuntime();
		const transport = relayTransportWith(
			{ linkToken: LINK_TOKEN, onPairRequest: (request) => requests.push(request) },
			fake.runtime,
		);

		await serverOf().connect(transport);
		transport.stopPairing();
		await flush();

		const socket = fake.last();

		socket.open();
		socket.receive(READY);
		socket.receive(PAIR_REQUEST);

		expect(requests).toEqual([]);
		expect(approvalsOf(socket)).toEqual([false]);
	});
});
