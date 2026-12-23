# @mbalawi/relay API

Every name the package exports. `bun run skill` writes this file from the source.

## @mbalawi/relay

### Functions

#### `createRelayApp`

```ts
createRelayApp(options: RelayAppOptions): RelayApp
```

Connect the app to Relay and answer calls with its tools. It reconnects on its own.

#### `createLink`

```ts
createLink(options: RelayLinkOptions): Promise<RelayLink>
```

Create a link for one person and device. A refusal throws `RelayApiError`. A key with a space, a line break or another character no key has throws before anything is sent.

#### `tool`

```ts
tool<TInput extends RelayToolSchema>(definition: RelayToolDefinition<TInput>): RelayAppTool
```

Define a tool.

### Errors

#### `RelayApiError`

`createLink` was refused.

| Field | Type | What it is |
| --- | --- | --- |
| `status` | `number` | The HTTP status. |
| `code` | `RelayApiErrorCode \| null` | Relay's error code, or `null` when the answer carried none. |

#### `RelayCancelledError`

The reason on an aborted `call.signal`.

| Field | Type | What it is |
| --- | --- | --- |
| `reason` | `RelayCancelReason \| null` | Why Relay cancelled the call, or `null` when the socket closed. |

#### `RelayClosedError`

Relay closed the link with a code the client does not reconnect after.

| Field | Type | What it is |
| --- | --- | --- |
| `closeCode` | `number` | The close code. |

#### `RelayCommandError`

Relay refused a command.

| Field | Type | What it is |
| --- | --- | --- |
| `code` | `RelayFrameErrorCode` | Why Relay refused it. |

#### `RelayCommandTimeoutError`

Relay did not answer a command in time. The command may or may not have been applied.

#### `RelayHandlerError`

A tool's handler threw something other than a `RelayToolError`. The assistant saw only "the tool failed".

| Field | Type | What it is |
| --- | --- | --- |
| `cause` | `unknown` | What the handler threw. |
| `tool` | `string` | The tool's name. |

#### `RelayManifestError`

A tool or the tool list breaks a limit: a schema that is not an object, a name used twice, a list too large.

#### `RelayNotConnectedError`

A command was called while the socket is down, or the socket closed before Relay answered it.

#### `RelayProtocolError`

Relay refused a message from the app that no command is waiting on.

| Field | Type | What it is |
| --- | --- | --- |
| `id` | `string \| null` | The id of the refused message, or `null` when it had none. |
| `code` | `RelayFrameErrorCode` | Why Relay refused it. |

#### `RelayToolError`

Throw it in a handler to show its message to the assistant.

### Enums

#### `RelayApiErrorCodeEnum`

Why Relay refused to create a link.

| Member | Value | Meaning |
| --- | --- | --- |
| `INVALID_REQUEST` | `"invalid-request"` | The request does not match the API. |
| `KEY_INVALID` | `"key-invalid"` | The project key is missing, unknown, revoked or expired. |
| `KEY_NOT_ALLOWED` | `"key-not-allowed"` | The route needs a secret key. |
| `SECRET_KEY_IN_BROWSER` | `"secret-key-in-browser"` | A secret key was sent from a browser. |
| `ORIGIN_NOT_ALLOWED` | `"origin-not-allowed"` | The page's origin is not under the project's Allowed origins. |
| `SECRET_ONLY` | `"secret-only"` | The project creates links with its secret key only. |
| `PROJECT_SUSPENDED` | `"project-suspended"` | The project is suspended. |
| `PROJECT_CLOSED` | `"project-closed"` | The project is closed. |
| `LINK_NOT_FOUND` | `"link-not-found"` | No link of this project has this id. |
| `LINK_REVOKED` | `"link-revoked"` | The link is already revoked or expired. |
| `BODY_TOO_LARGE` | `"body-too-large"` | The request body is too large. |
| `RATE_LIMITED` | `"rate-limited"` | Too many requests. Wait, then try again. |
| `UNAVAILABLE` | `"unavailable"` | Relay cannot answer right now. Try again shortly. |

#### `RelayCancelReasonEnum`

Why Relay cancelled a call.

| Member | Value | Meaning |
| --- | --- | --- |
| `HOST` | `"host"` | The assistant cancelled it. |
| `TIMEOUT` | `"timeout"` | The call passed its deadline. |
| `RESTART` | `"restart"` | Relay is restarting. |

