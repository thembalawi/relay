import { describe, expect, test } from "bun:test";

import { RelayApiErrorCodeEnum } from "../src/enums";
import { RelayApiError } from "../src/errors";
import { createLink } from "../src/link";
import { LINK_ID, LINK_TOKEN, MCP_URL } from "./wire";

const LINK = {
	linkId: LINK_ID,
	linkToken: LINK_TOKEN,
	mcpUrl: MCP_URL,
	socketUrl: "wss://api.mbalawi.com/relay/v1/socket",
	expiresAt: "2026-12-11T12:00:00.000Z",
};

interface SeenRequest {
	url: string;
	method: string;
	authorization: string | null;
	body: unknown;
}

const fetchOf = (status: number, body: unknown, seen: SeenRequest[]) => {
	const answer = async (input: string | URL | Request, init?: RequestInit) => {
		const request = new Request(input, init);

		seen.push({
			url: request.url,
			method: request.method,
			authorization: request.headers.get("authorization"),
			body: await request.json(),
		});

		return new Response(JSON.stringify(body), { status });
	};

	return answer as typeof fetch;
};

describe("createLink", () => {
	test("posts the label with the key and returns the link", async () => {
		const seen: SeenRequest[] = [];

		const link = await createLink({
			key: "mbp_key",
			label: "Laptop",
			apiUrl: "https://relay.test",
			fetch: fetchOf(201, LINK, seen),
		});

		expect(link).toEqual(LINK);
		expect(seen).toEqual([
			{
				url: "https://relay.test/relay/v1/links",
				method: "POST",
				authorization: "Bearer mbp_key",
				body: { label: "Laptop" },
			},
		]);
	});

	test("refuses a key no request can carry, without the key in the error", async () => {
		for (const key of [
			"mbk_sec\nret",
			"mbk_secret\r\n",
			"mbk_secret\u2028",
			"mbk_secret\u201d",
			"mbk secret",
			"",
		]) {
			const seen: SeenRequest[] = [];
			let message = "";

			try {
				await createLink({ key, fetch: fetchOf(201, LINK, seen) });
			} catch (error) {
				message = String(error);
			}

			expect(message).toContain("the key");
			expect(message).not.toMatch(/mbk|sec/);
			expect(seen).toEqual([]);
		}
	});

	test("throws the API's error code and message", async () => {
		const failing = createLink({
			key: "mbp_key",
			fetch: fetchOf(
				403,
				{
					error: {
						code: "origin-not-allowed",
						message: "This origin is not allowed for the project.",
					},
				},
				[],
			),
		});

		await expect(failing).rejects.toBeInstanceOf(RelayApiError);
		await expect(failing).rejects.toMatchObject({
			status: 403,
			code: RelayApiErrorCodeEnum.ORIGIN_NOT_ALLOWED,
		});
	});

	test("keeps an error code this version does not know", async () => {
		await expect(
			createLink({
				key: "mbp_key",
				fetch: fetchOf(403, { error: { code: "region-closed", message: "Closed here." } }, []),
			}),
		).rejects.toMatchObject({ status: 403, code: "region-closed", message: "Closed here." });
	});

	test("throws without a code when the answer is not the API's shape", async () => {
		await expect(
			createLink({ key: "mbp_key", fetch: fetchOf(502, "bad gateway", []) }),
		).rejects.toMatchObject({ status: 502, code: null });
		await expect(
			createLink({ key: "mbp_key", fetch: fetchOf(201, { linkId: 1 }, []) }),
		).rejects.toMatchObject({ status: 201, code: null });
	});
});
