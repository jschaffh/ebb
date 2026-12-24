import { describe, expect, it } from "vitest";

import {
    addRow,
    editRow,
    followTable,
    missingDefaults,
    problemsIn,
    removeRow,
    type Row,
    rowsFrom,
    settleRow,
    tableOf,
} from "@/lib/plus/abbreviationRows";
import { DEFAULT_ABBREVIATIONS, MAX_ABBREVIATIONS } from "@/lib/plus/abbreviations";

const start = () => rowsFrom({ "t/": "Turn:", dtd: "debater", dta: "argument" });
const messages = (rows: Row[]) => [...problemsIn(rows).values()].map((p) => p.message);
const shown = (rows: Row[]) => rows.map((row) => `${row.trigger}=${row.words}`);

describe("what the rows save", () => {
    it("is the table they came from, in its order", () => {
        expect(Object.entries(tableOf(start()))).toEqual([
            ["t/", "Turn:"],
            ["dtd", "debater"],
            ["dta", "argument"],
        ]);
    });

    it("follows a rename in place", () => {
        const rows = editRow(start(), 1, { trigger: "dtd/" });
        expect(Object.keys(tableOf(rows))).toEqual(["t/", "dtd/", "dta"]);
    });

    it("leaves out a new row until it has both halves", () => {
        let rows = addRow(start());
        const id = rows[3].id;
        expect(tableOf(rows)).toEqual(tableOf(start()));
        rows = editRow(rows, id, { trigger: "x/" });
        expect(tableOf(rows)).toEqual(tableOf(start()));
        expect(messages(rows)).toEqual(["Not saved. It needs words to turn into."]);
        rows = editRow(rows, id, { words: "extinction" });
        expect(tableOf(rows)).toEqual({ ...tableOf(start()), "x/": "extinction" });
    });

    it("keeps the entry a row held while what is in it cannot be saved", () => {
        for (const trigger of ["", "two words", "dta", "x".repeat(33)]) {
            const rows = editRow(start(), 1, { trigger });
            expect(problemsIn(rows).get(1)?.field).toBe("trigger");
            expect(tableOf(rows)).toEqual(tableOf(start()));
        }
        for (const words of ["", "   ", "x".repeat(501)]) {
            const rows = editRow(start(), 1, { words });
            expect(problemsIn(rows).get(1)?.field).toBe("words");
            expect(tableOf(rows)).toEqual(tableOf(start()));
        }
    });

    it("goes back to the row as it was last left, not to a half-typed step", () => {
        let rows = start();
        for (const trigger of ["dt", "d", ""]) rows = editRow(rows, 1, { trigger });
        expect(tableOf(rows)).toEqual(tableOf(start()));
        rows = settleRow(editRow(rows, 1, { trigger: "dd" }), 1);
        rows = editRow(rows, 1, { trigger: "" });
        expect(Object.keys(tableOf(rows))).toEqual(["t/", "dd", "dta"]);
    });
});

describe("two rows with one trigger", () => {
    it("leaves it with the row that had it, wherever the new one is", () => {
        const above = editRow(start(), 0, { trigger: "dta" });
        expect([...problemsIn(above).keys()]).toEqual([0]);
        expect(messages(above)).toEqual(["Not saved. dta is already in the list."]);
        expect(tableOf(above)).toEqual({ "t/": "Turn:", dtd: "debater", dta: "argument" });

        const below = editRow(start(), 2, { trigger: "t/" });
        expect([...problemsIn(below).keys()]).toEqual([2]);
    });

    it("passes it on when the first row lets it go", () => {
        const rows = editRow(start(), 0, { trigger: "dta" });
        expect(tableOf(removeRow(rows, 2))).toEqual({ dta: "Turn:", dtd: "debater" });
        const renamed = editRow(rows, 2, { trigger: "arg" });
        expect(tableOf(renamed)).toEqual({ dta: "Turn:", dtd: "debater", arg: "argument" });
    });

    it("tells triggers that differ by case apart", () => {
        const rows = editRow(start(), 0, { trigger: "DTA" });
        expect(problemsIn(rows).size).toBe(0);
    });

    it("lets a row take what a blanked one used to hold", () => {
        let rows = editRow(start(), 1, { trigger: "" });
        rows = settleRow(editRow(rows, 0, { trigger: "dtd" }), 0);
        expect(tableOf(rows)).toEqual({ dtd: "Turn:", dta: "argument" });
        // The blanked row has nothing left to put back in its place.
        rows = editRow(rows, 0, { trigger: "" });
        expect(tableOf(rows)).toEqual({ dtd: "Turn:", dta: "argument" });
    });
});