#### `RelayCloseCodeEnum`

The codes a socket closes with.

| Member | Value | Meaning |
| --- | --- | --- |
| `NORMAL` | `1000` | The app closed the socket. |
| `SERVER_ERROR` | `1011` | Relay failed. The client reconnects. |
| `RESTART` | `1012` | Relay is restarting. The client reconnects. |
| `TRY_AGAIN` | `1013` | Relay cannot take the app right now. The client reconnects. |
| `REPLACED` | `4001` | Another socket took over the link, such as a second tab. The client stops. |
| `BAD_HELLO` | `4400` | Relay refused what the app sent, such as its tool list. The client stops. |
| `UNKNOWN_LINK` | `4401` | No link has this link token. The client stops. |
| `ORIGIN_REFUSED` | `4403` | The page's origin is not under the project's Allowed origins. The client stops. |
| `HELLO_TIMEOUT` | `4408` | The app did not introduce itself in time. The client reconnects. |
| `LINK_ENDED` | `4410` | The link was revoked or expired. The client stops. |
| `PROJECT_SUSPENDED` | `4423` | The project is suspended. The client reconnects. |
| `TOO_MANY` | `4429` | Too many sockets, messages or changes. The client reconnects. |

#### `RelayFrameErrorCodeEnum`

Why Relay refused a command or a message from the app.

| Member | Value | Meaning |
| --- | --- | --- |
| `INVALID_MESSAGE` | `"invalid-message"` | The message did not match the protocol, or the command could not be applied. |
| `INVALID_RESULT` | `"invalid-result"` | A tool result was too large, too deep, or missing its structured content. |
| `UNKNOWN_CALL` | `"unknown-call"` | An answer named a call Relay does not know. |
| `RATE_LIMITED` | `"rate-limited"` | Too many commands or tool updates. Wait a minute. |
| `PAIRING_OFF` | `"pairing-off"` | The project does not let assistants connect with a code. |

#### `RelayOAuthClientEnum`

The assistants that can connect with a code.

| Member | Value | Meaning |
| --- | --- | --- |
| `CLAUDE` | `"claude"` | Claude on the web, desktop and mobile. |
| `CLAUDE_CODE` | `"claude-code"` | Claude Code. |
| `CHATGPT` | `"chatgpt"` | ChatGPT. |

#### `RelayPairNetworkEnum`

Where a pairing code was typed, compared with the app's network.

| Member | Value | Meaning |
| --- | --- | --- |
| `SAME` | `"same"` | On the app's network. Never proof that the request is safe. |
| `DIFFERENT` | `"different"` | On another network, so someone else may have the code. Show a caution. |
| `UNKNOWN` | `"unknown"` | Relay could not compare the two. |

#### `RelayStatusEnum`

Where the app's connection stands.

| Member | Value | Meaning |
| --- | --- | --- |
| `CONNECTING` | `"connecting"` | Opening the first socket. |
| `READY` | `"ready"` | Connected: assistants can call the tools. |
| `RECONNECTING` | `"reconnecting"` | The socket dropped; the client opens another on its own. |
| `CLOSED` | `"closed"` | Stopped for good, by the app or by Relay. |

### Types

#### `RelayApp`

A running app.

| Field | Type | What it is |
| --- | --- | --- |
| `state` | `RelayState` | The connection right now. |
| `updateTools` | `(tools: RelayAppTool[], instructions?: string \| null) => Promise<string \| null>` | Replace the tool list. Resolves to its hash, or to `null` while disconnected; the list is then sent on the next connect, and `onError` says when Relay does not take it. A list Relay refuses is dropped: the last accepted tools answer again. |
| `close` | `() => void` | Close the socket and stop reconnecting. The link stays. |
| `pause` | `() => Promise<void>` | Stop calls on this link. Assistants stay connected and are told the app is paused. |
| `resume` | `() => Promise<void>` | Take calls again. |
| `rotate` | `() => Promise<string>` | Give the link a new MCP address and resolve to it. The old address stops working. |
| `revoke` | `() => Promise<void>` | End the link for good. |
| `startPairing` | `() => Promise<RelayPairCode>` | Ask Relay for a code. A new code replaces the last one. Rejects with `pairing-off` when the project does not allow it. |
| `stopPairing` | `() => void` | Deny the open requests, and every new one until the next `startPairing`. Local: the code stays valid on Relay until it expires. |
| `listConnections` | `() => RelayAssistantConnection[]` | The assistants connected with a code, from the last list Relay sent. |
| `revokeConnection` | `(connectionId: string) => Promise<void>` | Remove one assistant. The others and the private address keep working. |

