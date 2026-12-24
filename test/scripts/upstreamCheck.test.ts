import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import * as check from "../../scripts/upstream-check.mjs";

const read = (file: string) => readFileSync(join(__dirname, "../..", file), "utf8");

describe("the weekly look at ebb", () => {
    it("finds the newest release by number and not by spelling", () => {
        expect(
            check.newestRelease(["v1.9.2", "v1.10.0", "v1.9.10", "nightly", "v2.0.0-rc.1"]),
        ).toBe("v1.10.0");
        expect(check.newestRelease(["nightly"])).toBeNull();
    });

    it("says nothing changed when ebb agrees with us", () => {
        expect(check.protocolChanges(read, read)).toEqual([]);
    });

    it("can still find every name it watches", () => {
        // A name it cannot find reads the same on both sides, and so would hide
        // the change it is there to catch.
        const gone = check.protocolChanges(read, () => "");
        expect(gone.map((c: { name: string }) => c.name)).toEqual([
            "shared editing protocol",
            "connection id",
            "pairing code",
            "invite ticket",
            "flow file",
        ]);
        for (const change of gone) expect(change.ours).not.toBe("gone");
    });

    it("reads a file that is not in a commit as empty, and goes on", () => {
        const at = check.fileAt("HEAD");
        expect(at("src/lib/collab/ticket.ts")).toContain("TICKET_PREFIX");
        expect(at("src/lib/collab/moved-away.ts")).toBe("");
    });

    it("calls out a release that would stop rounds being shared", () => {
        const theirs = (file: string) =>
            read(file).replace("PROTOCOL_MAJOR = 1", "PROTOCOL_MAJOR = 2");
        const changes = check.protocolChanges(read, theirs);
        expect(changes).toHaveLength(1);
        const text = check.report({ tag: "v1.10.0", commits: ["feat: x"], conflicts: [], changes });
        expect(text).toContain("Take this one soon");
        expect(text).toContain("shared editing protocol: `1` to `2`");
    });

    it("lists the files a merge could not settle, once each", () => {
        const output =
            "abc123\nsrc/a.ts\nsrc/b.ts\nsrc/a.ts\n\nAuto-merging src/a.ts\nCONFLICT (content)";
        expect(check.conflictedFiles(output)).toEqual(["src/a.ts", "src/b.ts"]);
        expect(check.conflictedFiles("abc123\n")).toEqual([]);
    });

    it("keeps a commit subject from closing the fence it is in", () => {
        const text = check.report({
            tag: "v1.10.0",
            commits: ["fix: ``` @everyone"],
            conflicts: ["CHANGELOG.md"],
            changes: [],
        });
        expect(text.match(/```/g)).toHaveLength(2);
        expect(text).toContain("1 file changed on both sides");
    });
});
