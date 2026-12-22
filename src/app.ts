import {
	createRelayConnection,
	type RelayCall,
	type RelayEvents,
	type RelayLinkControls,
	type RelayPairingControls,
	type RelayState,
} from "./connection";
import { RelayToolError } from "./errors";
import type { RelayAppInfo, RelayTool } from "./frames";
import { RELAY_SOCKET_URL } from "./limits";
import { RELAY_DEFAULT_RUNTIME, type RelayRuntime } from "./runtime";
import type { RelayAppTool } from "./tool";

/** What `createRelayApp` takes. */
export interface RelayAppOptions extends RelayEvents {
	/** The link token from `createLink`. */
	linkToken: string;
	/** The app's name and version. */
	app: RelayAppInfo;
	/** The tools from `tool`, 1 to 64. */
	tools: RelayAppTool[];
	/** Guidance the assistant gets when it connects, up to 4096 characters. */
	instructions?: string;
	/**
	 * The `socketUrl` from `createLink`.
	 * @default "wss://api.mbalawi.com/relay/v1/socket"
	 */
	socketUrl?: string;
	/** Runs before a tool's handler. */
	onCall?: (call: RelayCall) => void;
}

/** A running app. */
export interface RelayApp extends RelayLinkControls, RelayPairingControls {
	/** The connection right now. */
	readonly state: RelayState;
	/**
	 * Replace the tool list. Resolves to its hash, or to `null` while disconnected; the list is then sent on the
	 * next connect, and `onError` says when Relay does not take it. A list Relay refuses is dropped: the last
	 * accepted tools answer again.
	 */
	updateTools: (tools: RelayAppTool[], instructions?: string | null) => Promise<string | null>;
	/** Close the socket and stop reconnecting. The link stays. */
	close: () => void;
}

export const relayAppWith = (options: RelayAppOptions, runtime: RelayRuntime): RelayApp => {
	/** The app's tools behind each list the connection holds, so its calls and its list never part. */
	const lists = new WeakMap<RelayTool[], RelayAppTool[]>();

	const definitionsOf = (tools: RelayAppTool[]): RelayTool[] => {
		const definitions = tools.map((entry) => entry.definition);

		lists.set(definitions, [...tools]);

		return definitions;
	};

	const connection = createRelayConnection({
		linkToken: options.linkToken,
		socketUrl: options.socketUrl ?? RELAY_SOCKET_URL,
		manifest: {
			app: options.app,
			instructions: options.instructions ?? null,
			tools: definitionsOf(options.tools),
		},
		run: async (call, tools) => {
			const entry = lists.get(tools)?.find((item) => item.definition.name === call.tool);

			if (entry === undefined) {
				throw new RelayToolError(`the app has no tool named ${call.tool}`);
			}

			options.onCall?.(call);

			const { arguments: args, ...context } = call;

			return await entry.run(args, context);
		},
		runtime,
		onReady: options.onReady,
		onState: options.onState,
		onClose: options.onClose,
		onError: options.onError,
		onPairCode: options.onPairCode,
		onPairRequest: options.onPairRequest,
		onConnections: options.onConnections,
	});

	return {
		get state() {
			return connection.state();
		},
		updateTools: async (next, instructions) => {
			return await connection.updateTools(definitionsOf(next), instructions);
		},
		pause: connection.pause,
		resume: connection.resume,
		rotate: connection.rotate,
		revoke: connection.revoke,
		startPairing: connection.startPairing,
		stopPairing: connection.stopPairing,
		listConnections: connection.listConnections,
		revokeConnection: connection.revokeConnection,
		close: connection.close,
	};
};

/** Connect the app to Relay and answer calls with its tools. It reconnects on its own. */
export const createRelayApp = (options: RelayAppOptions): RelayApp => {
	return relayAppWith(options, RELAY_DEFAULT_RUNTIME);
};
