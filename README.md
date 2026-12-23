<p align="center">
  <img src="media/logo.svg" alt="Relay" width="96" height="96">
</p>

# @mbalawi/relay

Let AI assistants call tools in your app, with no server to run.

The app opens one outbound WebSocket to [Relay](https://mbalawi.com/relay) and registers its tools. Each person who uses the app gets a private MCP address to add to Claude, Claude Code or another MCP client. Relay forwards calls and results, and stores neither.

```sh
bun add @mbalawi/relay zod
```

npm, pnpm and yarn work the same way. `zod` is optional: without it, describe a tool's input with a plain JSON Schema object.

## Use

Create a project in the [console](https://mbalawi.com/console/relay) and copy its publishable key (`mbp_…`). The console shows the key once. If you lose it, roll it there for a new one.

Save this as `notes.mjs`, with your key in it. It creates a link on the first run and keeps it in `link.json`, so the address stays the same. That file holds secrets: keep it out of git.

```js
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createLink, createRelayApp, tool } from "@mbalawi/relay";
import { z } from "zod";

// Create the link once and keep it: every new link has a new address.
if (!existsSync("link.json")) {
  const link = await createLink({ key: "mbp_your_publishable_key", label: "Laptop" });

  writeFileSync("link.json", JSON.stringify(link), { mode: 0o600 });
}

const { linkToken } = JSON.parse(readFileSync("link.json", "utf8"));
const notes = ["Buy milk", "Call the bank on Sunday"];

const searchNotes = tool({
  name: "search_notes",
  description: "Search the person's notes and return the ones that match.",
  input: z.object({ query: z.string().min(1).describe("Words to look for") }),
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  handler: ({ query }) => {
    const found = notes.filter((note) => note.toLowerCase().includes(query.toLowerCase()));

    return found.length === 0 ? "No note matches." : found.join("\n");
  },
});

createRelayApp({
  linkToken,
  app: { name: "Notes", version: "1.0.0" },
  tools: [searchNotes],
  onReady: (state) => console.log("Add this address to your assistant:", state.mcpUrl),
  onCall: (call) => console.log("Called:", call.tool, call.arguments),
  onClose: (event) => console.log("Closed:", event.code, event.reason),
  onError: (error) => console.error(error),
});
```

```sh
bun notes.mjs    # or: node notes.mjs
```

Add the printed address to your assistant and ask it to search your notes. In Claude Code:

```sh
claude mcp add --transport http notes <address>
```

- **In a browser**, list the page's origin (such as `https://app.example.com` or `http://localhost:3000`) under Allowed origins in the project's settings. An empty list refuses every browser. Bun and Node.js send no origin and need no entry.
- **Create one link per person and device**, once, and keep it in the platform's secure storage: `linkToken` and `mcpUrl` are returned only then. On the next start, pass the saved `linkToken`.
- **The address is a credential.** Anyone who has it can call the tools while the app is open.
- **Create links on a server** when you have one, with the project's secret key (`mbk_…`). Relay refuses a secret key sent from a browser.

## Tools

- `input` takes a zod 4 schema, any schema that implements Standard JSON Schema, or a plain JSON Schema object of type `object`. With a schema library the arguments are checked and typed before the handler runs, and wrong arguments answer the assistant with an error that names each problem. With a plain JSON Schema they reach the handler unchecked: check them yourself.
- `annotations` needs `readOnlyHint`, `destructiveHint` and `openWorldHint`. Assistants treat a tool without them as a write.
- A handler returns a string, or `{ content, structuredContent?, isError? }`. A tool with `output` must return `structuredContent`.
- Throw `RelayToolError` to show the assistant a message. Any other error a `tool` handler throws reaches the assistant only as "the tool failed", so an internal detail never leaves the app; `onError` gets it as a `RelayHandlerError` with the original in `cause`. An `McpServer` does not work this way: see [below](#an-existing-mcp-server).
- `call.signal` aborts when the assistant cancels, the call times out or the socket closes. An answer after that is dropped.
- A result over the link's `resultMaxBytes` is not sent; the assistant gets an error that names the size.

## Controls and events

| Member | What it does |
| --- | --- |
| `app.state` | `{ status, linkId, paused, mcpUrl, limits, closeCode }` |
| `app.updateTools(tools, instructions?)` | Replaces the tool list. When Relay refuses the new one, the last accepted tools answer again |
| `app.pause()`, `app.resume()` | Stop calls on this link, and take them again |
| `app.rotate()` | Gives the link a new address and resolves to it; the old one stops working |
| `app.revoke()` | Ends the link for good |
| `app.close()` | Closes the socket and stops reconnecting; the link stays |
| `onReady(state)` | Relay accepted the socket, after every reconnect too |
| `onState(state)` | Something in `app.state` changed |
| `onCall(call)` | A tool is about to run |
| `onClose({ code, reason, reconnectInMs })` | The socket closed; `reconnectInMs` is `null` when the client stopped for good |
| `onError(error)` | A `RelayHandlerError`, a `RelayProtocolError` (Relay refused a message), a `RelayClosedError` (close code 4400), or a `RelayCommandError` or `RelayCommandTimeoutError` for a tool list that changed while disconnected and was sent on connect |

Every command settles. It rejects with:

- `RelayCommandError` when Relay refuses it, with a `code`.
- `RelayNotConnectedError` when the socket is down, or closes before Relay answers.
- `RelayCommandTimeoutError` when Relay does not answer within 15 seconds.

When `rotate()` or `revoke()` times out, or the socket closes before the answer, the outcome is unknown: Relay may have applied it. The next ready state carries the current address, so read `state.mcpUrl` in `onReady` or `onState` before you show an address again. If the revoke was applied, the socket closes with `4410`.

A tool list that was not answered stays: the new tools answer calls, and the client offers the list again after the next reconnect. A removed tool stops at once.

Relay may add error codes, cancel reasons, assistants and network hints. Those values are typed as the known ones or any other string: handle the ones you know and keep a default.

## Connect with a code

A person can also connect Claude, Claude Code or ChatGPT without a private address. The app shows its own address and a code. The person adds the address to the assistant, types the code on the page that opens, and presses Allow in the app.

It is on in a new project; "Let assistants connect with a code" in the project's settings switches it. Nothing is asked, and no code exists, until the app calls `startPairing()`.

```ts
import { createRelayApp, type RelayAppTool, RelayPairNetworkEnum } from "@mbalawi/relay";

export const connectWithCode = (linkToken: string, tools: RelayAppTool[]) => {
  const app = createRelayApp({
    linkToken,
    app: { name: "Notes", version: "1.0.0" },
    tools,
    onPairRequest: (request) => {
      const caution =
        request.network === RelayPairNetworkEnum.DIFFERENT
          ? " The code was typed on another network, so someone else may have it."
          : "";

      if (confirm(`Let ${request.client} use this app?${caution}`)) {
        request.allow();
      } else {
        request.deny();
      }
    },
    onConnections: (connections) => console.log("Connected assistants:", connections),
  });

  // Call this when the person presses "Connect an assistant".
  const connectAssistant = async () => {
    const { code, pairUrl, expiresAt } = await app.startPairing();

    console.log(`Add ${pairUrl} to your assistant, then type ${code} before ${expiresAt}.`);
  };

  return { app, connectAssistant };
};
```

- A code works once, for 10 minutes. A new `startPairing()` replaces it. It rejects with `RelayCommandError` and the code `pairing-off` when the project does not allow it, and with `RelayNotConnectedError` before the app is ready.
- Show a caution when `network` is `different`. Never present `same` as proof of safety.
- Only the first `allow()` or `deny()` counts. Without `onPairRequest` the client denies every request itself. `stopPairing()` denies the open ones too, until the next `startPairing()`.
- A code and an unanswered request survive a dropped connection, but not a restart of Relay (close code 1012): call `startPairing()` again. After a drop, a live code comes back through `onPairCode`. The client never asks twice about one request.
- `listConnections()` returns the connected assistants and `revokeConnection(connectionId)` removes one. The others and the private address keep working.

## Reconnecting

The client reconnects after a drop: after 1 second, then doubling up to 30, with jitter. It pings every 20 seconds and reconnects when Relay sends nothing for 90.

It stops for good on these close codes. Call `createRelayApp` again to start over.

| Code | Why | What to do |
| --- | --- | --- |
| 4001 | Another socket took over the link, such as a second tab | Connect again when the person wants this one |
| 4400 | Relay refused what the app sent, such as its tool list; also reaches `onError` | Fix the app |
| 4401 | No link has this link token | Create a new link |
| 4403 | The page's origin is not under Allowed origins | Add it in the project's settings |
| 4410 | The link was revoked or expired | Create a new link |

## An existing MCP server

`@mbalawi/relay/mcp` connects an `McpServer` from `@modelcontextprotocol/server` 2.x, and is structurally compatible with the 1.x `McpServer` from `@modelcontextprotocol/sdk`.

```sh
bun add @mbalawi/relay @modelcontextprotocol/server zod
```

```ts
import { createRelayTransport } from "@mbalawi/relay/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export const connectServer = async (linkToken: string) => {
  const server = new McpServer({ name: "Notes", version: "1.0.0" });

  server.registerTool(
    "echo",
    {
      description: "Repeat text.",
      inputSchema: z.object({ text: z.string() }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async ({ text }) => ({ content: [{ type: "text", text }] }),
  );

  const transport = createRelayTransport({
    linkToken,
    onReady: (state) => console.log("Add this address to your assistant:", state.mcpUrl),
    onError: (error) => console.error(error),
  });

  await server.connect(transport);

  return transport;
};
```

- The app's name, version, instructions and tools come from the server. The transport sends the new list when the server's tools change.
- A tool without a hint gets the MCP default: a destructive write to an open world. Set all three.
- **Catch errors in your handlers.** `McpServer` catches whatever a handler throws and sends its message to the assistant, so a password in an error text gets out. `onError` never hears of it. Return a message you wrote, with `isError: true`.
- Relay carries tools only. A request from the server to the assistant, such as sampling, answers `-32601`.
- The transport has the controls, pairing members and events of an app. A close the client does not reconnect after reaches the server's `onerror` as `RelayClosedError`.

## Another language

The protocol is on the [docs](https://mbalawi.com/relay/docs). The package holds sample frames to test a client against: `@mbalawi/relay/wire-samples.json`, with frames the app sends, frames Relay sends, and frames to ignore.

## Use with AI

The package ships an [Agent Skill](https://agentskills.io) in `skills/relay/`, so coding agents write working code with it. After an install it is at `node_modules/@mbalawi/relay/skills/relay/`.

Docs: [mbalawi.com/relay/docs](https://mbalawi.com/relay/docs). Runnable apps: [examples](examples/README.md).

## Requirements

A browser, Bun, or Node.js 22.12 or newer: anywhere a global `WebSocket` and `fetch` exist. No runtime dependencies.

## Contributing

You need Bun 1.4 or newer. Node.js is optional; the smoke check uses it when it is there.

```sh
bun install
bun run verify   # types, lint, tests, build, the packed tarball, and a clean install of it
bun run fix      # Oxlint fixes and Oxfmt formatting
```

A user-visible change updates `README.md`, `skills/relay/` and `CHANGELOG.md`; `CLAUDE.md` has the full rules.

## License

MIT. Not affiliated with Anthropic or OpenAI.
