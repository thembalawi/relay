import { describe, expect, test } from "bun:test";

import { RELAY_DEFAULT_RUNTIME } from "../src/runtime";

describe("the default runtime", () => {
	test("carries text both ways over a real WebSocket and reports the close code", async () => {
		const server = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch: (request, self) => {
				return self.upgrade(request) ? undefined : new Response(null, { status: 400 });
			},
			websocket: {
				message: (socket, text) => {
					socket.send(`echo ${String(text)}`);
					socket.close(4410, "revoked");
				},
			},
		});
		const events: unknown[] = [];

		await new Promise<void>((resolve) => {
			const socket = RELAY_DEFAULT_RUNTIME.connect(`ws://127.0.0.1:${server.port}`, {
				open: () => socket.send("hi"),
				message: (text) => events.push(text),
				close: (code, reason) => {
					events.push({ code, reason });
					resolve();
				},
			});
		});
		await server.stop(true);

		expect(events).toEqual(["echo hi", { code: 4410, reason: "revoked" }]);
	});

	test("reports an address no socket can open as a close, after connect returned", async () => {
		const closes: number[] = [];

		RELAY_DEFAULT_RUNTIME.connect("not a url", {
			open: () => {},
			message: () => {},
			close: (code) => closes.push(code),
		});

		expect(closes).toEqual([]);

		await Bun.sleep(0);

		expect(closes).toEqual([1006]);
	});
});
