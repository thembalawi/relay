import {
	createLink,
	createRelayApp,
	RelayApiError,
	RelayApiErrorCodeEnum,
	type RelayApp,
	type RelayAppTool,
	type RelayAssistantConnection,
	RelayCloseCodeEnum,
	type RelayCloseEvent,
	RelayCommandError,
	RelayCommandTimeoutError,
	RelayFrameErrorCodeEnum,
	RelayHandlerError,
	type RelayLink,
	RelayNotConnectedError,
	type RelayOAuthClient,
	RelayOAuthClientEnum,
	type RelayPairCode,
	RelayPairNetworkEnum,
	type RelayPairRequest,
	type RelayState,
	RelayStatusEnum,
	tool,
} from "@mbalawi/relay";
import { z } from "zod";

const LINK_KEY = "relay-example-link";

const NOTES_KEY = "relay-example-notes";

const ACTIVITY_MAX = 50;

const ASSISTANT_NAMES: Record<string, string> = {
	[RelayOAuthClientEnum.CLAUDE]: "Claude",
	[RelayOAuthClientEnum.CLAUDE_CODE]: "Claude Code",
	[RelayOAuthClientEnum.CHATGPT]: "ChatGPT",
};

const STOPPED_TEXTS: Record<number, string> = {
	[RelayCloseCodeEnum.REPLACED]: "Another tab or window took over this link.",
	[RelayCloseCodeEnum.UNKNOWN_LINK]: "Relay does not know this link. Use a new one.",
	[RelayCloseCodeEnum.LINK_ENDED]: "This link was ended or has expired. Use a new one.",
	[RelayCloseCodeEnum.ORIGIN_REFUSED]: `Add ${location.origin} under Allowed origins in the project's settings, then connect again.`,
};

const WAITING_TEXTS: Record<number, string> = {
	[RelayCloseCodeEnum.RESTART]: "Relay is restarting.",
	[RelayCloseCodeEnum.TRY_AGAIN]: "Relay is busy.",
	[RelayCloseCodeEnum.PROJECT_SUSPENDED]: "The project is suspended.",
	[RelayCloseCodeEnum.TOO_MANY]: "Relay got too many requests from here.",
};

/** Closes a new socket for the same link can recover from. */
const RECOVERABLE: readonly number[] = [
	RelayCloseCodeEnum.REPLACED,
	RelayCloseCodeEnum.BAD_HELLO,
	RelayCloseCodeEnum.ORIGIN_REFUSED,
];

const byId = (id: string): HTMLElement => {
	const element = document.getElementById(id);

	if (element === null) {
		throw new Error(`the page has no #${id}`);
	}

	return element;
};

const buttonById = (id: string): HTMLButtonElement => {
	const element = byId(id);

	if (!(element instanceof HTMLButtonElement)) {
		throw new Error(`#${id} is not a button`);
	}

	return element;
};

const make = (tag: string, text = "", className = ""): HTMLElement => {
	const element = document.createElement(tag);

	element.textContent = text;
	element.className = className;

	return element;
};

const buttonOf = (text: string, onPress: (button: HTMLButtonElement) => void, className = "") => {
	const button = make("button", text, className) as HTMLButtonElement;

	button.type = "button";
	button.addEventListener("click", () => onPress(button));

	return button;
};

const show = (id: string, visible: boolean) => {
	byId(id).hidden = !visible;
};

const say = (id: string, text: string, failed = false) => {
	const element = byId(id);

	element.textContent = text;
	element.classList.toggle("failed", failed);
};

const assistantNameOf = (client: RelayOAuthClient): string => {
	return ASSISTANT_NAMES[client] ?? client;
};

const timeOf = (at: string | number): string => {
	return new Date(at).toLocaleTimeString();
};

