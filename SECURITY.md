# Security Policy

## Supported versions

The latest release on npm.

## Reporting a vulnerability

Report a vulnerability privately through GitHub's private vulnerability reporting: [Report a vulnerability](https://github.com/thembalawi/relay/security/advisories/new).

Please do not open a public issue for a security report. You get a response within a week.

## What counts

- An assistant let in without the app calling `allow()`, or a request the app is never asked about being allowed.
- The text of an unexpected error in the handler of a `tool` reaching an assistant. An `McpServer` sends the message of any error its handlers throw; that is its own behaviour, not this client's.
- A link token, project key or private address in a URL, a log line or an error message the client writes.
- A frame from Relay that makes the client run anything but the tool it names.
