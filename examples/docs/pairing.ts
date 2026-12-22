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
