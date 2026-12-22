import {
	RELAY_FINAL_CLOSE_CODES,
	RelayAppFrameTypeEnum,
	RelayCloseCodeEnum,
	RelayFrameErrorCodeEnum,
	type RelayOAuthClient,
	type RelayPairNetwork,
	RelayServerFrameTypeEnum,
	RelayStatusEnum,
} from "./enums";
import {
	RelayCancelledError,
	RelayClosedError,
	RelayCommandError,
	RelayCommandTimeoutError,
	RelayHandlerError,
	RelayNotConnectedError,
	RelayProtocolError,
	RelayToolError,
} from "./errors";
import {
	appFrameTextOf,
	RELAY_CONNECTION_ID_PATTERN,
	type RelayAppFrame,
	type RelayAssistantConnection,
	type RelayCallFrame,
	type RelayCallHost,
	type RelayContent,
	type RelayJsonObject,
	type RelayPairRequestFrame,
	type RelayReadyLimits,
	type RelayServerFrame,
	type RelayTool,
	serverFrameOf,
} from "./frames";
import { RELAY_CLIENT_LIMITS } from "./limits";
import { assertManifest, byteLengthOf, type RelayManifest } from "./manifest";
import type { RelayRuntime, RelaySocket } from "./runtime";

/** The connection as the app sees it. */
export interface RelayState {
	/** Where the connection stands. */
	status: RelayStatusEnum;
	/** The link's id, or `null` before Relay first accepts the socket. */
	linkId: string | null;
	/** Whether calls are paused. */
	paused: boolean;
	/** The person's private MCP address, or `null` before Relay first accepts the socket. */
	mcpUrl: string | null;
	/** The limits of this link, or `null` before Relay first accepts the socket. */
	limits: RelayReadyLimits | null;
	/** The code of the last close, or `null` while connected. */
	closeCode: number | null;
}

/** What `onClose` gets. */
export interface RelayCloseEvent {
	/** The close code. `RelayCloseCodeEnum` names the ones Relay sends. */
	code: number;
	/** Relay's reason, or an empty string. */
	reason: string;
	/** How long until the client opens another socket, or `null` when it stopped for good. */
	reconnectInMs: number | null;
}

/**
 * What `onError` gets: a message Relay refused, a handler that threw, a close with 4400, or a tool list sent on
 * connect that Relay refused or never answered. Tell them apart with `instanceof`.
 */
export type RelayAppError =
	| RelayProtocolError
	| RelayHandlerError
	| RelayClosedError
	| RelayCommandError
	| RelayCommandTimeoutError;

/** One call from an assistant. */
export interface RelayCall {
	/** The call's id on this socket. */
	id: string;
	/** The tool's name. */
	tool: string;
	/** The arguments as the assistant sent them. */
	arguments: RelayJsonObject;
	/** When Relay gives up on the call, as an ISO time. */
	deadline: string;
	/** The assistant behind the call, or `null` when it did not say. */
	host: RelayCallHost | null;
	/** Aborts when the assistant cancels, the call times out, or the socket closes. Its reason is a `RelayCancelledError`. */
	signal: AbortSignal;
}

/** What the assistant gets back. */
export interface RelayToolResult {
	/** The items of the answer. */
	content: RelayContent[];
	/** The answer as data. A tool with an `output` schema must return it. */
	structuredContent?: RelayJsonObject;
	/** The call failed; `content` says why. */
	isError?: boolean;
}

/** A code that lets one assistant connect. */
export interface RelayPairCode {
	/** The code the person types, as `XXXXX-XXXXX`. It works once. */
	code: string;
	/** When the code expires, as an ISO time. */
	expiresAt: string;
	/** The app's address, which the person adds to the assistant. */
	pairUrl: string;
}

/** An assistant asking to connect. Nothing is allowed until the app answers. */
export interface RelayPairRequest {
	/** The request's id. */
	requestId: string;
	/** Which assistant is asking. */
	client: RelayOAuthClient;
	/** Where the code was typed. Show a caution when it is `different`; never present `same` as proof of safety. */
	network: RelayPairNetwork;
	/** When Relay gives up on an answer, as an ISO time. */
	expiresAt: string;
	/** Let the assistant in. Only the first answer counts. */
	allow: () => void;
	/** Refuse it. Only the first answer counts. */
	deny: () => void;
}

