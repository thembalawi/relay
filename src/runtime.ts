export interface RelaySocketHandlers {
	open: () => void;
	message: (text: string) => void;
	close: (code: number, reason: string) => void;
}

export interface RelaySocket {
	send: (text: string) => void;
	close: (code: number, reason: string) => void;
}

export interface RelayRuntime {
	connect: (url: string, handlers: RelaySocketHandlers) => RelaySocket;
	schedule: (callback: () => void, delayMs: number) => () => void;
	now: () => number;
	random: () => number;
}

const ABNORMAL_CLOSE = 1006;

const connectWebSocket = (url: string, handlers: RelaySocketHandlers): RelaySocket => {
	let socket: WebSocket;

	try {
		socket = new WebSocket(url);
	} catch (error) {
		const reason = error instanceof Error ? error.message : "could not open the socket";

		queueMicrotask(() => handlers.close(ABNORMAL_CLOSE, reason));

		return { send: () => {}, close: () => {} };
	}

	socket.onopen = () => handlers.open();

	socket.onmessage = (event) => {
		if (typeof event.data === "string") {
			handlers.message(event.data);
		}
	};

	socket.onclose = (event) => handlers.close(event.code, event.reason);

	return {
		send: (text) => {
			if (socket.readyState === WebSocket.OPEN) {
				socket.send(text);
			}
		},
		close: (code, reason) => {
			if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
				socket.close(code, reason);
			}
		},
	};
};

const schedule = (callback: () => void, delayMs: number) => {
	const timer = setTimeout(callback, delayMs);

	return () => clearTimeout(timer);
};

export const RELAY_DEFAULT_RUNTIME: RelayRuntime = {
	connect: connectWebSocket,
	schedule,
	now: () => Date.now(),
	random: () => Math.random(),
};
