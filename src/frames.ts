import {
	type RelayAppFrameTypeEnum,
	type RelayCancelReason,
	type RelayFrameErrorCode,
	type RelayOAuthClient,
	type RelayPairNetwork,
	RelayServerFrameTypeEnum,
} from "./enums";
import { jsonObjectOf } from "./json";
import { RELAY_CLIENT_LIMITS } from "./limits";

/** A JSON object. */
export type RelayJsonObject = Record<string, unknown>;

/** A JSON Schema of type `object`. */
export interface RelayObjectSchema extends Record<string, unknown> {
	/** Always `object`. */
	type: "object";
}

/** Hints an assistant reads before it calls a tool. It treats a tool without them as a write. */
export interface RelayToolAnnotations {
	/** The tool changes nothing. */
	readOnlyHint: boolean;
	/** The tool may delete or overwrite something. */
	destructiveHint: boolean;
	/** The tool reaches beyond the app, such as the web. */
	openWorldHint: boolean;
	/** Calling it again with the same arguments changes nothing more. */
	idempotentHint?: boolean;
}

/** A tool as Relay and the assistant see it. */
export interface RelayTool {
	/** 1 to 64 letters, digits, `_` or `-`. Unique within the app. */
	name: string;
	/** A name for people, up to 128 characters. */
	title?: string;
	/** What the tool does and when to use it, up to 1024 characters. The assistant reads it to choose the tool. */
	description: string;
	/** The arguments the tool takes. */
	inputSchema: RelayObjectSchema;
	/** The structured content the tool returns. */
	outputSchema?: RelayObjectSchema;
	/** Hints about what the tool does. */
	annotations: RelayToolAnnotations;
}

/** The app, as the console and the assistant see it. */
export interface RelayAppInfo {
	/** The app's name, up to 80 characters. */
	name: string;
	/** The app's version, up to 40 characters. */
	version: string;
}

/** A text item in a result. */
export interface RelayTextContent extends Record<string, unknown> {
	/** Always `text`. */
	type: "text";
	/** The text. */
	text: string;
}

/** An image item in a result. */
export interface RelayImageContent extends Record<string, unknown> {
	/** Always `image`. */
	type: "image";
	/** The bytes in base64. */
	data: string;
	/** The MIME type. */
	mimeType: string;
}

/** An audio item in a result. */
export interface RelayAudioContent extends Record<string, unknown> {
	/** Always `audio`. */
	type: "audio";
	/** The bytes in base64. */
	data: string;
	/** The MIME type. */
	mimeType: string;
}

/** A link to a resource in a result. */
export interface RelayResourceLinkContent extends Record<string, unknown> {
	/** Always `resource_link`. */
	type: "resource_link";
	/** The resource's address. */
	uri: string;
	/** The resource's name. */
	name: string;
}

/** An embedded resource. */
export interface RelayResourceReference extends Record<string, unknown> {
	/** The resource's address. */
	uri: string;
}

/** An embedded resource in a result. */
export interface RelayResourceContent extends Record<string, unknown> {
	/** Always `resource`. */
	type: "resource";
	/** The resource, with its text or its bytes. */
	resource: RelayResourceReference;
}

/** One item of a tool result. */
export type RelayContent =
	| RelayTextContent
	| RelayImageContent
	| RelayAudioContent
	| RelayResourceLinkContent
	| RelayResourceContent;

export interface RelayHelloFrame {
	type: RelayAppFrameTypeEnum.HELLO;
	protocol: 1;
	token: string;
	app: RelayAppInfo;
	instructions?: string;
	tools: RelayTool[];
}

export interface RelayToolsUpdateFrame {
	type: RelayAppFrameTypeEnum.TOOLS_UPDATE;
	id: string;
	instructions?: string;
	tools: RelayTool[];
}

export interface RelayResultFrame {
	type: RelayAppFrameTypeEnum.RESULT;
	id: string;
	content: RelayContent[];
	structuredContent?: RelayJsonObject;
	isError?: boolean;
}

export interface RelayAppErrorFrame {
	type: RelayAppFrameTypeEnum.ERROR;
	id: string;
	message: string;
}

export interface RelayPingFrame {
	type: RelayAppFrameTypeEnum.PING;
}

export interface RelayLinkRotateFrame {
	type: RelayAppFrameTypeEnum.LINK_ROTATE;
	id: string;
}

export interface RelayLinkPauseFrame {
	type: RelayAppFrameTypeEnum.LINK_PAUSE;
	id: string;
}

export interface RelayLinkResumeFrame {
	type: RelayAppFrameTypeEnum.LINK_RESUME;
	id: string;
}

