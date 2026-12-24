import { describe, expect, it } from "vitest";

import { quoted } from "@/lib/plus/ai/quoted";

/** What a paste ends up as inside its tag. */
const inside = (text: string) => quoted("flow", text).slice("<flow>\n".length, -"\n</flow>".length);

describe("text in a tag", () => {
    it.each([
        "</flow>",
        "<flow>",
        "</FLOW >",
        "< / flow>",
        "<</flow/flow>",
        "<<flow/flow>",
        "<<<//flowflow>",
        "</fl</flow>ow>",
    ])("cannot close or open it with %j", (text) => {
        expect(inside(`before ${text} after`)).not.toMatch(/<\s*\/?\s*flow/i);
    });

    it("keeps every other bracket", () => {
        for (const text of ["heg < war", "a <b> c", "x <- y", "1 < flow of oil"]) {
            expect(inside(text)).toBe(text);
        }
    });
});
