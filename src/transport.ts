import {
	createRelayConnection,
	type RelayCall,
	type RelayConnection,
	type RelayEvents,
	type RelayLinkControls,
	type RelayPairingControls,
	type RelayState,
	type RelayToolResult,
} from "./connection";
import { RelayStatusEnum } from "./enums";
import { RelayClosedError, RelayNotConnectedError } from "./errors";
import type { RelayAppInfo, RelayContent, RelayObjectSchema, RelayTool } from "./frames";
import { jsonObjectOf } from "./json";
import { RELAY_SOCKET_URL } from "./limits";
import { RELAY_DEFAULT_RUNTIME, type RelayRuntime } from "./runtime";

export interface RelayRpcMessage {
	jsonrpc: "2.0";
	id?: string | number | undefined;
	method?: string | undefined;
	params?: unknown;
	result?: unknown;
	error?: unknown;
}

export interface RelaySendOptions {
	relatedRequestId?: string | number | undefined;
}

export interface RelayMessageExtra {
	authInfo?: unknown;
}

export interface RelayTransportShape {
	/** Called by the server. */
	start(): Promise<void>;
	/** Called by the server. */
	send(message: RelayRpcMessage, options?: RelaySendOptions): Promise<void>;
	/** Close the socket and stop reconnecting. The link stays. */
	close(): Promise<void>;
	/** Set by the server. */
	onclose?: () => void;
	/** Set by the server. A close the client does not reconnect after arrives as a `RelayClosedError`. */
	onerror?: (error: Error) => void;
	/** Set by the server. */
	onmessage?: (message: RelayRpcMessage, extra?: RelayMessageExtra) => void;
	/** Unset: a transport serves one link. */
	sessionId?: string;
	/** Unset: Relay speaks to the assistant. */
	setProtocolVersion?: (version: string) => void;
}

/** A transport for `McpServer.connect`, with the controls and events of an app. */
export interface RelayTransport
	extends RelayTransportShape, RelayLinkControls, RelayPairingControls {
	/** The connection right now. */
	readonly state: RelayState;
}

/**
 * What `createRelayTransport` takes. `onError` never gets an error a tool throws: `McpServer` catches it first
 * and sends its message to the assistant.
 */
export interface RelayTransportOptions extends RelayEvents {
	/** The link token from `createLink`. */
	linkToken: string;
	/**
	 * The `socketUrl` from `createLink`.
	 * @default "wss://api.mbalawi.com/relay/v1/socket"
	 */
	socketUrl?: string;
	/** The app's name and version. They come from the server unless given. */
	app?: RelayAppInfo;
	/** Guidance for the assistant. It comes from the server unless given. */
	instructions?: string;
}

const MCP_PROTOCOL_VERSION = "2025-06-18";

const METHOD_NOT_FOUND = -32_601;

const REQUEST_CANCELLED = -32_800;

const TOOLS_CHANGED = "notifications/tools/list_changed";

const CLIENT_INFO = { name: "mbalawi-relay", version: "1" };

const booleanOf = (value: unknown, fallback: boolean): boolean => {
	return typeof value === "boolean" ? value : fallback;
};

const relayToolOf = (value: unknown): RelayTool | null => {
	const entry = jsonObjectOf(value);

	if (entry === null || typeof entry.name !== "string") {
		return null;
	}

	const inputSchema = jsonObjectOf(entry.inputSchema) ?? { type: "object" };
	const outputSchema = jsonObjectOf(entry.outputSchema);
	const annotations = jsonObjectOf(entry.annotations) ?? {};

	const relayTool: RelayTool = {
		name: entry.name,
		description: typeof entry.description === "string" ? entry.description : "",
		inputSchema: inputSchema as RelayObjectSchema,
		annotations: {
			readOnlyHint: booleanOf(annotations.readOnlyHint, false),
			destructiveHint: booleanOf(annotations.destructiveHint, true),
			openWorldHint: booleanOf(annotations.openWorldHint, true),
		},
	};

	if (typeof entry.title === "string") {
		relayTool.title = entry.title;
	}

	if (outputSchema !== null) {
		relayTool.outputSchema = outputSchema as RelayObjectSchema;
	}

	if (typeof annotations.idempotentHint === "boolean") {
		relayTool.annotations.idempotentHint = annotations.idempotentHint;
	}

	return relayTool;
};

