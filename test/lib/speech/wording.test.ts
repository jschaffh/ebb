import { describe, expect, it } from "vitest";

import { reworded } from "@/lib/speech/wording";

const WAS = "2AC 1 [xxx] No link";

describe("a line of ebb's own", () => {
    it("says what ebb would write while nobody has reworded it", () => {
        expect(reworded("2AC 2 [xxx] Turn", WAS, WAS)).toBe("2AC 2 [xxx] Turn");
        expect(reworded("2AC 2 [xxx] Turn", undefined, undefined)).toBe("2AC 2 [xxx] Turn");
    });

    it("takes a new number and a new argument around the words it was given", () => {
        expect(reworded("2AC 2 [xxx] Turn it", WAS, "2AC 1 [start here] No link")).toBe(
            "2AC 2 [start here] Turn it",
        );
    });

    it("keeps the doc's words where ebb would change those same ones", () => {
        expect(reworded("2AC 2 [xxx] No link", WAS, "2AC first [xxx] No link")).toBe(
            "2AC first [xxx] No link",
        );
    });

    it("keeps the doc's line when ebb has nothing new to say", () => {
        expect(reworded(WAS, WAS, "Their link argument")).toBe("Their link argument");
        expect(reworded(WAS, WAS, "")).toBeUndefined();
    });
});