#### `RelayAppOptions`

What `createRelayApp` takes.

| Field | Type | What it is |
| --- | --- | --- |
| `linkToken` | `string` | The link token from `createLink`. |
| `app` | `RelayAppInfo` | The app's name and version. |
| `tools` | `RelayAppTool[]` | The tools from `tool`, 1 to 64. |
| `instructions?` | `string` | Guidance the assistant gets when it connects, up to 4096 characters. |
| `socketUrl?` | `string` | The `socketUrl` from `createLink`. Default: `"wss://api.mbalawi.com/relay/v1/socket"`. |
| `onCall?` | `(call: RelayCall) => void` | Runs before a tool's handler. |
| `onReady?` | `(state: RelayState) => void` | Runs each time Relay accepts the socket, after every reconnect too. |
| `onState?` | `(state: RelayState) => void` | Runs on every change: ready, paused, resumed, a new address, reconnecting, closed. |
| `onClose?` | `(event: RelayCloseEvent) => void` | Runs when the socket closes. |
| `onError?` | `(error: RelayAppError) => void` | Runs when something fails that no returned promise reports. |
| `onPairCode?` | `(code: RelayPairCode) => void` | Runs when a code is live: after `startPairing`, and again after a reconnect. |
| `onPairRequest?` | `(request: RelayPairRequest) => void` | Runs when an assistant asks to connect. Without it, every request is denied. |
| `onConnections?` | `(connections: RelayAssistantConnection[]) => void` | Runs when an assistant connects or is removed, with the whole list. |

#### `RelayAppError`

What `onError` gets: a message Relay refused, a handler that threw, a close with 4400, or a tool list sent on connect that Relay refused or never answered. Tell them apart with `instanceof`.

```ts
type RelayAppError = RelayProtocolError | RelayHandlerError | RelayClosedError | RelayCommandError | RelayCommandTimeoutError;
```

#### `RelayCall`

One call from an assistant.

| Field | Type | What it is |
| --- | --- | --- |
| `id` | `string` | The call's id on this socket. |
| `tool` | `string` | The tool's name. |
| `arguments` | `RelayJsonObject` | The arguments as the assistant sent them. |
| `deadline` | `string` | When Relay gives up on the call, as an ISO time. |
| `host` | `RelayCallHost \| null` | The assistant behind the call, or `null` when it did not say. |
| `signal` | `AbortSignal` | Aborts when the assistant cancels, the call times out, or the socket closes. Its reason is a `RelayCancelledError`. |

#### `RelayCloseEvent`

What `onClose` gets.

| Field | Type | What it is |
| --- | --- | --- |
| `code` | `number` | The close code. `RelayCloseCodeEnum` names the ones Relay sends. |
| `reason` | `string` | Relay's reason, or an empty string. |
| `reconnectInMs` | `number \| null` | How long until the client opens another socket, or `null` when it stopped for good. |

#### `RelayPairCode`

A code that lets one assistant connect.

| Field | Type | What it is |
| --- | --- | --- |
| `code` | `string` | The code the person types, as `XXXXX-XXXXX`. It works once. |
| `expiresAt` | `string` | When the code expires, as an ISO time. |
| `pairUrl` | `string` | The app's address, which the person adds to the assistant. |

#### `RelayPairRequest`

An assistant asking to connect. Nothing is allowed until the app answers.

| Field | Type | What it is |
| --- | --- | --- |
| `requestId` | `string` | The request's id. |
| `client` | `RelayOAuthClient` | Which assistant is asking. |
| `network` | `RelayPairNetwork` | Where the code was typed. Show a caution when it is `different`; never present `same` as proof of safety. |
| `expiresAt` | `string` | When Relay gives up on an answer, as an ISO time. |
| `allow` | `() => void` | Let the assistant in. Only the first answer counts. |
| `deny` | `() => void` | Refuse it. Only the first answer counts. |

#### `RelayState`

The connection as the app sees it.

