import { describe, expect, it } from "vitest";

import { linkOpacity } from "./DomainMapScene";

const base = {
	involved: true,
	selected: false,
	showUses: true,
	showCopies: true,
	showFeeds: true,
	onlyActive: false,
	litStrength: 0,
} as const;

describe("linkOpacity", () => {
	it("hides contribution lines unless showFeeds is on", () => {
		expect(linkOpacity({ ...base, kind: "feed", showFeeds: false })).toBe(0);
		expect(linkOpacity({ ...base, kind: "feed", showFeeds: true })).toBeGreaterThan(0);
	});

	it("temporarily shows a hidden mirror line while traffic travels it", () => {
		expect(linkOpacity({ ...base, kind: "mirror", showCopies: false, litStrength: 0 })).toBe(0);
		expect(linkOpacity({ ...base, kind: "mirror", showCopies: false, litStrength: 1 })).toBeCloseTo(
			0.9,
		);
		expect(
			linkOpacity({ ...base, kind: "mirror", showCopies: false, litStrength: 0.5 }),
		).toBeCloseTo(0.45);
	});

	it("temporarily shows a hidden subscription line while traffic travels it", () => {
		expect(linkOpacity({ ...base, kind: "use", showUses: false, litStrength: 0 })).toBe(0);
		expect(linkOpacity({ ...base, kind: "use", showUses: false, litStrength: 1 })).toBeCloseTo(0.9);
		expect(linkOpacity({ ...base, kind: "use", onlyActive: true, litStrength: 0 })).toBe(0);
		expect(linkOpacity({ ...base, kind: "use", onlyActive: true, litStrength: 1 })).toBeCloseTo(
			0.9,
		);
	});

	it("lights up dimmed and resting lines while traffic travels them", () => {
		const dimmed = linkOpacity({
			...base,
			kind: "use",
			selected: true,
			involved: false,
			litStrength: 0,
		});
		expect(dimmed).toBeGreaterThan(0);
		expect(dimmed).toBeLessThan(0.2);

		expect(
			linkOpacity({
				...base,
				kind: "use",
				selected: true,
				involved: false,
				litStrength: 1,
			}),
		).toBeCloseTo(0.9);

		expect(linkOpacity({ ...base, kind: "mirror", litStrength: 1 })).toBeCloseTo(0.9);
		expect(linkOpacity({ ...base, kind: "mirror", litStrength: 0 })).toBeLessThan(0.9);
	});
});
