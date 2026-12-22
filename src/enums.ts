export enum RelayAppFrameTypeEnum {
	HELLO = "hello",
	TOOLS_UPDATE = "tools-update",
	RESULT = "result",
	ERROR = "error",
	PING = "ping",
	LINK_ROTATE = "link-rotate",
	LINK_PAUSE = "link-pause",
	LINK_RESUME = "link-resume",
	LINK_REVOKE = "link-revoke",
	PAIR_START = "pair-start",
	PAIR_APPROVE = "pair-approve",
	CONNECTION_REVOKE = "connection-revoke",
}

export enum RelayServerFrameTypeEnum {
	READY = "ready",
	CALL = "call",
	CANCEL = "cancel",
	PONG = "pong",
	TOOLS_UPDATED = "tools-updated",
	LINK_ROTATED = "link-rotated",
	LINK_STATE = "link-state",
	LINK_REVOKED = "link-revoked",
	GOING_AWAY = "going-away",
	ERROR = "error",
	PAIR_CODE = "pair-code",
	PAIR_REQUEST = "pair-request",
	CONNECTIONS = "connections",
}

/** Why Relay cancelled a call. */
export enum RelayCancelReasonEnum {
	/** The assistant cancelled it. */
	HOST = "host",
	/** The call passed its deadline. */
	TIMEOUT = "timeout",
	/** Relay is restarting. */
	RESTART = "restart",
}

/** A cancel reason. Relay may add reasons, so handle a value the enum does not have. */
export type RelayCancelReason = RelayCancelReasonEnum | (string & {});

/** Why Relay refused a command or a message from the app. */
export enum RelayFrameErrorCodeEnum {
	/** The message did not match the protocol, or the command could not be applied. */
	INVALID_MESSAGE = "invalid-message",
	/** A tool result was too large, too deep, or missing its structured content. */
	INVALID_RESULT = "invalid-result",
	/** An answer named a call Relay does not know. */
	UNKNOWN_CALL = "unknown-call",
	/** Too many commands or tool updates. Wait a minute. */
	RATE_LIMITED = "rate-limited",
	/** The project does not let assistants connect with a code. */
	PAIRING_OFF = "pairing-off",
}

/** A refusal code. Relay may add codes, so handle a value the enum does not have. */
export type RelayFrameErrorCode = RelayFrameErrorCodeEnum | (string & {});

/** The assistants that can connect with a code. */
export enum RelayOAuthClientEnum {
	/** Claude on the web, desktop and mobile. */
	CLAUDE = "claude",
	/** Claude Code. */
	CLAUDE_CODE = "claude-code",
	/** ChatGPT. */
	CHATGPT = "chatgpt",
}

/** An assistant's name. Relay may add assistants: show a value the enum does not have as it came. */
export type RelayOAuthClient = RelayOAuthClientEnum | (string & {});

/** Where a pairing code was typed, compared with the app's network. */
export enum RelayPairNetworkEnum {
	/** On the app's network. Never proof that the request is safe. */
	SAME = "same",
	/** On another network, so someone else may have the code. Show a caution. */
	DIFFERENT = "different",
	/** Relay could not compare the two. */
	UNKNOWN = "unknown",
}

/** A network hint. Relay may add values: treat one the enum does not have as unknown. */
export type RelayPairNetwork = RelayPairNetworkEnum | (string & {});

/** The codes a socket closes with. */
export enum RelayCloseCodeEnum {
	/** The app closed the socket. */
	NORMAL = 1000,
	/** Relay failed. The client reconnects. */
	SERVER_ERROR = 1011,
	/** Relay is restarting. The client reconnects. */
	RESTART = 1012,
	/** Relay cannot take the app right now. The client reconnects. */
	TRY_AGAIN = 1013,
	/** Another socket took over the link, such as a second tab. The client stops. */
	REPLACED = 4001,
	/** Relay refused what the app sent, such as its tool list. The client stops. */
	BAD_HELLO = 4400,
	/** No link has this link token. The client stops. */
	UNKNOWN_LINK = 4401,
	/** The page's origin is not under the project's Allowed origins. The client stops. */
	ORIGIN_REFUSED = 4403,
	/** The app did not introduce itself in time. The client reconnects. */
	HELLO_TIMEOUT = 4408,
	/** The link was revoked or expired. The client stops. */
	LINK_ENDED = 4410,
	/** The project is suspended. The client reconnects. */
	PROJECT_SUSPENDED = 4423,
	/** Too many sockets, messages or changes. The client reconnects. */
	TOO_MANY = 4429,
}

export const RELAY_FINAL_CLOSE_CODES: readonly number[] = [
	RelayCloseCodeEnum.REPLACED,
	RelayCloseCodeEnum.BAD_HELLO,
	RelayCloseCodeEnum.UNKNOWN_LINK,
	RelayCloseCodeEnum.ORIGIN_REFUSED,
	RelayCloseCodeEnum.LINK_ENDED,
];

/** Why Relay refused to create a link. */
export enum RelayApiErrorCodeEnum {
	/** The request does not match the API. */
	INVALID_REQUEST = "invalid-request",
	/** The project key is missing, unknown, revoked or expired. */
	KEY_INVALID = "key-invalid",
	/** The route needs a secret key. */
	KEY_NOT_ALLOWED = "key-not-allowed",
	/** A secret key was sent from a browser. */
	SECRET_KEY_IN_BROWSER = "secret-key-in-browser",
	/** The page's origin is not under the project's Allowed origins. */
	ORIGIN_NOT_ALLOWED = "origin-not-allowed",
	/** The project creates links with its secret key only. */
	SECRET_ONLY = "secret-only",
	/** The project is suspended. */
	PROJECT_SUSPENDED = "project-suspended",
	/** The project is closed. */
	PROJECT_CLOSED = "project-closed",
	/** No link of this project has this id. */
	LINK_NOT_FOUND = "link-not-found",
	/** The link is already revoked or expired. */
	LINK_REVOKED = "link-revoked",
	/** The request body is too large. */
	BODY_TOO_LARGE = "body-too-large",
	/** Too many requests. Wait, then try again. */
	RATE_LIMITED = "rate-limited",
	/** Relay cannot answer right now. Try again shortly. */
	UNAVAILABLE = "unavailable",
}

/** A link API error code. Relay may add codes, so handle a value the enum does not have. */
export type RelayApiErrorCode = RelayApiErrorCodeEnum | (string & {});

/** Where the app's connection stands. */
export enum RelayStatusEnum {
	/** Opening the first socket. */
	CONNECTING = "connecting",
	/** Connected: assistants can call the tools. */
	READY = "ready",
	/** The socket dropped; the client opens another on its own. */
	RECONNECTING = "reconnecting",
	/** Stopped for good, by the app or by Relay. */
	CLOSED = "closed",
}