const failureTextOf = (error: unknown): string => {
	if (error instanceof RelayApiError) {
		return error.code === RelayApiErrorCodeEnum.ORIGIN_NOT_ALLOWED
			? `Relay refused this page. Add ${location.origin} under Allowed origins in the project's settings.`
			: `${error.message} (${error.code ?? error.status})`;
	}

	if (error instanceof RelayCommandError) {
		return error.code === RelayFrameErrorCodeEnum.PAIRING_OFF
			? 'Switch on "Let assistants connect with a code" in the project\'s settings, then try again.'
			: `Relay refused: ${error.message} (${error.code})`;
	}

	if (error instanceof RelayCommandTimeoutError) {
		return "Relay did not answer. The change may still have been made.";
	}

	if (error instanceof RelayNotConnectedError) {
		return "The connection dropped before Relay answered. The change may still have been made.";
	}

	if (error instanceof TypeError) {
		return `Relay could not be reached. Check your connection, and that ${location.origin} is under Allowed origins.`;
	}

	return error instanceof Error ? error.message : String(error);
};

const activityOf = (title: string, detail: string, failed = false) => {
	const line = make("li", "", failed ? "failed" : "");
	const text = make("span");
	const small = make("small", detail);

	text.append(make("strong", title), small);
	line.append(text, make("small", timeOf(Date.now())));

	const list = byId("activity");

	list.querySelector(".empty")?.remove();
	list.prepend(line);

	while (list.childElementCount > ACTIVITY_MAX) {
		list.lastElementChild?.remove();
	}

	return {
		finish: (outcome: string) => {
			small.textContent = `${detail} · ${outcome}`;
		},
	};
};

const savedNotes = localStorage.getItem(NOTES_KEY);

const notes =
	savedNotes === null
		? ["Buy milk", "Call the bank on Sunday"]
		: (JSON.parse(savedNotes) as string[]);

const showNotes = () => {
	byId("notes").replaceChildren(...notes.map((note) => make("li", note)));
};

const running = new Map<string, ReturnType<typeof activityOf>>();

/** The same tool, with the outcome of each call on the page. */
const logged = (item: RelayAppTool): RelayAppTool => ({
	...item,
	run: async (args, call) => {
		const result = await item.run(args, call);
		const text = result.content.map((part) => (part.type === "text" ? part.text : part.type));

		running
			.get(call.id)
			?.finish(`${result.isError === true ? "refused" : "answered"} "${text.join(" ")}"`);
		running.delete(call.id);

		return result;
	},
});

const tools = [
	tool({
		name: "list_notes",
		title: "List notes",
		description: "List every note in the app.",
		input: z.object({}),
		annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
		handler: () => notes.join("\n"),
	}),
	tool({
		name: "add_note",
		title: "Add a note",
		description: "Add one note to the app. The person sees it at once.",
		input: z.object({ text: z.string().min(1).max(200).describe("The note") }),
		annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
		handler: ({ text }) => {
			notes.push(text);
			localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
			showNotes();

			return "Added.";
		},
	}),
].map(logged);

let app: RelayApp | null = null;
let code: RelayPairCode | null = null;
let lastClose: RelayCloseEvent | null = null;
let retryAt = 0;

/** The requests on the page, each with what takes it off. */
const asking = new Map<string, () => void>();

/** The assistant just allowed, until the connection list shows it. */
let expected: { client: RelayOAuthClient; known: string[] } | null = null;

let pressed: HTMLElement | null = null;

/** Where focus goes when the pressed button is gone. */
let pressedNear: string | null = null;

const canFocus = (element: Element): boolean => {
	return element.checkVisibility() && !element.matches(":disabled");
};

/** A button that was pressed may be disabled or gone by now: put the keyboard back somewhere useful. */
const keepFocus = () => {
	const active = document.activeElement;

	if (pressed === null || (active !== null && active !== document.body && canFocus(active))) {
		return;
	}

	const next = [
		pressed,
		...(pressedNear === null ? [] : [byId(pressedNear)]),
		...["connect-again", "forget", "key", "copy-address"].map(byId),
	];

	next.find(canFocus)?.focus();
};

const commandTextOf = (name: string, address: string): string => {
	return `claude mcp add --transport http ${name} ${address}`;
};

const savedLinkOf = (): RelayLink | null => {
	const saved = localStorage.getItem(LINK_KEY);

	return saved === null ? null : (JSON.parse(saved) as RelayLink);
};

