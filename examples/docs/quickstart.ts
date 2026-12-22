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
