import { RelayApiError } from "./errors";
import { RELAY_API_URL, RELAY_LINKS_PATH } from "./limits";

/** What `createLink` takes. */
export interface RelayLinkOptions {
	/** The project's publishable key (`mbp_`), or its secret key (`mbk_`) on a server. */
	key: string;
	/** A name for the link in the console, such as the device, up to 80 characters. */
	label?: string;
	/**
	 * The Relay API's origin. With another origin, pass the link's `socketUrl` to the app too.
	 * @default "https://api.mbalawi.com"
	 */
	apiUrl?: string;
	/** A `fetch` to use instead of the global one. */
	fetch?: typeof fetch;
}

/** A new link. Relay returns its two secrets, `linkToken` and `mcpUrl`, only here. */
export interface RelayLink {
	/** The link's id, as the console shows it. */
	linkId: string;
	/** The app's secret for this link. Keep it in secure storage. */
	linkToken: string;
	/** The person's private MCP address. Whoever has it can call the tools while the app is open. */
	mcpUrl: string;
	/** Where the app opens its socket. */
	socketUrl: string;
	/** When the link expires if the app never connects, as an ISO time. */
	expiresAt: string;
}

const bodyOf = async (response: Response): Promise<Record<string, unknown> | null> => {
	try {
		const body: unknown = await response.json();

		return typeof body === "object" && body !== null && !Array.isArray(body)
			? (body as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
};

const failureOf = (status: number, body: Record<string, unknown> | null): RelayApiError => {
	const error = body?.error;

	if (typeof error !== "object" || error === null) {
		return new RelayApiError(status, null, `link creation failed with status ${status}`);
	}

	const { code, message } = error as Record<string, unknown>;

	return new RelayApiError(
		status,
		typeof code === "string" && code.length > 0 ? code : null,
		typeof message === "string" ? message : `link creation failed with status ${status}`,
	);
};

const linkOf = (body: Record<string, unknown> | null): RelayLink | null => {
	if (body === null) {
		return null;
	}

	const { linkId, linkToken, mcpUrl, socketUrl, expiresAt } = body;

	if (
		typeof linkId !== "string" ||
		typeof linkToken !== "string" ||
		typeof mcpUrl !== "string" ||
		typeof socketUrl !== "string" ||
		typeof expiresAt !== "string"
	) {
		return null;
	}

	return { linkId, linkToken, mcpUrl, socketUrl, expiresAt };
};

/** What a header can carry with no surprise. `fetch` puts any other key, whole, in the error it throws. */
const KEY_PATTERN = /^[\x21-\x7E]+$/;

/**
 * Create a link for one person and device. A refusal throws `RelayApiError`. A key with a space, a line break or
 * another character no key has throws before anything is sent.
 */
export const createLink = async (options: RelayLinkOptions): Promise<RelayLink> => {
	if (!KEY_PATTERN.test(options.key)) {
		throw new Error(
			"the key is empty or has a space, a line break or another character no key has; copy it again",
		);
	}

	const send = options.fetch ?? fetch;
	const body: Record<string, string> = {};

	if (options.label !== undefined) {
		body.label = options.label;
	}

	const response = await send(new URL(RELAY_LINKS_PATH, options.apiUrl ?? RELAY_API_URL), {
		method: "POST",
		headers: { authorization: `Bearer ${options.key}`, "content-type": "application/json" },
		body: JSON.stringify(body),
	});

	const parsed = await bodyOf(response);

	if (!response.ok) {
		throw failureOf(response.status, parsed);
	}

	const link = linkOf(parsed);

	if (link === null) {
		throw new RelayApiError(response.status, null, "link creation answered an unexpected body");
	}

	return link;
};