/** One button: Start, then Stop while a code or a request is open. */
const showPairButton = () => {
	byId("pair").textContent = code !== null || asking.size > 0 ? "Stop" : "Start";
};

const showCode = (next: RelayPairCode | null) => {
	code = next;
	show("pair-code", code !== null);
	showPairButton();
	byId("pair-url").textContent = code?.pairUrl ?? "";
	byId("pair-command").textContent = commandTextOf("relay-code", code?.pairUrl ?? "");
	byId("pair-text").textContent = code?.code ?? "";
	showExpiry();
};

const showExpiry = () => {
	if (code === null) {
		return;
	}

	const seconds = Math.ceil((Date.parse(code.expiresAt) - Date.now()) / 1000);

	if (seconds <= 0) {
		showCode(null);
		say("pair-message", "The code expired. Press Start for a new one.");

		return;
	}

	const minutes = Math.floor(seconds / 60);

	byId("pair-expiry").textContent =
		`Works once. Expires in ${minutes}:${String(seconds % 60).padStart(2, "0")}.`;
};

const askToAllow = (request: RelayPairRequest) => {
	const name = assistantNameOf(request.client);
	const card = make("div", "", "request");
	const buttons = make("div", "", "row");
	const expiry = setTimeout(
		() => {
			takeOff();
			say("pair-message", `The request from ${name} expired.`);
		},
		Math.max(0, Date.parse(request.expiresAt) - Date.now()),
	);
	const takeOff = () => {
		clearTimeout(expiry);
		card.remove();
		asking.delete(request.requestId);
		showPairButton();
		keepFocus();
	};
	const answer = (allow: boolean) => {
		takeOff();

		if (allow) {
			expected = {
				client: request.client,
				known: (app?.listConnections() ?? []).map((connection) => connection.connectionId),
			};
			request.allow();
		} else {
			request.deny();
		}

		say("pair-message", allow ? `Allowed. ${name} is connecting.` : `Denied ${name}.`);
		activityOf(allow ? "Allowed an assistant" : "Denied an assistant", name);
	};

	card.append(make("strong", `${name} wants to connect`));

	if (request.network === RelayPairNetworkEnum.DIFFERENT) {
		card.append(
			make(
				"p",
				"The code was typed on another network than this page's. Allow only if that was you.",
				"caution",
			),
		);
	} else {
		card.append(make("p", "Allow only if you typed the code yourself."));
	}

	buttons.append(
		buttonOf("Allow", () => answer(true), "main"),
		buttonOf("Deny", () => answer(false)),
	);
	card.append(buttons);
	byId("requests").append(card);
	asking.set(request.requestId, takeOff);
	// A code works once, and this one was just typed.
	showCode(null);
	say("pair-message", "");
};

const showAssistants = (connections: RelayAssistantConnection[]) => {
	const waited = expected;

	if (
		waited !== null &&
		connections.some(
			(connection) =>
				connection.client === waited.client && !waited.known.includes(connection.connectionId),
		)
	) {
		expected = null;
		say("pair-message", `${assistantNameOf(waited.client)} is connected.`);
	}

	const lines = connections.map((connection) => {
		const name = assistantNameOf(connection.client);
		const line = make("li");
		const text = make("span", name);

		text.append(make("small", `Last used ${new Date(connection.lastUsedAt).toLocaleString()}`));
		line.append(
			text,
			buttonOf("Remove", (button) => {
				void command(button, "pair-message", async (current) => {
					await current.revokeConnection(connection.connectionId);

					return `Removed ${name}.`;
				});
			}),
		);

		return line;
	});

	byId("assistants").replaceChildren(
		...(lines.length > 0 ? lines : [make("li", "None yet.", "hint")]),
	);
	keepFocus();
};

const statusTextOf = (state: RelayState): string => {
	switch (state.status) {
		case RelayStatusEnum.CONNECTING:
			return "Connecting";
		case RelayStatusEnum.READY:
			return state.paused ? "Paused" : "Connected";
		case RelayStatusEnum.RECONNECTING:
			return "Reconnecting";
		case RelayStatusEnum.CLOSED:
			return "Stopped";
	}
};

