import type { RelayJsonObject } from "./frames";

export const jsonObjectOf = (value: unknown): RelayJsonObject | null => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return null;
	}

	return value as RelayJsonObject;
};