const rpcErrorTextOf = (error: unknown): string => {
	const message = jsonObjectOf(error)?.message;

	return typeof message === "string" ? message : "the server answered with an error";
};

const toolResultOf = (result: unknown): RelayToolResult => {
	const body = jsonObjectOf(result) ?? {};
	const content = Array.isArray(body.content) ? (body.content as RelayContent[]) : [];
	const structuredContent = jsonObjectOf(body.structuredContent);
	const toolResult: RelayToolResult = { content };

	if (structuredContent !== null) {
		toolResult.structuredContent = structuredContent;
	}

	if (typeof body.isError === "boolean") {
		toolResult.isError = body.isError;
	}

	return toolResult;
};

export const relayTransportWith = (
	options: RelayTransportOptions,
	runtime: RelayRuntime,
): RelayTransport => {
	const waiting = new Map<string, (message: RelayRpcMessage) => void>();
	let connection: RelayConnection | null = null;
	let instructions: string | null = options.instructions ?? null;
	let started = false;
	let closed = false;
	let pairingStopped = false;
	let requestCount = 0;

	const settle = (id: string, message: RelayRpcMessage) => {
		const resolve = waiting.get(id);

		waiting.delete(id);
		resolve?.(message);
	};

	const deliver = (message: RelayRpcMessage) => {
		transport.onmessage?.(message);
	};

	const request = async (method: string, params: unknown, signal: AbortSignal | null) => {
		requestCount += 1;

		const id = `relay-${requestCount}`;
		const reply = new Promise<RelayRpcMessage>((resolve) => {
			waiting.set(id, resolve);
		});

		const cancel = () => {
			settle(id, {
				jsonrpc: "2.0",
				id,
				error: { code: REQUEST_CANCELLED, message: "the call was cancelled" },
			});
			deliver({
				jsonrpc: "2.0",
				method: "notifications/cancelled",
				params: { requestId: id, reason: "relay cancelled the call" },
			});
		};

		signal?.addEventListener("abort", cancel, { once: true });
		deliver({ jsonrpc: "2.0", id, method, params });

		try {
			return await reply;
		} finally {
			signal?.removeEventListener("abort", cancel);
		}
	};

	const toolsOf = async (): Promise<RelayTool[]> => {
		const tools: RelayTool[] = [];
		let cursor: string | null = null;

		do {
			const reply = await request("tools/list", cursor === null ? {} : { cursor }, null);

			if (reply.error !== undefined) {
				throw new Error(`tools/list failed: ${rpcErrorTextOf(reply.error)}`);
			}

			const body = jsonObjectOf(reply.result) ?? {};
			const listed = Array.isArray(body.tools) ? body.tools : [];

			for (const entry of listed) {
				const relayTool = relayToolOf(entry);

				if (relayTool !== null) {
					tools.push(relayTool);
				}
			}

			cursor = typeof body.nextCursor === "string" ? body.nextCursor : null;
		} while (cursor !== null);

		return tools;
	};

	const fail = (error: Error) => {
		transport.onerror?.(error);
		void transport.close();
	};

	const callTool = async (call: RelayCall): Promise<RelayToolResult> => {
		const reply = await request(
			"tools/call",
			{ name: call.tool, arguments: call.arguments },
			call.signal,
		);

		if (reply.error !== undefined) {
			throw new Error(rpcErrorTextOf(reply.error));
		}

		return toolResultOf(reply.result);
	};

	const refreshTools = async () => {
		if (connection === null) {
			return;
		}

		try {
			await connection.updateTools(await toolsOf(), instructions);
		} catch (error) {
			if (error instanceof RelayNotConnectedError) {
				return;
			}

			transport.onerror?.(error instanceof Error ? error : new Error("could not update the tools"));
		}
	};

	const boot = async () => {
		await Promise.resolve();

		const init = await request(
			"initialize",
			{ protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
			null,
		);

		if (init.error !== undefined) {
			throw new Error(`initialize failed: ${rpcErrorTextOf(init.error)}`);
		}

		const result = jsonObjectOf(init.result) ?? {};
		const serverInfo = jsonObjectOf(result.serverInfo) ?? {};

		deliver({ jsonrpc: "2.0", method: "notifications/initialized" });

		if (instructions === null && typeof result.instructions === "string") {
			instructions = result.instructions;
		}

		const app = options.app ?? {
			name: typeof serverInfo.name === "string" ? serverInfo.name : "app",
			version: typeof serverInfo.version === "string" ? serverInfo.version : "0.0.0",
		};
		const tools = await toolsOf();

		if (closed) {
			return;
		}

		connection = createRelayConnection({
			linkToken: options.linkToken,
			socketUrl: options.socketUrl ?? RELAY_SOCKET_URL,
			manifest: { app, instructions, tools },
			run: callTool,
			runtime,
			onReady: options.onReady,
			onState: options.onState,
			onError: options.onError,
			onPairCode: options.onPairCode,
			onPairRequest: options.onPairRequest,
			onConnections: options.onConnections,
			onClose: (event) => {
				try {
					options.onClose?.(event);
				} finally {
					if (event.reconnectInMs === null && !closed) {
						fail(new RelayClosedError(event.code, event.reason));
					}
				}
			},
		});

		if (pairingStopped) {
			connection.stopPairing();
		}
	};

	const answerServerRequest = (message: RelayRpcMessage) => {
		deliver({
			jsonrpc: "2.0",
			id: message.id,
			error: { code: METHOD_NOT_FOUND, message: "relay carries tools only" },
		});
	};

	const controlsOf = (): RelayConnection => {
		if (connection === null) {
			throw new RelayNotConnectedError();
		}

		return connection;
	};

	const transport: RelayTransport = {
		get state() {
			return (
				connection?.state() ?? {
					status: closed ? RelayStatusEnum.CLOSED : RelayStatusEnum.CONNECTING,
					linkId: null,
					paused: false,
					mcpUrl: null,
					limits: null,
					closeCode: null,
				}
			);
		},
		start: async () => {
			if (started) {
				throw new Error("relay transport already started");
			}

			started = true;

			void (async () => {
				try {
					await boot();
				} catch (error) {
					fail(error instanceof Error ? error : new Error("could not start the relay transport"));
				}
			})();
		},
		send: async (message) => {
			if (closed) {
				throw new Error("relay transport closed");
			}

			if (message.method === undefined && message.id !== undefined) {
				settle(String(message.id), message);

				return;
			}

			if (message.id !== undefined) {
				queueMicrotask(() => answerServerRequest(message));

				return;
			}

			if (message.method === TOOLS_CHANGED) {
				void refreshTools();
			}
		},
		close: async () => {
			if (closed) {
				return;
			}

			closed = true;
			connection?.close();

			for (const id of [...waiting.keys()]) {
				settle(id, {
					jsonrpc: "2.0",
					id,
					error: { code: REQUEST_CANCELLED, message: "the relay transport closed" },
				});
			}

			transport.onclose?.();
		},
		pause: async () => await controlsOf().pause(),
		resume: async () => await controlsOf().resume(),
		rotate: async () => await controlsOf().rotate(),
		revoke: async () => await controlsOf().revoke(),
		startPairing: async () => await controlsOf().startPairing(),
		stopPairing: () => {
			pairingStopped = true;
			connection?.stopPairing();
		},
		listConnections: () => connection?.listConnections() ?? [],
		revokeConnection: async (connectionId) => await controlsOf().revokeConnection(connectionId),
	};

	return transport;
};

/** Connect an `McpServer` to Relay: `await server.connect(createRelayTransport({ linkToken }))`. */
export const createRelayTransport = (options: RelayTransportOptions): RelayTransport => {
	return relayTransportWith(options, RELAY_DEFAULT_RUNTIME);
};