| Field | Type | What it is |
| --- | --- | --- |
| `status` | `RelayStatusEnum` | Where the connection stands. |
| `linkId` | `string \| null` | The link's id, or `null` before Relay first accepts the socket. |
| `paused` | `boolean` | Whether calls are paused. |
| `mcpUrl` | `string \| null` | The person's private MCP address, or `null` before Relay first accepts the socket. |
| `limits` | `RelayReadyLimits \| null` | The limits of this link, or `null` before Relay first accepts the socket. |
| `closeCode` | `number \| null` | The code of the last close, or `null` while connected. |

#### `RelayToolResult`

What the assistant gets back.

| Field | Type | What it is |
| --- | --- | --- |
| `content` | `RelayContent[]` | The items of the answer. |
| `structuredContent?` | `RelayJsonObject` | The answer as data. A tool with an `output` schema must return it. |
| `isError?` | `boolean` | The call failed; `content` says why. |

#### `RelayApiErrorCode`

A link API error code. Relay may add codes, so handle a value the enum does not have.

```ts
type RelayApiErrorCode = RelayApiErrorCodeEnum | (string & {});
```

#### `RelayCancelReason`

A cancel reason. Relay may add reasons, so handle a value the enum does not have.

```ts
type RelayCancelReason = RelayCancelReasonEnum | (string & {});
```

#### `RelayFrameErrorCode`

A refusal code. Relay may add codes, so handle a value the enum does not have.

```ts
type RelayFrameErrorCode = RelayFrameErrorCodeEnum | (string & {});
```

#### `RelayOAuthClient`

An assistant's name. Relay may add assistants: show a value the enum does not have as it came.

```ts
type RelayOAuthClient = RelayOAuthClientEnum | (string & {});
```

#### `RelayPairNetwork`

A network hint. Relay may add values: treat one the enum does not have as unknown.

```ts
type RelayPairNetwork = RelayPairNetworkEnum | (string & {});
```

#### `RelayAppInfo`

The app, as the console and the assistant see it.

| Field | Type | What it is |
| --- | --- | --- |
| `name` | `string` | The app's name, up to 80 characters. |
| `version` | `string` | The app's version, up to 40 characters. |

#### `RelayAssistantConnection`

One assistant connected with a code.

| Field | Type | What it is |
| --- | --- | --- |
| `connectionId` | `string` | Pass it to `revokeConnection`. |
| `client` | `RelayOAuthClient` | Which assistant it is. |
| `createdAt` | `string` | When it connected, as an ISO time. |
| `lastUsedAt` | `string` | When it was last used, as an ISO time. |

#### `RelayAudioContent`

An audio item in a result.

| Field | Type | What it is |
| --- | --- | --- |
| `type` | `"audio"` | Always `audio`. |
| `data` | `string` | The bytes in base64. |
| `mimeType` | `string` | The MIME type. |

#### `RelayCallHost`

The assistant behind a call, as it reports itself.

| Field | Type | What it is |
| --- | --- | --- |
| `name` | `string` | The assistant's name. |

#### `RelayContent`

One item of a tool result.

```ts
type RelayContent = RelayTextContent | RelayImageContent | RelayAudioContent | RelayResourceLinkContent | RelayResourceContent;
```

#### `RelayImageContent`

An image item in a result.

| Field | Type | What it is |
| --- | --- | --- |
| `type` | `"image"` | Always `image`. |
| `data` | `string` | The bytes in base64. |
| `mimeType` | `string` | The MIME type. |

#### `RelayJsonObject`

A JSON object.

```ts
type RelayJsonObject = Record<string, unknown>;
```

#### `RelayObjectSchema`

A JSON Schema of type `object`.

| Field | Type | What it is |
| --- | --- | --- |
| `type` | `"object"` | Always `object`. |

#### `RelayReadyLimits`

The limits Relay applies to this link.

| Field | Type | What it is |
| --- | --- | --- |
| `callTimeoutSeconds` | `number` | How long a call may take. |
| `resultMaxBytes` | `number` | The largest result Relay forwards. |
| `toolsMax` | `number` | The most tools an app may have. |
| `manifestMaxBytes` | `number` | The largest tool list. |
| `inFlightMax` | `number` | How many calls may run at once. |

#### `RelayResourceContent`

An embedded resource in a result.

| Field | Type | What it is |
| --- | --- | --- |
| `type` | `"resource"` | Always `resource`. |
| `resource` | `RelayResourceReference` | The resource, with its text or its bytes. |

