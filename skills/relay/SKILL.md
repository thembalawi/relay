---
name: relay
description: Writes correct code with @mbalawi/relay, the client that lets AI assistants such as Claude and Claude Code call tools inside an app with no server to run. Use when an app, a browser page, an extension or a script should expose tools to a person's assistant, get a private MCP address, connect assistants with a code, pause, replace or revoke that access, or when an existing McpServer should be reachable from the web without hosting it.
license: MIT
---

# @mbalawi/relay

The app opens one outbound WebSocket to Relay and registers its tools. Each person gets a private MCP address to add to an assistant. Relay forwards each call to the app and its answer back. The client runs in browsers, Bun and Node.js 22.12 or newer, and has no runtime dependency.

## Install

```sh
bun add @mbalawi/relay zod
```

npm, pnpm and yarn work the same way. `zod` 4.2 or newer is optional: without it, describe a tool's input with a plain JSON Schema object. The person needs a project and its publishable key (`mbp_…`) from https://mbalawi.com/console/relay; never invent one. The console shows a key once; a lost one is rolled there.

## A first app

Save it as `notes.mjs` and run `bun notes.mjs` or `node notes.mjs`. A `.ts` file needs Bun or a newer Node.js than 22.12. `link.json` holds secrets: keep it out of git.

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

## Rules

1. **One link per person and device.** Call `createLink` once, the first time the person turns the feature on, and store the whole result in the platform's secure storage: every new link has a new address. `linkToken` and `mcpUrl` are returned only then. On the next start, pass the stored `linkToken` to `createRelayApp`. Create a new link only after close code 4401 or 4410.
2. **Browsers need their origin listed.** The page's origin must be under Allowed origins in the project's settings. An empty list refuses every browser. A refusal is `RelayApiError` with `origin-not-allowed` from `createLink`, or close code 4403. Bun and Node.js send no origin.
3. **Keys.** The publishable key (`mbp_`) may ship in an app. The secret key (`mbk_`) stays on a server: Relay refuses it from a browser. Never log a key, a `linkToken` or an `mcpUrl`: each one is a credential.
4. **Hints are required.** Every tool sets `readOnlyHint`, `destructiveHint` and `openWorldHint`, truthfully. Assistants ask before a tool that is not read-only.
5. **Check arguments.** With zod, or another schema that implements Standard JSON Schema, they are checked and typed before the handler runs. With a plain JSON Schema object they arrive unchecked: validate them in the handler.
6. **Errors in a `tool` handler.** Throw `RelayToolError` with a message the assistant may read. Anything else reaches the assistant only as "the tool failed", and `onError` as a `RelayHandlerError` whose `cause` is the original. Always pass `onError`. An `McpServer` handler is different: see below.
7. **Stop early.** Pass `call.signal` to work that can be cancelled. An answer after it aborts is dropped.
8. **Commands wait for `ready`.** `pause`, `resume`, `rotate`, `revoke`, `startPairing` and `revokeConnection` reject with `RelayNotConnectedError` while the socket is down, so call them from a button that is enabled when `state.status` is `ready`. They also reject with `RelayCommandError` (refused) and `RelayCommandTimeoutError` (no answer in 15 s).
9. **An unanswered `rotate` or `revoke` is unknown, not failed.** Do not retry blindly. The next ready state carries the current address in `state.mcpUrl`; a revoke that was applied closes the socket with 4410.
10. **Stopped means stopped.** When `onClose` gives `reconnectInMs: null` the client does not reconnect. 4001: another tab took over, so offer a button. 4400: Relay refused what the app sent, so fix the app. 4401 and 4410: create a new link. 4403: list the origin. Never reconnect in a loop yourself.
11. **Unknown values.** Error codes, cancel reasons, assistants and network hints may be strings the enums do not have. Keep a default branch, and show an unknown assistant's name as it came.

## Connect with a code

For Claude, Claude Code and ChatGPT, instead of the private address. It is on in a new project; "Let assistants connect with a code" in the project's settings switches it. Nothing is asked until the app calls `startPairing()`.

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

Never call `request.allow()` without the person pressing Allow. Show a caution when `network` is `different`, and never present `same` as proof of safety. Without `onPairRequest` the client denies every request, and `stopPairing()` denies the open ones too. A code survives a dropped connection, not a restart of Relay (close code 1012): call `startPairing()` again.

## An existing McpServer

Install `@modelcontextprotocol/server` 2.x too.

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

**Catch errors in every handler here.** `McpServer` catches what a handler throws and sends its message to the assistant, and `onError` never fires. Return a message you wrote, with `isError: true`.

Relay carries tools only: sampling, elicitation and roots answer `-32601`.

## Reference

[references/api.md](references/api.md) has every function, option, event, error, enum and type of this version. Read it before using a name that is not above.
