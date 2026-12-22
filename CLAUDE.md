# @mbalawi/relay

The client for Relay: an app opens one outbound WebSocket, registers its tools, and AI assistants call them. Plain TypeScript for browsers, Bun and Node.js 22.12 or newer; ESM only. Built, tested and released with Bun.

## Working rules

- **Bun only.** `bun install`, `bun run`, `bun test`, `bun <file>`, `bunx --bun --no-install <bin>`. Never `npm`, `npx`, `pnpm` or `yarn`. Node.js runs in one place: `scripts/smoke.ts`, to prove the packed package works there.
- **The one npm exception** is the `publish` job of `.github/workflows/release.yml`: `npm publish` of the already built tarball. Why: npm exchanges the job's OIDC identity for a short-lived token and adds provenance; `bun publish` can do neither.
- **Zero runtime dependencies.** `dependencies` stays empty; `zod` and `@modelcontextprotocol/server` are optional peers with ranges, and `src/` imports neither. Why: the package runs inside other people's apps and extensions.
- **No platform code in `src/`.** Only what browsers, Bun and Node.js share: `WebSocket`, `fetch`, timers, `AbortController`. No `node:` or `Bun` import, and nothing that evaluates text as code. Why: extensions forbid it.
- **Never publish, tag or push** unless asked. Releases go through the release workflow and its approval.
- `.claude/settings.json` allows every `git` and `bunx --bun` command, `bun run <file>` and `bun scripts/*` unprompted, and these can run any code, including a full `gh`; its deny list blocks publishing and force pushes. The approval click on the `npm` environment is the real gate.
- **Secrets stay out of chat, commits, logs and files.** A project key, a link token and an MCP address are all credentials. Why: the repository is public.
- Commit messages: one imperative line saying what and why; a body only when the line cannot carry it.

## Verify

- `bun run verify` runs everything below in order. Done means it is green.
- `bun run typecheck` checks `src/`, `test/` and `scripts/`, then `src/` alone without Bun's types, then `examples/`.
- `bun run lint` runs type-aware Oxlint (`.oxlintrc.json`) and `oxfmt --check` (`.oxfmtrc.json`); `bun run fix` applies both. Do not hand-format.
- A lint false alarm gets `// oxlint-disable-next-line <rule> -- <reason>` on the line before it.
- `bun run test`; one file: `bun test test/app.test.ts`.
- `bun run build` writes `dist/` and `dist/reference.json`. It fails when an exported name, field or enum value has no doc comment.
- `bun run check-pack` packs into `pack/` and fails when the tarball lacks an `exports` target or a `files` entry, or ships a `.map` file.
- `bun run smoke` installs the tarball in an empty temp folder, uses it in Bun and in Node.js when it is on the `PATH`, bundles it for the browser and type-checks one use.

## Structure

- `src/connection.ts` is the core: the socket, reconnecting, calls, commands and pairing. `src/app.ts` puts tools on it (`createRelayApp`); `src/transport.ts` puts an `McpServer` on it (`createRelayTransport`).
- `src/frames.ts` has the wire types and reads frames from Relay. `src/manifest.ts` checks a tool list before it is sent. `src/tool.ts` turns a schema and a handler into a tool. `src/link.ts` creates a link over HTTP.
- `src/runtime.ts` is the only code that touches a real socket, clock or random number. `relayAppWith` and `relayTransportWith` take a runtime, so tests drive time with `test/fake-runtime.ts`. They are not exported from the package.
- `src/index.ts` and `src/mcp.ts` list every public name. Export only what a user needs; frame types and parsers stay private.
- `scripts/build.ts` reads its entries from `exports` in `package.json`. A new subpath is an `exports` entry and a `src/<name>.ts`.
- `package.json` has no `sideEffects` field. Why: with `false`, Bun 1.4.0 builds entries that export names without their code; `bun run smoke` catches it.
- `wire-samples.json` holds the golden frames: ones the app sends, ones Relay sends, and ones to ignore. It is published, and other clients test against it.

## The protocol rule

- Relay only adds to protocol 1, and a published client cannot be recalled. So the client never drops a frame for a value or a field it does not know: it keeps the value as it came and leaves the field out. A missing or malformed field still drops the frame. `test/frames.test.ts` holds this.
- A value Relay may add to is typed as the enum or any other string (`RelayFrameErrorCode`), never as the enum alone.
- Relay reads the app's frames strictly. A new field or frame from the client ships only after Relay accepts it.
- Every promise a command returns settles: with Relay's answer, a timeout, or the socket's close.
- In `createRelayApp`, only a `RelayToolError` message reaches an assistant. Any other error goes to `onError` and the assistant gets the generic text. Through `./mcp` the client cannot promise this: `McpServer` turns a thrown error into a result with its message, and the client sees only the result.
- A refused hello ends the link for good (4400). So a hello carries the tool list Relay last accepted, and a newer one goes after `ready`, where a refusal is an error.

## Docs and releases

- The code in `README.md` and `skills/relay/SKILL.md` is `examples/docs/*.ts`, word for word (`test/docs.test.ts`). `quickstart.ts` is shown as a `.mjs` file, so it has no type syntax. Edit all of them together.
- `skills/relay/references/api.md` is written by `bun run skill` from the doc comments. Never edit it by hand; `test/docs.test.ts` fails on drift.
- A user-visible change updates `README.md` where it mentions the behaviour, `skills/relay/`, and `CHANGELOG.md`.
- A release is one commit on `main`: the new `version` in `package.json` and a `## <version> - <YYYY-MM-DD>` section at the top of `CHANGELOG.md`. Why: `release.yml` cuts that section out by its exact heading for the GitHub Release notes, so never write `## v<version>` or a link there.
- Version 0.x: a breaking change bumps the minor, a feature or fix bumps the patch. Docs, CI, tests and refactors get no version.
- `release.yml`: a push to `main` that changes the version in `package.json` builds, waits for approval on the `npm` environment, publishes through trusted publishing with provenance, then tags `v<version>`. A prerelease version (`x.y.z-rc.0`) is published by hand, and the run ends without doing anything. `test/release.test.ts` runs the version check itself.
- `ci.yml` runs on Linux only, unlike dun, which tests three systems. Why: dun starts processes and shells, which differ by system; this client only uses `WebSocket` and `fetch`. What differs here is the runtime, so CI pairs the lowest and the newest Bun and Node.js. The one required job is `ci`, as in dun.
