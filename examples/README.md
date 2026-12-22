# Relay examples

- `browser/`: one page that is a small notes app. It creates a link, shows the
  private address, connects assistants with a code, controls the link, and
  lists every call and error. From the repository root:

  ```sh
  bun install
  bun run example
  ```

  Open `http://localhost:4310` and paste your project's publishable key. The
  address `http://localhost:4310` must be listed under Allowed origins in the
  project's settings. `PORT` picks another port; list that one instead. The
  key goes to Relay once, to create the link, and is not kept. The link stays
  in your browser.
- `mcp-server/`: an `McpServer` with one tool, connected through
  `@mbalawi/relay/mcp`. It saves its link in `mcp-server/link.json`, which
  holds secrets and is ignored by git.

  ```sh
  RELAY_KEY=mbp_your_publishable_key bun examples/mcp-server/server.ts
  ```
- `docs/`: the code in the README and the skill. It is type-checked, not run.

They import from `@mbalawi/relay`. In this repository `examples/tsconfig.json`
points that name at `src/`, so they run the current source with no build.