const showWaiting = () => {
	const seconds = Math.ceil((retryAt - Date.now()) / 1000);

	byId("waiting-when").textContent = seconds > 0 ? `Trying again in ${seconds} s.` : "Trying now.";
};

const waitingTextOf = (event: RelayCloseEvent): string => {
	const known = WAITING_TEXTS[event.code];

	if (known !== undefined) {
		return known;
	}

	if (event.reason !== "") {
		return `Relay said: ${event.reason}.`;
	}

	return navigator.onLine ? "The connection dropped." : "This device is offline.";
};

const showButtons = () => {
	const ready = app?.state.status === RelayStatusEnum.READY;

	for (const id of ["pause", "rotate", "revoke", "pair", "copy-address", "copy-address-command"]) {
		buttonById(id).disabled = !ready;
	}
};

const showState = (state: RelayState | null) => {
	const ready = state?.status === RelayStatusEnum.READY;
	const stopped = state?.status === RelayStatusEnum.CLOSED;

	byId("status-text").textContent = state === null ? "Not connected" : statusTextOf(state);
	byId("status").classList.toggle("live", ready && !state.paused);
	show("setup", state === null);
	show("stopped", stopped);
	show("connected", state !== null && !stopped);
	show("waiting", state?.status === RelayStatusEnum.RECONNECTING);
	showButtons();

	if (state === null) {
		keepFocus();

		return;
	}

	byId("address").textContent = state.mcpUrl ?? "Waiting for Relay";
	byId("address-command").textContent = commandTextOf("relay-notes", state.mcpUrl ?? "<address>");
	byId("pause").textContent = state.paused ? "Resume" : "Pause";

	if (stopped && lastClose !== null) {
		byId("stopped-text").textContent =
			STOPPED_TEXTS[lastClose.code] ??
			`Relay closed the link with ${lastClose.code}: ${lastClose.reason || "no reason given"}.`;
		show("connect-again", RECOVERABLE.includes(lastClose.code));
	}

	keepFocus();
};

const dropRequests = () => {
	for (const takeOff of [...asking.values()]) {
		takeOff();
	}
};

const connect = (link: RelayLink) => {
	lastClose = null;
	expected = null;
	showCode(null);
	showAssistants([]);
	dropRequests();
	say("address-message", "");
	say("link-message", "");
	say("pair-message", "");

	app = createRelayApp({
		linkToken: link.linkToken,
		socketUrl: link.socketUrl,
		app: { name: "Relay example", version: "1.0.0" },
		instructions: "A small notes app. Use list_notes to read the notes and add_note to add one.",
		tools,
		onState: showState,
		onCall: (call) => {
			const entry = activityOf(
				`${call.tool} from ${call.host?.name ?? "private address or unknown"}`,
				JSON.stringify(call.arguments),
			);

			running.set(call.id, entry);
			call.signal.addEventListener("abort", () => {
				entry.finish("cancelled");
				running.delete(call.id);
			});
		},
		onClose: (event) => {
			lastClose = event;

			if (event.reconnectInMs !== null) {
				retryAt = Date.now() + event.reconnectInMs;
				byId("waiting-why").textContent = waitingTextOf(event);
				showWaiting();
			}

			// Relay sends a code that is still live again. After a restart it has none.
			if (code !== null) {
				showCode(null);
				say("pair-message", "The connection dropped. If no code comes back, press Start.");
			}

			activityOf(
				`Connection closed with ${event.code}`,
				[
					event.reason,
					event.reconnectInMs === null
						? "stopped"
						: `trying again in ${Math.ceil(event.reconnectInMs / 1000)} s`,
				]
					.filter((part) => part !== "")
					.join(" · "),
				event.reconnectInMs === null,
			);
		},
		onError: (error) => {
			activityOf(
				error.name,
				error instanceof RelayHandlerError
					? `${error.message}: ${String(error.cause)}`
					: error.message,
				true,
			);
		},
		onPairCode: (next) => {
			showCode(next);
			say("pair-message", "");
		},
		onPairRequest: askToAllow,
		onConnections: showAssistants,
	});
	showState(app.state);
};

