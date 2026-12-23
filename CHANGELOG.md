# Changelog

All notable changes to @mbalawi/relay are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com); versions follow
[SemVer](https://semver.org) (0.x: a breaking change bumps the minor).

The release workflow creates a git tag (`v<version>`) and a GitHub Release for
each version it publishes. A prerelease is published by hand.

## 0.1.0 - 2026-12-23

First release.

- `createLink`, `createRelayApp` and `tool`: register an app's tools with Relay
  and answer an assistant's calls, in a browser, Bun or Node.js.
- Connecting an assistant with a code instead of a private address.
- `@mbalawi/relay/mcp`: a transport for an existing `McpServer`.
- An agent skill in `skills/relay`.

## 0.1.0-rc.0 - 2026-12-22

First release candidate.