export interface RelayEvents {
	/** Runs each time Relay accepts the socket, after every reconnect too. */
	onReady?: (state: RelayState) => void;
	/** Runs on every change: ready, paused, resumed, a new address, reconnecting, closed. */
	onState?: (state: RelayState) => void;
	/** Runs when the socket closes. */
	onClose?: (event: RelayCloseEvent) => void;
	/** Runs when something fails that no returned promise reports. */
	onError?: (error: RelayAppError) => void;
	/** Runs when a code is live: after `startPairing`, and again after a reconnect. */
	onPairCode?: (code: RelayPairCode) => void;
	/** Runs when an assistant asks to connect. Without it, every request is denied. */
	onPairRequest?: (request: RelayPairRequest) => void;
	/** Runs when an assistant connects or is removed, with the whole list. */
	onConnections?: (connections: RelayAssistantConnection[]) => void;
}

export interface RelayConnectionOptions extends RelayEvents {
	linkToken: string;
	socketUrl: string;
	manifest: RelayManifest;
	run: (call: RelayCall, tools: RelayTool[]) => Promise<RelayToolResult>;
	runtime: RelayRuntime;
}

export interface RelayLinkControls {
	/** Stop calls on this link. Assistants stay connected and are told the app is paused. */
	pause: () => Promise<void>;
	/** Take calls again. */
	resume: () => Promise<void>;
	/** Give the link a new MCP address and resolve to it. The old address stops working. */
	rotate: () => Promise<string>;
	/** End the link for good. */
	revoke: () => Promise<void>;
}

export interface RelayPairingControls {
	/** Ask Relay for a code. A new code replaces the last one. Rejects with `pairing-off` when the project does not allow it. */
	startPairing: () => Promise<RelayPairCode>;
	/** Deny the open requests, and every new one until the next `startPairing`. Local: the code stays valid on Relay until it expires. */
	stopPairing: () => void;
	/** The assistants connected with a code, from the last list Relay sent. */
	listConnections: () => RelayAssistantConnection[];
	/** Remove one assistant. The others and the private address keep working. */
	revokeConnection: (connectionId: string) => Promise<void>;
}

export interface RelayConnection extends RelayLinkControls, RelayPairingControls {
	state: () => RelayState;
	updateTools: (tools: RelayTool[], instructions?: string | null) => Promise<string | null>;
	close: () => void;
}

interface PendingCommand {
	type: RelayAppFrameTypeEnum;
	resolve: (frame: RelayServerFrame) => void;
	reject: (error: Error) => void;
}

type RelayLinkCommandType =
	| RelayAppFrameTypeEnum.LINK_ROTATE
	| RelayAppFrameTypeEnum.LINK_PAUSE
	| RelayAppFrameTypeEnum.LINK_RESUME
	| RelayAppFrameTypeEnum.LINK_REVOKE;

interface PairRequestEntry {
	expiresAt: number;
	verdict: boolean | null;
	decide: (allow: boolean) => void;
}

interface GoingAway {
	at: number;
	retryAfterMs: number;
}

const ABNORMAL_CLOSE = 1006;

const SECOND_MS = 1000;

const CLOSED_BY_APP = "closed by the app";

const PAIR_REQUEST_FORGET_MS = 60 * 60 * SECOND_MS;

export const TOOL_FAILED_MESSAGE = "the tool failed";

const truncatedOf = (text: string, max: number): string => {
	return text.length > max ? text.slice(0, max) : text;
};

const errorFrameOf = (id: string, message: string): RelayAppFrame => {
	return {
		type: RelayAppFrameTypeEnum.ERROR,
		id,
		message: truncatedOf(message, RELAY_CLIENT_LIMITS.errorMessageMaxChars),
	};
};

const resultFrameOf = (id: string, result: RelayToolResult, maxBytes: number): RelayAppFrame => {
	const frame: RelayAppFrame = { type: RelayAppFrameTypeEnum.RESULT, id, content: result.content };

	if (result.structuredContent !== undefined) {
		frame.structuredContent = result.structuredContent;
	}

	if (result.isError !== undefined) {
		frame.isError = result.isError;
	}

	const bytes = byteLengthOf(frame);

	if (bytes > maxBytes) {
		return errorFrameOf(id, `the result is ${bytes} bytes, over the limit of ${maxBytes} bytes`);
	}

	return frame;
};

