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