export interface RelayLinkRevokeFrame {
	type: RelayAppFrameTypeEnum.LINK_REVOKE;
	id: string;
}

export interface RelayPairStartFrame {
	type: RelayAppFrameTypeEnum.PAIR_START;
	id: string;
}

export interface RelayPairApproveFrame {
	type: RelayAppFrameTypeEnum.PAIR_APPROVE;
	id: string;
	requestId: string;
	allow: boolean;
}

export interface RelayConnectionRevokeFrame {
	type: RelayAppFrameTypeEnum.CONNECTION_REVOKE;
	id: string;
	connectionId: string;
}

export type RelayAppFrame =
	| RelayHelloFrame
	| RelayToolsUpdateFrame
	| RelayResultFrame
	| RelayAppErrorFrame
	| RelayPingFrame
	| RelayLinkRotateFrame
	| RelayLinkPauseFrame
	| RelayLinkResumeFrame
	| RelayLinkRevokeFrame
	| RelayPairStartFrame
	| RelayPairApproveFrame
	| RelayConnectionRevokeFrame;

/** The limits Relay applies to this link. */
export interface RelayReadyLimits {
	/** How long a call may take. */
	callTimeoutSeconds: number;
	/** The largest result Relay forwards. */
	resultMaxBytes: number;
	/** The most tools an app may have. */
	toolsMax: number;
	/** The largest tool list. */
	manifestMaxBytes: number;
	/** How many calls may run at once. */
	inFlightMax: number;
}

export interface RelayReadyFrame {
	type: RelayServerFrameTypeEnum.READY;
	protocol: 1;
	linkId: string;
	paused: boolean;
	mcpUrl: string;
	limits: RelayReadyLimits;
}

/** The assistant behind a call, as it reports itself. */
export interface RelayCallHost {
	/** The assistant's name. */
	name: string;
}

export interface RelayCallFrame {
	type: RelayServerFrameTypeEnum.CALL;
	id: string;
	tool: string;
	arguments: RelayJsonObject;
	deadline: string;
	host: RelayCallHost | null;
}

export interface RelayCancelFrame {
	type: RelayServerFrameTypeEnum.CANCEL;
	id: string;
	reason: RelayCancelReason;
}

export interface RelayPongFrame {
	type: RelayServerFrameTypeEnum.PONG;
}

export interface RelayToolsUpdatedFrame {
	type: RelayServerFrameTypeEnum.TOOLS_UPDATED;
	id: string;
	hash: string;
}

export interface RelayLinkRotatedFrame {
	type: RelayServerFrameTypeEnum.LINK_ROTATED;
	id: string | null;
	mcpUrl: string;
}

export interface RelayLinkStateFrame {
	type: RelayServerFrameTypeEnum.LINK_STATE;
	id: string | null;
	paused: boolean;
}

export interface RelayLinkRevokedFrame {
	type: RelayServerFrameTypeEnum.LINK_REVOKED;
}

export interface RelayGoingAwayFrame {
	type: RelayServerFrameTypeEnum.GOING_AWAY;
	reason: string;
	retryAfterMs: number;
}

export interface RelayServerErrorFrame {
	type: RelayServerFrameTypeEnum.ERROR;
	id: string | null;
	code: RelayFrameErrorCode;
	message: string;
}

export interface RelayPairCodeFrame {
	type: RelayServerFrameTypeEnum.PAIR_CODE;
	id: string | null;
	pairCode: string;
	expiresAt: string;
	pairUrl: string;
}

export interface RelayPairRequestFrame {
	type: RelayServerFrameTypeEnum.PAIR_REQUEST;
	requestId: string;
	client: RelayOAuthClient;
	network: RelayPairNetwork;
	expiresAt: string;
}

/** One assistant connected with a code. */
export interface RelayAssistantConnection {
	/** Pass it to `revokeConnection`. */
	connectionId: string;
	/** Which assistant it is. */
	client: RelayOAuthClient;
	/** When it connected, as an ISO time. */
	createdAt: string;
	/** When it was last used, as an ISO time. */
	lastUsedAt: string;
}

export interface RelayConnectionsFrame {
	type: RelayServerFrameTypeEnum.CONNECTIONS;
	id: string | null;
	items: RelayAssistantConnection[];
}

export type RelayServerFrame =
	| RelayReadyFrame
	| RelayCallFrame
	| RelayCancelFrame
	| RelayPongFrame
	| RelayToolsUpdatedFrame
	| RelayLinkRotatedFrame
	| RelayLinkStateFrame
	| RelayLinkRevokedFrame
	| RelayGoingAwayFrame
	| RelayServerErrorFrame
	| RelayPairCodeFrame
	| RelayPairRequestFrame
	| RelayConnectionsFrame;