export const createRelayConnection = (options: RelayConnectionOptions): RelayConnection => {
	const { runtime } = options;

	const calls = new Map<string, AbortController>();
	const pending = new Map<string, PendingCommand>();
	const pairRequests = new Map<string, PairRequestEntry>();
	const updates = new Map<string, RelayManifest>();
	let manifest = assertManifest(options.manifest);
	let offered = manifest;
	let accepted: RelayManifest | null = null;
	let status = RelayStatusEnum.CONNECTING;
	let linkId: string | null = null;
	let paused = false;
	let mcpUrl: string | null = null;
	let limits: RelayReadyLimits | null = null;
	let closeCode: number | null = null;
	let socket: RelaySocket | null = null;
	let closed = false;
	let attempt = 0;
	let commandCount = 0;
	let goingAway: GoingAway | null = null;
	let retryWindowEndsAt: number | null = null;
	let stopReconnect: (() => void) | null = null;
	let stopPing: (() => void) | null = null;
	let stopIdle: (() => void) | null = null;
	let pairingStopped = false;
	let connections: RelayAssistantConnection[] = [];

	const stateOf = (): RelayState => {
		return { status, linkId, paused, mcpUrl, limits, closeCode };
	};

	const emitState = () => {
		options.onState?.(stateOf());
	};

	const send = (frame: RelayAppFrame) => {
		socket?.send(appFrameTextOf(frame));
	};

	/**
	 * Relay ends a link for good when it refuses the hello, so a hello carries the list Relay last accepted. A
	 * list it has not answered for goes after ready, where a refusal is only an error.
	 */
	const helloOf = (): RelayAppFrame => {
		offered = accepted ?? manifest;

		const hello: RelayAppFrame = {
			type: RelayAppFrameTypeEnum.HELLO,
			protocol: RELAY_CLIENT_LIMITS.protocol,
			token: options.linkToken,
			app: offered.app,
			tools: offered.tools,
		};

		if (offered.instructions !== null) {
			hello.instructions = offered.instructions;
		}

		return hello;
	};

	const stopTimers = () => {
		stopPing?.();
		stopIdle?.();
		stopPing = null;
		stopIdle = null;
	};

	const settleAll = () => {
		for (const controller of calls.values()) {
			controller.abort(new RelayCancelledError(null));
		}

		calls.clear();

		for (const command of pending.values()) {
			command.reject(
				new RelayNotConnectedError("the connection to relay closed before it answered"),
			);
		}

		pending.clear();
		updates.clear();
	};

	const reconnectDelayOf = (): number => {
		const now = runtime.now();
		const retryMs = RELAY_CLIENT_LIMITS.goingAwayRetryMs;

		if (goingAway !== null) {
			const retryAt = goingAway.at + goingAway.retryAfterMs;

			retryWindowEndsAt = retryAt + RELAY_CLIENT_LIMITS.goingAwayRetryWindowSeconds * SECOND_MS;
			goingAway = null;

			return Math.max(0, retryAt - now);
		}

		if (retryWindowEndsAt !== null && now < retryWindowEndsAt) {
			return retryMs + Math.floor(runtime.random() * (retryMs / 2));
		}

		retryWindowEndsAt = null;

		const minMs = RELAY_CLIENT_LIMITS.reconnectMinSeconds * SECOND_MS;
		const maxMs = RELAY_CLIENT_LIMITS.reconnectMaxSeconds * SECOND_MS;
		const base = Math.min(maxMs, minMs * 2 ** attempt);
		const jittered = Math.round(base * (0.8 + 0.4 * runtime.random()));

		attempt += 1;

		return Math.min(maxMs, Math.max(minMs, jittered));
	};

	const lost = (code: number, reason: string) => {
		socket = null;

		stopTimers();
		settleAll();

		if (closed) {
			return;
		}

		closeCode = code;

		if (RELAY_FINAL_CLOSE_CODES.includes(code)) {
			status = RelayStatusEnum.CLOSED;
			closed = true;

			try {
				options.onClose?.({ code, reason, reconnectInMs: null });
			} finally {
				try {
					emitState();
				} finally {
					if (code === RelayCloseCodeEnum.BAD_HELLO) {
						options.onError?.(new RelayClosedError(code, reason));
					}
				}
			}

			return;
		}

		const delay = reconnectDelayOf();

		status = RelayStatusEnum.RECONNECTING;
		// Before the callbacks: one may call close(), which stops this, or throw.
		stopReconnect = runtime.schedule(() => {
			stopReconnect = null;
			open();
		}, delay);

		try {
			options.onClose?.({ code, reason, reconnectInMs: delay });
		} finally {
			if (stopReconnect !== null) {
				emitState();
			}
		}
	};

	const armIdle = () => {
		stopIdle?.();
		stopIdle = runtime.schedule(() => {
			const dead = socket;

			socket = null;
			dead?.close(RelayCloseCodeEnum.NORMAL, "idle");
			lost(ABNORMAL_CLOSE, "relay sent nothing for too long");
		}, RELAY_CLIENT_LIMITS.idleCloseSeconds * SECOND_MS);
	};

	const ping = () => {
		send({ type: RelayAppFrameTypeEnum.PING });
		stopPing = runtime.schedule(ping, RELAY_CLIENT_LIMITS.pingIntervalSeconds * SECOND_MS);
	};

	const answer = async (frame: RelayCallFrame, controller: AbortController) => {
		let reply: RelayAppFrame;
		let failure: RelayHandlerError | null = null;

		try {
			const result = await options.run(
				{
					id: frame.id,
					tool: frame.tool,
					arguments: frame.arguments,
					deadline: frame.deadline,
					host: frame.host,
					signal: controller.signal,
				},
				manifest.tools,
			);

			reply = resultFrameOf(
				frame.id,
				result,
				limits?.resultMaxBytes ?? RELAY_CLIENT_LIMITS.resultMaxBytes,
			);
		} catch (error) {
			if (error instanceof RelayToolError) {
				reply = errorFrameOf(frame.id, error.message);
			} else {
				reply = errorFrameOf(frame.id, TOOL_FAILED_MESSAGE);
				failure = new RelayHandlerError(frame.tool, error);
			}
		}

		if (calls.get(frame.id) !== controller || controller.signal.aborted) {
			return;
		}

		calls.delete(frame.id);
		send(reply);

		if (failure !== null) {
			options.onError?.(failure);
		}
	};

	const nextCommandId = (): string => {
		commandCount += 1;

		return `cmd-${commandCount}`;
	};

	const approve = (requestId: string, allow: boolean) => {
		send({ type: RelayAppFrameTypeEnum.PAIR_APPROVE, id: nextCommandId(), requestId, allow });
	};

	const pruneRequests = () => {
		const now = runtime.now();

		for (const [requestId, entry] of pairRequests) {
			if (entry.expiresAt + PAIR_REQUEST_FORGET_MS <= now) {
				pairRequests.delete(requestId);
			}
		}
	};

	const pairRequestReceived = (frame: RelayPairRequestFrame) => {
		pruneRequests();

		const known = pairRequests.get(frame.requestId);

		if (known !== undefined) {
			if (known.verdict !== null) {
				approve(frame.requestId, known.verdict);
			}

			return;
		}

		const decide = (allow: boolean) => {
			if (entry.verdict !== null) {
				return;
			}

			entry.verdict = allow;

			approve(frame.requestId, allow);
		};
		const entry: PairRequestEntry = {
			expiresAt: Date.parse(frame.expiresAt),
			verdict: null,
			decide,
		};

		pairRequests.set(frame.requestId, entry);

		if (options.onPairRequest === undefined || pairingStopped) {
			decide(false);

			return;
		}

		options.onPairRequest({
			requestId: frame.requestId,
			client: frame.client,
			network: frame.network,
			expiresAt: frame.expiresAt,
			allow: () => decide(true),
			deny: () => decide(false),
		});
	};

	const denyOpenRequests = () => {
		for (const entry of pairRequests.values()) {
			if (entry.expiresAt > runtime.now()) {
				entry.decide(false);
			} else {
				entry.verdict ??= false;
			}
		}
	};

	/** Follow Relay's answer to a tool list, a late one too. */
	const updateAnswered = (id: string | null, taken: boolean) => {
		const update = id === null ? undefined : updates.get(id);

		if (id === null || update === undefined) {
			return;
		}

		if (taken) {
			// Relay takes lists in order, so an older one without an answer no longer counts.
			for (const older of updates.keys()) {
				updates.delete(older);

				if (older === id) {
					break;
				}
			}

			accepted = update;

			return;
		}

		updates.delete(id);

		if (manifest === update) {
			manifest = [...updates.values()].at(-1) ?? accepted ?? manifest;
		}
	};

	const settleCommand = (id: string | null, frame: RelayServerFrame) => {
		if (id === null) {
			return;
		}

		const command = pending.get(id);

		if (command === undefined) {
			return;
		}

		pending.delete(id);
		command.resolve(frame);
	};

	const receive = (frame: RelayServerFrame) => {
		switch (frame.type) {
			case RelayServerFrameTypeEnum.READY: {
				attempt = 0;
				goingAway = null;
				retryWindowEndsAt = null;
				status = RelayStatusEnum.READY;
				closeCode = null;
				linkId = frame.linkId;
				paused = frame.paused;
				mcpUrl = frame.mcpUrl;
				limits = frame.limits;

				stopPing?.();

				stopPing = runtime.schedule(ping, RELAY_CLIENT_LIMITS.pingIntervalSeconds * SECOND_MS);
				accepted = offered;

				if (manifest !== accepted) {
					void sendWaitingTools(manifest);
				}

				options.onReady?.(stateOf());
				emitState();

				return;
			}

			case RelayServerFrameTypeEnum.CALL: {
				if (calls.has(frame.id)) {
					return;
				}

				const controller = new AbortController();

				calls.set(frame.id, controller);
				void answer(frame, controller);

				return;
			}

			case RelayServerFrameTypeEnum.CANCEL: {
				const controller = calls.get(frame.id);

				calls.delete(frame.id);
				controller?.abort(new RelayCancelledError(frame.reason));

				return;
			}

			case RelayServerFrameTypeEnum.TOOLS_UPDATED: {
				updateAnswered(frame.id, true);
				settleCommand(frame.id, frame);

				return;
			}

			case RelayServerFrameTypeEnum.LINK_ROTATED: {
				mcpUrl = frame.mcpUrl;

				settleCommand(frame.id, frame);
				emitState();

				return;
			}

			case RelayServerFrameTypeEnum.LINK_STATE: {
				paused = frame.paused;

				settleCommand(frame.id, frame);
				emitState();

				return;
			}

			case RelayServerFrameTypeEnum.LINK_REVOKED: {
				for (const [id, command] of pending) {
					if (command.type === RelayAppFrameTypeEnum.LINK_REVOKE) {
						pending.delete(id);
						command.resolve(frame);
					}
				}

				return;
			}

			case RelayServerFrameTypeEnum.GOING_AWAY: {
				goingAway = { at: runtime.now(), retryAfterMs: frame.retryAfterMs };

				return;
			}

			case RelayServerFrameTypeEnum.PAIR_CODE: {
				settleCommand(frame.id, frame);

				if (!pairingStopped) {
					options.onPairCode?.({
						code: frame.pairCode,
						expiresAt: frame.expiresAt,
						pairUrl: frame.pairUrl,
					});
				}

				return;
			}

			case RelayServerFrameTypeEnum.PAIR_REQUEST: {
				pairRequestReceived(frame);

				return;
			}

			case RelayServerFrameTypeEnum.CONNECTIONS: {
				connections = frame.items;

				settleCommand(frame.id, frame);
				options.onConnections?.([...connections]);

				return;
			}

			case RelayServerFrameTypeEnum.ERROR: {
				updateAnswered(frame.id, false);

				const command = frame.id === null ? undefined : pending.get(frame.id);

				if (frame.id !== null && command !== undefined) {
					pending.delete(frame.id);
					command.reject(new RelayCommandError(frame.code, frame.message));

					return;
				}

				options.onError?.(new RelayProtocolError(frame.id, frame.code, frame.message));

				return;
			}

			default:
				return;
		}
	};

	const open = () => {
		const current = runtime.connect(options.socketUrl, {
			open: () => {
				if (socket !== current) {
					return;
				}

				send(helloOf());
				armIdle();
			},
			message: (text) => {
				if (socket !== current) {
					return;
				}

				armIdle();

				const frame = serverFrameOf(text);

				if (frame !== null) {
					receive(frame);
				}
			},
			close: (code, reason) => {
				if (socket !== current) {
					return;
				}

				lost(code, reason);
			},
		});

		socket = current;
	};

	const command = async (type: RelayAppFrameTypeEnum, frameOf: (id: string) => RelayAppFrame) => {
		if (status !== RelayStatusEnum.READY || socket === null) {
			throw new RelayNotConnectedError();
		}

		const id = nextCommandId();
		const seconds = RELAY_CLIENT_LIMITS.commandTimeoutSeconds;
		let stopTimeout = () => {};
		const reply = new Promise<RelayServerFrame>((resolve, reject) => {
			pending.set(id, { type, resolve, reject });

			stopTimeout = runtime.schedule(() => {
				pending.delete(id);
				reject(new RelayCommandTimeoutError(seconds));
			}, seconds * SECOND_MS);
		});

		send(frameOf(id));

		try {
			return await reply;
		} finally {
			stopTimeout();
		}
	};

	const linkCommand = async (type: RelayLinkCommandType) => {
		return await command(type, (id) => {
			return { type, id };
		});
	};

	const close = () => {
		if (closed) {
			return;
		}

		const current = socket;

		closed = true;
		socket = null;
		status = RelayStatusEnum.CLOSED;
		closeCode = RelayCloseCodeEnum.NORMAL;

		stopReconnect?.();
		stopReconnect = null;
		stopTimers();
		settleAll();
		current?.close(RelayCloseCodeEnum.NORMAL, CLOSED_BY_APP);
		options.onClose?.({
			code: RelayCloseCodeEnum.NORMAL,
			reason: CLOSED_BY_APP,
			reconnectInMs: null,
		});
		emitState();
	};

	const sendTools = async (next: RelayManifest) => {
		const reply = await command(RelayAppFrameTypeEnum.TOOLS_UPDATE, (id) => {
			const frame: RelayAppFrame = {
				type: RelayAppFrameTypeEnum.TOOLS_UPDATE,
				id,
				tools: next.tools,
			};

			if (next.instructions !== null) {
				frame.instructions = next.instructions;
			}

			updates.set(id, next);

			return frame;
		});

		return reply.type === RelayServerFrameTypeEnum.TOOLS_UPDATED ? reply.hash : null;
	};

	/** Send a list that changed while disconnected. A dropped socket is no failure: the next ready sends it. */
	const sendWaitingTools = async (next: RelayManifest) => {
		try {
			await sendTools(next);
		} catch (error) {
			if (error instanceof RelayCommandError || error instanceof RelayCommandTimeoutError) {
				options.onError?.(error);
			}
		}
	};

	const updateTools = async (tools: RelayTool[], instructions?: string | null) => {
		const next = assertManifest({
			app: manifest.app,
			instructions: instructions === undefined ? manifest.instructions : instructions,
			tools,
		});

		manifest = next;

		if (status !== RelayStatusEnum.READY || socket === null) {
			return null;
		}

		return await sendTools(next);
	};

	const rotate = async () => {
		const reply = await linkCommand(RelayAppFrameTypeEnum.LINK_ROTATE);

		if (reply.type !== RelayServerFrameTypeEnum.LINK_ROTATED) {
			throw new RelayCommandError(
				RelayFrameErrorCodeEnum.INVALID_MESSAGE,
				"relay answered the rotation with another frame",
			);
		}

		return reply.mcpUrl;
	};

	const startPairing = async (): Promise<RelayPairCode> => {
		const reply = await command(RelayAppFrameTypeEnum.PAIR_START, (id) => {
			pairingStopped = false;

			return { type: RelayAppFrameTypeEnum.PAIR_START, id };
		});

		if (reply.type !== RelayServerFrameTypeEnum.PAIR_CODE) {
			throw new RelayCommandError(
				RelayFrameErrorCodeEnum.INVALID_MESSAGE,
				"relay answered the pairing start with another frame",
			);
		}

		return { code: reply.pairCode, expiresAt: reply.expiresAt, pairUrl: reply.pairUrl };
	};

	const revokeConnection = async (connectionId: string) => {
		if (!RELAY_CONNECTION_ID_PATTERN.test(connectionId)) {
			throw new RelayCommandError(
				RelayFrameErrorCodeEnum.INVALID_MESSAGE,
				"the connection id is not a uuid",
			);
		}

		const reply = await command(RelayAppFrameTypeEnum.CONNECTION_REVOKE, (id) => {
			return { type: RelayAppFrameTypeEnum.CONNECTION_REVOKE, id, connectionId };
		});

		if (reply.type !== RelayServerFrameTypeEnum.CONNECTIONS) {
			throw new RelayCommandError(
				RelayFrameErrorCodeEnum.INVALID_MESSAGE,
				"relay answered the connection revoke with another frame",
			);
		}
	};

	open();

	return {
		state: stateOf,
		updateTools,
		pause: async () => {
			await linkCommand(RelayAppFrameTypeEnum.LINK_PAUSE);
		},
		resume: async () => {
			await linkCommand(RelayAppFrameTypeEnum.LINK_RESUME);
		},
		rotate,
		revoke: async () => {
			await linkCommand(RelayAppFrameTypeEnum.LINK_REVOKE);
		},
		startPairing,
		stopPairing: () => {
			pairingStopped = true;
			denyOpenRequests();
		},
		listConnections: () => [...connections],
		revokeConnection,
		close,
	};
};