#### `RelayResourceLinkContent`

A link to a resource in a result.

| Field | Type | What it is |
| --- | --- | --- |
| `type` | `"resource_link"` | Always `resource_link`. |
| `uri` | `string` | The resource's address. |
| `name` | `string` | The resource's name. |

#### `RelayResourceReference`

An embedded resource.

| Field | Type | What it is |
| --- | --- | --- |
| `uri` | `string` | The resource's address. |

#### `RelayTextContent`

A text item in a result.

| Field | Type | What it is |
| --- | --- | --- |
| `type` | `"text"` | Always `text`. |
| `text` | `string` | The text. |

#### `RelayTool`

A tool as Relay and the assistant see it.

| Field | Type | What it is |
| --- | --- | --- |
| `name` | `string` | 1 to 64 letters, digits, `_` or `-`. Unique within the app. |
| `title?` | `string` | A name for people, up to 128 characters. |
| `description` | `string` | What the tool does and when to use it, up to 1024 characters. The assistant reads it to choose the tool. |
| `inputSchema` | `RelayObjectSchema` | The arguments the tool takes. |
| `outputSchema?` | `RelayObjectSchema` | The structured content the tool returns. |
| `annotations` | `RelayToolAnnotations` | Hints about what the tool does. |

#### `RelayToolAnnotations`

Hints an assistant reads before it calls a tool. It treats a tool without them as a write.

| Field | Type | What it is |
| --- | --- | --- |
| `readOnlyHint` | `boolean` | The tool changes nothing. |
| `destructiveHint` | `boolean` | The tool may delete or overwrite something. |
| `openWorldHint` | `boolean` | The tool reaches beyond the app, such as the web. |
| `idempotentHint?` | `boolean` | Calling it again with the same arguments changes nothing more. |

#### `RelayLink`

A new link. Relay returns its two secrets, `linkToken` and `mcpUrl`, only here.

| Field | Type | What it is |
| --- | --- | --- |
| `linkId` | `string` | The link's id, as the console shows it. |
| `linkToken` | `string` | The app's secret for this link. Keep it in secure storage. |
| `mcpUrl` | `string` | The person's private MCP address. Whoever has it can call the tools while the app is open. |
| `socketUrl` | `string` | Where the app opens its socket. |
| `expiresAt` | `string` | When the link expires if the app never connects, as an ISO time. |

#### `RelayLinkOptions`

What `createLink` takes.

| Field | Type | What it is |
| --- | --- | --- |
| `key` | `string` | The project's publishable key (`mbp_`), or its secret key (`mbk_`) on a server. |
| `label?` | `string` | A name for the link in the console, such as the device, up to 80 characters. |
| `apiUrl?` | `string` | The Relay API's origin. With another origin, pass the link's `socketUrl` to the app too. Default: `"https://api.mbalawi.com"`. |
| `fetch?` | `typeof fetch` | A `fetch` to use instead of the global one. |

#### `RelayAppTool`

A tool ready for `createRelayApp`. Make one with `tool`.

| Field | Type | What it is |
| --- | --- | --- |
| `definition` | `RelayTool` | The tool as the assistant sees it. |
| `run` | `(args: RelayJsonObject, call: RelayToolCall) => Promise<RelayToolResult>` | Checks the arguments, then runs the handler. |

#### `RelayArgumentsOf`

What a handler gets for a schema: its parsed output, or a plain object for a JSON Schema.

```ts
type RelayArgumentsOf = TInput extends RelayStandardSchema<infer TOutput> ? TOutput : RelayJsonObject;
```

#### `RelayToolAnswer`

What a handler returns. A string becomes one text item.

```ts
type RelayToolAnswer = string | RelayToolResult;
```

#### `RelayToolCall`

The call a handler answers, without its arguments.

```ts
type RelayToolCall = Omit<RelayCall, "arguments">;
```

#### `RelayToolDefinition`

What `tool` takes.