/** Run one command: the button waits, and the outcome shows beside it. */
const command = async (
	button: HTMLButtonElement,
	messageId: string,
	run: (current: RelayApp) => Promise<string>,
) => {
	const current = app;

	if (current === null) {
		return;
	}

	button.disabled = true;
	say(messageId, "Waiting for Relay");

	try {
		say(messageId, await run(current));
	} catch (error) {
		say(messageId, failureTextOf(error), true);
		activityOf(`${button.textContent} failed`, failureTextOf(error), true);
	} finally {
		button.disabled = false;
		showButtons();
		keepFocus();
	}
};

const onCommand = (
	id: string,
	messageId: string,
	run: (current: RelayApp) => Promise<string>,
	question = "",
) => {
	const button = buttonById(id);

	button.addEventListener("click", () => {
		if (question === "" || confirm(question)) {
			void command(button, messageId, run);
		}
	});
};

const onCopy = (id: string, sourceId: string) => {
	const button = buttonById(id);

	button.addEventListener("click", () => {
		void (async () => {
			try {
				await navigator.clipboard.writeText(byId(sourceId).textContent);
				button.textContent = "Copied";
			} catch {
				getSelection()?.selectAllChildren(byId(sourceId));
				button.textContent = "Selected";
			}

			setTimeout(() => {
				button.textContent = "Copy";
			}, 2000);
		})();
	});
};

onCopy("copy-address", "address");
onCopy("copy-address-command", "address-command");
onCopy("copy-pair-url", "pair-url");
onCopy("copy-pair-command", "pair-command");
onCopy("copy-pair-text", "pair-text");

onCommand("pause", "link-message", async (current) => {
	if (current.state.paused) {
		await current.resume();

		return "Taking calls again.";
	}

	await current.pause();

	return "Paused. Assistants are told so when they call.";
});

onCommand(
	"rotate",
	"address-message",
	async (current) => {
		await current.rotate();

		return "This is the new address. The old one stopped working.";
	},
	"Replace the address? Assistants that use the old one stop working.",
);

onCommand(
	"revoke",
	"link-message",
	async (current) => {
		await current.revoke();

		return "";
	},
	"End this link for good? Every assistant is disconnected.",
);

buttonById("pair").addEventListener("click", () => {
	if (code === null && asking.size === 0) {
		void command(buttonById("pair"), "pair-message", async (current) => {
			await current.startPairing();

			return "";
		});

		return;
	}

	app?.stopPairing();
	showCode(null);
	dropRequests();
	say("pair-message", "Stopped. Requests are denied until you press Start.");
});

byId("connect-again").addEventListener("click", () => {
	const link = savedLinkOf();

	if (link !== null) {
		connect(link);
	}
});

byId("forget").addEventListener("click", () => {
	localStorage.removeItem(LINK_KEY);
	app = null;
	showState(null);
});

byId("setup-form").addEventListener("submit", (event) => {
	event.preventDefault();

	const input = byId("key") as HTMLInputElement;
	const button = buttonById("create");

	button.disabled = true;
	say("setup-message", "Creating the link");

	void (async () => {
		try {
			const link = await createLink({ key: input.value.trim(), label: "Relay example" });

			localStorage.setItem(LINK_KEY, JSON.stringify(link));
			input.value = "";
			say("setup-message", "");
			connect(link);
		} catch (error) {
			say("setup-message", failureTextOf(error), true);
			activityOf("Create link failed", failureTextOf(error), true);
		} finally {
			button.disabled = false;
		}
	})();
});

document.addEventListener(
	"click",
	(event) => {
		const target = event.target instanceof Element ? event.target : null;

		pressed = target?.closest("button") ?? null;
		pressedNear = null;

		if (target?.closest("#assistants") != null) {
			pressedNear = "assistants-title";
		} else if (target?.closest("#requests") != null) {
			pressedNear = "pair";
		}
	},
	{ capture: true },
);

byId("origin").textContent = location.origin;
byId("activity").append(make("li", "Nothing yet.", "empty hint"));
showNotes();
setInterval(() => {
	showExpiry();
	showWaiting();
}, 1000);

const saved = savedLinkOf();

if (saved === null) {
	showState(null);
} else {
	connect(saved);
}