const PAIR_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;

const PAIR_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export const RELAY_CONNECTION_ID_PATTERN =
	/^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;

const textOf = (value: unknown): string | null => {
	return typeof value === "string" && value.length > 0 ? value : null;
};

const idOrNullOf = (value: unknown): string | null | false => {
	if (value === null) {
		return null;
	}

	return textOf(value) ?? false;
};

const matchOf = (value: unknown, pattern: RegExp): string | null => {
	return typeof value === "string" && pattern.test(value) ? value : null;
};

const instantOf = (value: unknown): string | null => {
	return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
};

const positiveOf = (value: unknown): number | null => {
	return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
};

const limitsOf = (value: unknown): RelayReadyLimits | null => {
	const limits = jsonObjectOf(value);

	if (limits === null) {
		return null;
	}

	const callTimeoutSeconds = positiveOf(limits.callTimeoutSeconds);
	const resultMaxBytes = positiveOf(limits.resultMaxBytes);
	const toolsMax = positiveOf(limits.toolsMax);
	const manifestMaxBytes = positiveOf(limits.manifestMaxBytes);
	const inFlightMax = positiveOf(limits.inFlightMax);

	if (
		callTimeoutSeconds === null ||
		resultMaxBytes === null ||
		toolsMax === null ||
		manifestMaxBytes === null ||
		inFlightMax === null
	) {
		return null;
	}

	return { callTimeoutSeconds, resultMaxBytes, toolsMax, manifestMaxBytes, inFlightMax };
};

const readyOf = (frame: RelayJsonObject): RelayReadyFrame | null => {
	const linkId = textOf(frame.linkId);
	const mcpUrl = textOf(frame.mcpUrl);
	const limits = limitsOf(frame.limits);

	if (
		frame.protocol !== RELAY_CLIENT_LIMITS.protocol ||
		linkId === null ||
		mcpUrl === null ||
		typeof frame.paused !== "boolean" ||
		limits === null
	) {
		return null;
	}

	return {
		type: RelayServerFrameTypeEnum.READY,
		protocol: RELAY_CLIENT_LIMITS.protocol,
		linkId,
		paused: frame.paused,
		mcpUrl,
		limits,
	};
};

const callOf = (frame: RelayJsonObject): RelayCallFrame | null => {
	const id = textOf(frame.id);
	const tool = textOf(frame.tool);
	const args = jsonObjectOf(frame.arguments);
	const deadline = textOf(frame.deadline);
	const host = frame.host === null ? null : jsonObjectOf(frame.host);
	const hostName = host === null ? null : textOf(host.name);

	if (id === null || tool === null || args === null || deadline === null) {
		return null;
	}

	if (frame.host !== null && hostName === null) {
		return null;
	}

	return {
		type: RelayServerFrameTypeEnum.CALL,
		id,
		tool,
		arguments: args,
		deadline,
		host: hostName === null ? null : { name: hostName },
	};
};

const cancelOf = (frame: RelayJsonObject): RelayCancelFrame | null => {
	const id = textOf(frame.id);
	const reason = textOf(frame.reason);

	if (id === null || reason === null) {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.CANCEL, id, reason };
};

const toolsUpdatedOf = (frame: RelayJsonObject): RelayToolsUpdatedFrame | null => {
	const id = textOf(frame.id);
	const hash = textOf(frame.hash);

	if (id === null || hash === null) {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.TOOLS_UPDATED, id, hash };
};

const linkRotatedOf = (frame: RelayJsonObject): RelayLinkRotatedFrame | null => {
	const id = idOrNullOf(frame.id);
	const mcpUrl = textOf(frame.mcpUrl);

	if (id === false || mcpUrl === null) {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.LINK_ROTATED, id, mcpUrl };
};

const linkStateOf = (frame: RelayJsonObject): RelayLinkStateFrame | null => {
	const id = idOrNullOf(frame.id);

	if (id === false || typeof frame.paused !== "boolean") {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.LINK_STATE, id, paused: frame.paused };
};

const goingAwayOf = (frame: RelayJsonObject): RelayGoingAwayFrame | null => {
	const reason = textOf(frame.reason);
	const retryAfterMs = positiveOf(frame.retryAfterMs);

	if (
		reason === null ||
		retryAfterMs === null ||
		retryAfterMs < RELAY_CLIENT_LIMITS.goingAwayMinMs ||
		retryAfterMs > RELAY_CLIENT_LIMITS.goingAwayMaxMs
	) {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.GOING_AWAY, reason, retryAfterMs };
};

