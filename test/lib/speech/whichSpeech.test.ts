import { describe, expect, it } from "vitest";

import { makeFlowRound } from "@/lib/model/flow";
import { docName, headingName, speechFrom } from "@/lib/speech/whichSpeech";

const policy = makeFlowRound();

describe("a doc's name", () => {
    it("is said without its day, its time and its ending", () => {
        expect(docName("Speech 2NC 12-23 1-05PM.cmir")).toBe("Speech 2NC");
        expect(docName("Speech 1AR 1-4 11-30am.docx")).toBe("Speech 1AR");
        expect(docName("Round 3 v Emory")).toBe("Round 3 v Emory");
        expect(docName("")).toBe("Untitled");
    });

    it("says which speech it is for", () => {
        const speech = (title: string, round = policy) => speechFrom(title, round);
        expect(speech("Speech 2NC 12-23 1-05PM.cmir")).toBe("block");
        expect(speech("Speech 1NR 12-23 1-05PM.cmir")).toBe("block");
        expect(speech("Speech 2AC 12-23 1-05PM.cmir")).toBe("2ac");
        expect(speech("neg block v Emory")).toBe("block");
        expect(speech("LOR", makeFlowRound({ event: "parli" }))).toBe("block");
    });

    it("says none when it names none or several", () => {
        expect(speechFrom("Untitled", policy)).toBeNull();
        expect(speechFrom("2NC and 2NR", policy)).toBeNull();
        expect(speechFrom("Round 12NCAA", policy)).toBeNull();
    });
});

describe("what headings call a speech", () => {
    const name = (title: string, block: Parameters<typeof headingName>[3], speech = "block") =>
        headingName(policy, speech, title, block);

    it("goes by the doc's name for the block, or what was picked", () => {
        expect(name("Speech 1NR 12-23", "doc")).toBe("1NR");
        expect(name("Speech 1NR 12-23", "2nc")).toBe("2NC");
        expect(name("Neg", "doc")).toBe("Block");
        expect(name("Speech 1NR", "none")).toBe("");
    });

    it("is its own name for any other speech", () => {
        expect(name("Speech 2AC", "none", "2ac")).toBe("2AC");
    });
});
