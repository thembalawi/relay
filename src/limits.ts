const KIB = 1024;

export const RELAY_PROTOCOL_VERSION = 1;

export const RELAY_API_URL = "https://api.mbalawi.com";

export const RELAY_SOCKET_URL = "wss://api.mbalawi.com/relay/v1/socket";

export const RELAY_LINKS_PATH = "/relay/v1/links";

export const RELAY_CLIENT_LIMITS = {
	protocol: RELAY_PROTOCOL_VERSION,
	// Chrome stops an extension worker after 30 s of silence.
	pingIntervalSeconds: 20,
	// Longer than a minute: a browser slows the timers of a hidden page to one a minute.
	idleCloseSeconds: 90,
	commandTimeoutSeconds: 15,
	manifestMaxBytes: 64 * KIB,
	toolsMax: 64,
	toolNameMaxChars: 64,
	toolDescriptionMaxChars: 1024,
	toolTitleMaxChars: 128,
	instructionsMaxChars: 4096,
	appNameMaxChars: 80,
	appVersionMaxChars: 40,
	errorMessageMaxChars: 1024,
	resultMaxBytes: 128 * KIB,
	goingAwayMinMs: 8000,
	goingAwayMaxMs: 15_000,
	goingAwayRetryMs: 2000,
	goingAwayRetryWindowSeconds: 60,
	reconnectMinSeconds: 1,
	reconnectMaxSeconds: 30,
} as const;
