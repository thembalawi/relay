import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createLink, RelayCloseCodeEnum, type RelayLink } from "@mbalawi/relay";
import { createRelayTransport } from "@mbalawi/relay/mcp";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const linkFile = fileURLToPath(new URL("link.json", import.meta.url));

const NEW_LINK = "Delete link.json, then start this again for a new link.";

const ADVICE: Record<number, string> = {
	[RelayCloseCodeEnum.REPLACED]:
		"Another copy of this server took over the link. Stop that copy, then start this one again.",
	[RelayCloseCodeEnum.BAD_HELLO]:
		"Relay refused what this server sent. Fix it, then start it again.",
	[RelayCloseCodeEnum.UNKNOWN_LINK]: `Relay does not know this link. ${NEW_LINK}`,
	[RelayCloseCodeEnum.LINK_ENDED]: `The link was ended or has expired. ${NEW_LINK}`,
};

/** The saved link, or a new one: a link is made once, because its secrets are returned once. */
const linkOf = async (): Promise<RelayLink> => {
	if (existsSync(linkFile)) {
		return JSON.parse(readFileSync(linkFile, "utf8")) as RelayLink;
	}

	const key = process.env.RELAY_KEY;

	if (key === undefined) {
		throw new Error("set RELAY_KEY to your project's key, from https://mbalawi.com/console/relay");
	}

	const link = await createLink({ key, label: "MCP server example" });

	// Readable by this user alone from its first byte, and never over another file.
	writeFileSync(linkFile, JSON.stringify(link), { mode: 0o600, flag: "wx" });

	return link;
};

const server = new McpServer({ name: "Dice", version: "1.0.0" });

server.registerTool(
	"roll_dice",
	{
		title: "Roll dice",
		description: "Roll six-sided dice and return each result.",
		inputSchema: z.object({ count: z.number().int().min(1).max(10).default(1) }),
		annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
	},
	async ({ count }) => {
		const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * 6));

		return { content: [{ type: "text", text: rolls.join(", ") }] };
	},
);

const { linkToken, socketUrl } = await linkOf();

await server.connect(
	createRelayTransport({
		linkToken,
		socketUrl,
		onReady: (state) => console.log(`Add this private address to your assistant: ${state.mcpUrl}`),
		onClose: ({ code, reason, reconnectInMs }) => {
			console.log(
				reconnectInMs === null
					? `Stopped (${code}). ${ADVICE[code] ?? reason}`
					: `Disconnected (${code}). Trying again.`,
			);
		},
		onError: (error) => console.error(error),
	}),
);