describe("the defaults that are missing", () => {
    it("is none for a new list", () => {
        expect(missingDefaults(rowsFrom(DEFAULT_ABBREVIATIONS))).toEqual([]);
    });

    it("is the ones taken out, and never one given other words", () => {
        const table = { ...DEFAULT_ABBREVIATIONS, "nu/": "NUQ" };
        const rows = rowsFrom(table).filter((row) => row.trigger !== "dta");
        expect(missingDefaults(rows)).toEqual([["dta", "drop the argument"]]);
    });

    it("counts a row still being typed, and an entry a row still holds", () => {
        const typed = editRow(addRow([]), 1, { trigger: "dta" });
        expect(missingDefaults(typed).map(([t]) => t)).not.toContain("dta");
        const blanked = editRow(start(), 2, { trigger: "" });
        expect(missingDefaults(blanked).map(([t]) => t)).not.toContain("dta");
    });

    it("stops at the most the list can hold", () => {
        const full = Array.from({ length: MAX_ABBREVIATIONS - 1 }, (_, i) => [`w${i}`, "x"]);
        expect(missingDefaults(rowsFrom(Object.fromEntries(full)))).toHaveLength(1);
    });
});

describe("a table that changed elsewhere", () => {
    it("changes nothing when it says what the rows say", () => {
        const rows = editRow(start(), 1, { trigger: "" });
        expect(followTable(rows, { ...tableOf(rows) }, null)).toBe(rows);
    });

    it("brings in what was added, changed, moved and removed", () => {
        const rows = followTable(start(), { dta: "arg", "n/": "new", "t/": "Turn:" }, null);
        expect(shown(rows)).toEqual(["dta=arg", "n/=new", "t/=Turn:"]);
        // The fields stay the ones on the page.
        expect(rows[0].id).toBe(2);
        expect(rows[2].id).toBe(0);
        expect(new Set(rows.map((r) => r.id)).size).toBe(3);
    });

    it("leaves the row being typed in as it is", () => {
        const rows = editRow(start(), 1, { words: "debater, becau" });
        const next = followTable(rows, { "t/": "Turning:", dtd: "other", dta: "argument" }, 1);
        expect(shown(next)).toEqual(["t/=Turning:", "dtd=debater, becau", "dta=argument"]);
        // What the other window saved is what this row falls back to.
        expect(tableOf(editRow(next, 1, { words: "" })).dtd).toBe("other");
    });

    it("keeps a row that is not saved, where it was", () => {
        let rows = addRow(start());
        rows = editRow(rows, rows[3].id, { trigger: "x/" });
        rows = editRow(rows, 0, { trigger: "dta" });
        const next = followTable(rows, { "t/": "Turn:", dta: "arg" }, null);
        expect(shown(next)).toEqual(["dta=Turn:", "dta=arg", "x/="]);
        expect(messages(next)).toEqual([
            "Not saved. dta is already in the list.",
            "Not saved. It needs words to turn into.",
        ]);
        expect(tableOf(next)).toEqual({ "t/": "Turn:", dta: "arg" });
    });

    it("gives a half-typed row the entry another window finished", () => {
        const rows = editRow(addRow(start()), 3, { trigger: "x/" });
        const next = followTable(rows, { ...tableOf(start()), "x/": "extinction" }, 3);
        expect(shown(next).slice(3)).toEqual(["x/="]);
        expect(tableOf(next)["x/"]).toBe("extinction");
    });

    it("lets go of an entry removed elsewhere once the cursor is off it", () => {
        const table = { "t/": "Turn:", dta: "argument" };
        const typing = followTable(start(), table, 1);
        expect(shown(typing)).toContain("dtd=debater");
        expect(shown(followTable(settleRow(typing, 1), table, null))).toEqual([
            "t/=Turn:",
            "dta=argument",
        ]);
    });
});