| Field | Type | What it is |
| --- | --- | --- |
| `name` | `string` | 1 to 64 letters, digits, `_` or `-`. Unique within the app. |
| `title?` | `string` | A name for people, up to 128 characters. |
| `description` | `string` | What the tool does and when to use it, up to 1024 characters. The assistant reads it to choose the tool. |
| `input` | `TInput` | The arguments. With a schema library they are checked and typed before the handler runs. |
| `output?` | `RelayToolSchema` | The structured content. A tool that has it must return `structuredContent`. |
| `annotations` | `RelayToolAnnotations` | Hints about what the tool does. An assistant treats a tool without them as a write. |
| `handler` | `(args: RelayArgumentsOf<TInput>, call: RelayToolCall) => RelayToolAnswer \| Promise<RelayToolAnswer>` | Answers a call. |

#### `RelayToolSchema`

A zod 4 object schema, any schema that implements Standard JSON Schema, or a plain JSON Schema object.

```ts
type RelayToolSchema = RelayStandardSchema<RelayJsonObject> | RelayObjectSchema;
```

## @mbalawi/relay/mcp

### Functions

#### `createRelayTransport`

```ts
createRelayTransport(options: RelayTransportOptions): RelayTransport
```

Connect an `McpServer` to Relay: `await server.connect(createRelayTransport({ linkToken }))`.

### Types

#### `RelayTransport`

A transport for `McpServer.connect`, with the controls and events of an app.

| Field | Type | What it is |
| --- | --- | --- |
| `state` | `RelayState` | The connection right now. |
| `start` | `() => Promise<void>` | Called by the server. |
| `send` | `(message: RelayRpcMessage, options?: RelaySendOptions \| undefined) => Promise<void>` | Called by the server. |
| `close` | `() => Promise<void>` | Close the socket and stop reconnecting. The link stays. |
| `onclose?` | `() => void` | Set by the server. |
| `onerror?` | `(error: Error) => void` | Set by the server. A close the client does not reconnect after arrives as a `RelayClosedError`. |
| `onmessage?` | `(message: RelayRpcMessage, extra?: RelayMessageExtra) => void` | Set by the server. |
| `sessionId?` | `string` | Unset: a transport serves one link. |
| `setProtocolVersion?` | `(version: string) => void` | Unset: Relay speaks to the assistant. |
| `pause` | `() => Promise<void>` | Stop calls on this link. Assistants stay connected and are told the app is paused. |
| `resume` | `() => Promise<void>` | Take calls again. |
| `rotate` | `() => Promise<string>` | Give the link a new MCP address and resolve to it. The old address stops working. |
| `revoke` | `() => Promise<void>` | End the link for good. |
| `startPairing` | `() => Promise<RelayPairCode>` | Ask Relay for a code. A new code replaces the last one. Rejects with `pairing-off` when the project does not allow it. |
| `stopPairing` | `() => void` | Deny the open requests, and every new one until the next `startPairing`. Local: the code stays valid on Relay until it expires. |
| `listConnections` | `() => RelayAssistantConnection[]` | The assistants connected with a code, from the last list Relay sent. |
| `revokeConnection` | `(connectionId: string) => Promise<void>` | Remove one assistant. The others and the private address keep working. |

#### `RelayTransportOptions`

What `createRelayTransport` takes. `onError` never gets an error a tool throws: `McpServer` catches it first and sends its message to the assistant.

| Field | Type | What it is |
| --- | --- | --- |
| `linkToken` | `string` | The link token from `createLink`. |
| `socketUrl?` | `string` | The `socketUrl` from `createLink`. Default: `"wss://api.mbalawi.com/relay/v1/socket"`. |
| `app?` | `RelayAppInfo` | The app's name and version. They come from the server unless given. |
| `instructions?` | `string` | Guidance for the assistant. It comes from the server unless given. |
| `onReady?` | `(state: RelayState) => void` | Runs each time Relay accepts the socket, after every reconnect too. |
| `onState?` | `(state: RelayState) => void` | Runs on every change: ready, paused, resumed, a new address, reconnecting, closed. |
| `onClose?` | `(event: RelayCloseEvent) => void` | Runs when the socket closes. |
| `onError?` | `(error: RelayAppError) => void` | Runs when something fails that no returned promise reports. |
| `onPairCode?` | `(code: RelayPairCode) => void` | Runs when a code is live: after `startPairing`, and again after a reconnect. |
| `onPairRequest?` | `(request: RelayPairRequest) => void` | Runs when an assistant asks to connect. Without it, every request is denied. |
| `onConnections?` | `(connections: RelayAssistantConnection[]) => void` | Runs when an assistant connects or is removed, with the whole list. |
