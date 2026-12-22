import type { RelayApiErrorCode, RelayCancelReason, RelayFrameErrorCode } from "./enums";

/** The reason on an aborted `call.signal`. */
export class RelayCancelledError extends Error {
	/** Why Relay cancelled the call, or `null` when the socket closed. */
	readonly reason: RelayCancelReason | null;

	constructor(reason: RelayCancelReason | null) {
		super(
			reason === null
				? "the connection to relay closed during the call"
				: `relay cancelled the call: ${reason}`,
		);
		this.name = "RelayCancelledError";
		this.reason = reason;
	}
}

/** Throw it in a handler to show its message to the assistant. */
export class RelayToolError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RelayToolError";
	}
}

/** `createLink` was refused. */
export class RelayApiError extends Error {
	/** The HTTP status. */
	readonly status: number;

	/** Relay's error code, or `null` when the answer carried none. */
	readonly code: RelayApiErrorCode | null;

	constructor(status: number, code: RelayApiErrorCode | null, message: string) {
		super(message);
		this.name = "RelayApiError";
		this.status = status;
		this.code = code;
	}
}

/** A command was called while the socket is down, or the socket closed before Relay answered it. */
export class RelayNotConnectedError extends Error {
	constructor(message = "relay is not connected") {
		super(message);
		this.name = "RelayNotConnectedError";
	}
}

/** Relay refused a command. */
export class RelayCommandError extends Error {
	/** Why Relay refused it. */
	readonly code: RelayFrameErrorCode;

	constructor(code: RelayFrameErrorCode, message: string) {
		super(message);
		this.name = "RelayCommandError";
		this.code = code;
	}
}

/** Relay did not answer a command in time. The command may or may not have been applied. */
export class RelayCommandTimeoutError extends Error {
	constructor(seconds: number) {
		super(`relay did not answer within ${seconds} s; the command may still have been applied`);
		this.name = "RelayCommandTimeoutError";
	}
}

/** A tool or the tool list breaks a limit: a schema that is not an object, a name used twice, a list too large. */
export class RelayManifestError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RelayManifestError";
	}
}

/** Relay refused a message from the app that no command is waiting on. */
export class RelayProtocolError extends Error {
	/** The id of the refused message, or `null` when it had none. */
	readonly id: string | null;

	/** Why Relay refused it. */
	readonly code: RelayFrameErrorCode;

	constructor(id: string | null, code: RelayFrameErrorCode, message: string) {
		super(message);
		this.name = "RelayProtocolError";
		this.id = id;
		this.code = code;
	}
}

/** A tool's handler threw something other than a `RelayToolError`. The assistant saw only "the tool failed". */
export class RelayHandlerError extends Error {
	/** What the handler threw. */
	override readonly cause: unknown;

	/** The tool's name. */
	readonly tool: string;

	constructor(tool: string, cause: unknown) {
		super(`the handler of ${tool} failed`);
		this.name = "RelayHandlerError";
		this.tool = tool;
		this.cause = cause;
	}
}

/** Relay closed the link with a code the client does not reconnect after. */
export class RelayClosedError extends Error {
	/** The close code. */
	readonly closeCode: number;

	constructor(closeCode: number, reason: string) {
		super(
			reason.length > 0
				? `relay closed the link with ${closeCode}: ${reason}`
				: `relay closed the link with ${closeCode}`,
		);
		this.name = "RelayClosedError";
		this.closeCode = closeCode;
	}
}
