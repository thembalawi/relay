import type { RelayJsonObject } from "../src/frames";
import type { RelayRuntime, RelaySocketHandlers } from "../src/runtime";

export interface FakeRelaySocket {
	url: string;
	sent: RelayJsonObject[];
	closedWith: number | null;
	open: () => void;
	receive: (frame: unknown) => void;
	receiveText: (text: string) => void;
	drop: (code: number, reason?: string) => void;
}

export interface FakeRelayRuntime {
	runtime: RelayRuntime;
	sockets: FakeRelaySocket[];
	last: () => FakeRelaySocket;
	advance: (ms: number) => void;
	now: () => number;
	setRandom: (value: number) => void;
}

interface FakeTimer {
	id: number;
	at: number;
	callback: () => void;
}

export const createFakeRelayRuntime = (): FakeRelayRuntime => {
	const sockets: FakeRelaySocket[] = [];
	let timers: FakeTimer[] = [];
	let clock = 0;
	let timerCount = 0;
	let randomValue = 0.5;

	const connect = (url: string, handlers: RelaySocketHandlers) => {
		const socket: FakeRelaySocket = {
			url,
			sent: [],
			closedWith: null,
			open: () => handlers.open(),
			receive: (frame) => handlers.message(JSON.stringify(frame)),
			receiveText: (text) => handlers.message(text),
			drop: (code, reason) => handlers.close(code, reason ?? ""),
		};

		sockets.push(socket);

		return {
			send: (text: string) => {
				socket.sent.push(JSON.parse(text) as RelayJsonObject);
			},
			close: (code: number) => {
				socket.closedWith = code;
			},
		};
	};

	const schedule = (callback: () => void, delayMs: number) => {
		timerCount += 1;

		const id = timerCount;

		timers.push({ id, at: clock + delayMs, callback });

		return () => {
			timers = timers.filter((timer) => timer.id !== id);
		};
	};

	const advance = (ms: number) => {
		const target = clock + ms;

		while (true) {
			const due = timers
				.filter((timer) => timer.at <= target)
				.sort((a, b) => a.at - b.at || a.id - b.id)[0];

			if (due === undefined) {
				break;
			}

			timers = timers.filter((timer) => timer.id !== due.id);
			clock = due.at;
			due.callback();
		}

		clock = target;
	};

	return {
		runtime: { connect, schedule, now: () => clock, random: () => randomValue },
		sockets,
		last: () => {
			const socket = sockets.at(-1);

			if (socket === undefined) {
				throw new Error("no socket was opened");
			}

			return socket;
		},
		advance,
		now: () => clock,
		setRandom: (value) => {
			randomValue = value;
		},
	};
};