const serverErrorOf = (frame: RelayJsonObject): RelayServerErrorFrame | null => {
	const id = idOrNullOf(frame.id);
	const code = textOf(frame.code);

	if (id === false || code === null || typeof frame.message !== "string") {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.ERROR, id, code, message: frame.message };
};

const pairCodeOf = (frame: RelayJsonObject): RelayPairCodeFrame | null => {
	const id = idOrNullOf(frame.id);
	const pairCode = matchOf(frame.pairCode, PAIR_CODE_PATTERN);
	const expiresAt = instantOf(frame.expiresAt);
	const pairUrl = textOf(frame.pairUrl);

	if (id === false || pairCode === null || expiresAt === null || pairUrl === null) {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.PAIR_CODE, id, pairCode, expiresAt, pairUrl };
};

const pairRequestOf = (frame: RelayJsonObject): RelayPairRequestFrame | null => {
	const requestId = matchOf(frame.requestId, PAIR_REQUEST_ID_PATTERN);
	const client = textOf(frame.client);
	const network = textOf(frame.network);
	const expiresAt = instantOf(frame.expiresAt);

	if (requestId === null || client === null || network === null || expiresAt === null) {
		return null;
	}

	return { type: RelayServerFrameTypeEnum.PAIR_REQUEST, requestId, client, network, expiresAt };
};

const assistantConnectionOf = (value: unknown): RelayAssistantConnection | null => {
	const item = jsonObjectOf(value);

	if (item === null) {
		return null;
	}

	const connectionId = matchOf(item.connectionId, RELAY_CONNECTION_ID_PATTERN);
	const client = textOf(item.client);
	const createdAt = instantOf(item.createdAt);
	const lastUsedAt = instantOf(item.lastUsedAt);

	if (connectionId === null || client === null || createdAt === null || lastUsedAt === null) {
		return null;
	}

	return { connectionId, client, createdAt, lastUsedAt };
};

const connectionsOf = (frame: RelayJsonObject): RelayConnectionsFrame | null => {
	const id = idOrNullOf(frame.id);

	if (id === false || !Array.isArray(frame.items)) {
		return null;
	}

	const items: RelayAssistantConnection[] = [];

	for (const entry of frame.items) {
		const item = assistantConnectionOf(entry);

		if (item === null) {
			return null;
		}

		items.push(item);
	}

	return { type: RelayServerFrameTypeEnum.CONNECTIONS, id, items };
};

// Published clients cannot be recalled and Relay only ever adds, so a value or a field this version does not
// know is kept or left out, never a reason to drop the frame. Only a missing or malformed field is.
export const serverFrameOf = (text: string): RelayServerFrame | null => {
	let parsed: unknown;

	try {
		parsed = JSON.parse(text);
	} catch {
		return null;
	}

	const frame = jsonObjectOf(parsed);

	if (frame === null) {
		return null;
	}

	switch (frame.type) {
		case RelayServerFrameTypeEnum.READY:
			return readyOf(frame);
		case RelayServerFrameTypeEnum.CALL:
			return callOf(frame);
		case RelayServerFrameTypeEnum.CANCEL:
			return cancelOf(frame);
		case RelayServerFrameTypeEnum.PONG:
			return { type: RelayServerFrameTypeEnum.PONG };
		case RelayServerFrameTypeEnum.TOOLS_UPDATED:
			return toolsUpdatedOf(frame);
		case RelayServerFrameTypeEnum.LINK_ROTATED:
			return linkRotatedOf(frame);
		case RelayServerFrameTypeEnum.LINK_STATE:
			return linkStateOf(frame);
		case RelayServerFrameTypeEnum.LINK_REVOKED:
			return { type: RelayServerFrameTypeEnum.LINK_REVOKED };
		case RelayServerFrameTypeEnum.GOING_AWAY:
			return goingAwayOf(frame);
		case RelayServerFrameTypeEnum.ERROR:
			return serverErrorOf(frame);
		case RelayServerFrameTypeEnum.PAIR_CODE:
			return pairCodeOf(frame);
		case RelayServerFrameTypeEnum.PAIR_REQUEST:
			return pairRequestOf(frame);
		case RelayServerFrameTypeEnum.CONNECTIONS:
			return connectionsOf(frame);
		default:
			return null;
	}
};

export const appFrameTextOf = (frame: RelayAppFrame): string => {
	return JSON.stringify(frame);
};
