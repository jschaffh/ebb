/**
 * Automatic argument numbers on a mounted grid: what each page draws, and what
 * undo, a save, and a partner see of an extension label.
 */

import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Counted, so a test can say how often a column is worked out.
vi.mock("@/lib/grid/autoNumber", async (original) => {
    const actual = await original<typeof import("@/lib/grid/autoNumber")>();
    return { ...actual, autoNumbers: vi.fn(actual.autoNumbers) };
});

import HotGrid from "@/components/flow/HotGrid";
import { projectDoc } from "@/lib/collab/doc";
import { applyOp, type CollabOp } from "@/lib/collab/ops";
import { getReplica, replaceReplicaDoc } from "@/lib/collab/replica";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import type { EventId } from "@/lib/format/events";
import { autoNumbers } from "@/lib/grid/autoNumber";
import { applyRemote } from "@/lib/grid/remoteBridge";
import { serializeFlow } from "@/lib/persistence/flowFile";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { AUTOMATIC, CASE, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
    vi.clearAllMocks();
    useFlowStore.setState(AUTOMATIC);
});

afterEach(unmountNumbers);

describe("what each page draws", () => {
    it("numbers the 2AC against the 1NC on case, and never the block against the 2AC", async () => {
        const grid = await mountPage("case", {
            [CASE.NC1]: ["No solvency", null, "Alt cause", "Circumvention"],
            [CASE.AC2]: ["Ev answers this", "And empirics", "Not competitive", null],
            [CASE.BLOCK]: ["Extend it", "Ev is old", "Still an alt cause", "Conceded"],
        });

        expect(grid.labels(CASE.AC2, 4)).toEqual(["1NC #1.", "1NC #1.", "1NC #2.", null]);
        expect(grid.labels(CASE.BLOCK, 4)).toEqual([null, null, null, null]);
        // Drawn in front of the text, never part of it.
        expect(grid.hot.getDataAtCell(0, CASE.AC2)).toBe("Ev answers this");
        expect(grid.saved().meta).toEqual({});
    });

    it("numbers the block against the 2AC on offcase, and nothing else", async () => {
        const grid = await mountPage("offcase", {
            [OFF.NC1]: ["Uniqueness", "Link", "Impact"],
            [OFF.AC2]: ["No link", "Link turn", "No impact"],
            [OFF.BLOCK]: ["Link is about signal", "Turns case", null],
            [OFF.AR1]: ["No link", "New answer", "No impact"],
            [OFF.NR2]: ["Signal", "Turns", null],
        });

        expect(grid.labels(OFF.BLOCK, 3)).toEqual(["2AC #1.", "2AC #2.", null]);
        for (const col of [OFF.NC1, OFF.AC2, OFF.AR1, OFF.NR2])
            expect(grid.labels(col, 3)).toEqual([null, null, null]);
    });

    it.each<[EventId, number]>([
        ["ld", 5],
        ["pf", 8],
        ["parli", 5],
    ])("looks the same in both modes in %s", async (event, width) => {
        useFlowStore.setState({ label1arExtensions: true, labelBlockExtensions: true });
        const columns = Object.fromEntries(
            Array.from({ length: width }, (_, c) => [c, ["one", "two", "three"]]),
        );
        const grid = await mountPage("offcase", columns, {
            event,
            meta: { "0,0": { id: "a1" }, "0,2": { extended: true, extendOf: "a1" } },
        });
        const html = () =>
            Array.from({ length: 3 }, (_, r) =>
                Array.from({ length: width }, (_, c) => grid.hot.getCell(r, c)?.innerHTML),
            );

        const automatic = html();
        act(() => useFlowStore.getState().setArgNumbering("typed"));

        expect(html()).toEqual(automatic);
    });

    it("changes nothing in the file by going to Automatic and back", async () => {
        act(() => useFlowStore.setState({ argNumbering: "typed" }));
        const grid = await mountPage(
            "offcase",
            {
                [OFF.AC2]: ["2AC #1 No link", "2AC #2 Link turn"],
                [OFF.BLOCK]: ["Link is about signal", "2AC #2 Turns case"],
            },
            { meta: { [`0,${OFF.BLOCK}`]: { group: true, num: "4" } } },
        );
        const file = () => serializeFlow(useFlowStore.getState().round!);
        const before = file();

        act(() => useFlowStore.getState().setArgNumbering("automatic"));
        expect(grid.label(0, OFF.BLOCK)).toBe("2AC #4.");
        expect(file()).toBe(before);

        act(() => useFlowStore.getState().setArgNumbering("typed"));
        expect(grid.label(0, OFF.BLOCK)).toBeNull();
        expect(file()).toBe(before);
    });
});

describe("the pane of a split nobody is in", () => {
    it("counts an argument a partner adds, and leaves the other pane the focus", async () => {
        const grid = await mountPage("offcase", {
            [OFF.AC2]: ["No link", "Link turn"],
            [OFF.BLOCK]: ["Signal", "Turns case"],
        });
        const { round } = useFlowStore.getState();
        const other = round!.sheets.find((s) => s.id !== grid.sheetId)!;
        act(() => useFlowStore.setState({ splitSheetId: other.id }));
        render(<HotGrid sheetId={other.id} pane={2} />);
        act(() => useFlowStore.getState().focusPane(2));
        expect(grid.labels(OFF.BLOCK, 2)).toEqual(["2AC #1.", "2AC #2."]);

        const ctx = { actor: "sam", clock: createClock("sam", () => Date.now() + 5_000) };
        const ops: CollabOp[] = [
            { kind: "insertRow", sheetId: grid.sheetId, row: 0 },
            { kind: "cellText", sheetId: grid.sheetId, col: OFF.AC2, row: 0, text: "Overview" },
        ];
        const doc = ops.reduce((was, op) => applyOp(was, op, ctx), getReplica()!);
        act(() => void applyRemoteDoc(useFlowStore.getState().round!, doc));

        expect(grid.labels(OFF.BLOCK, 3)).toEqual([null, "2AC #2.", "2AC #3."]);
        expect(useFlowStore.getState().focusedPane).toBe(2);
    });
});

describe("the cost of typing", () => {
    it("works a 60-row column out once per change, and not at all while typing", async () => {
        const grid = await mountPage("offcase", {
            [OFF.AC2]: Array.from({ length: 60 }, (_, r) => `their argument ${r}`),
            [OFF.BLOCK]: Array.from({ length: 60 }, (_, r) => `my answer ${r}`),
        });
        const counted = vi.mocked(autoNumbers);

        counted.mockClear();
        act(() => grid.hot.setDataAtCell(5, OFF.BLOCK, "reworded"));
        expect(counted).toHaveBeenCalledTimes(1);

        grid.hot.selectCell(6, OFF.BLOCK);
        act(() => grid.hot.getActiveEditor()!.beginEditing());
        counted.mockClear();
        const box = document.querySelector<HTMLTextAreaElement>("textarea.handsontableInput")!;
        for (const text of ["m", "my", "my new"]) {
            act(() => {
                box.value = text;
                box.dispatchEvent(new InputEvent("input", { bubbles: true }));
            });
        }
        expect(counted).not.toHaveBeenCalled();
    });
});

describe("extension labels", () => {
    const OFFCASE_2AC = {
        [OFF.AC2]: ["No link", "Link turn", "No impact"],
        [OFF.BLOCK]: ["Signal", null, "Turns case"],
    };

    it("labels an extended 2AC argument in the 1AR with the number the block answers", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", OFFCASE_2AC);
        grid.hot.selectCell(2, OFF.AC2);

        grid.run("cell.extend");

        expect(grid.label(2, OFF.BLOCK)).toBe("2AC #3.");
        expect(grid.label(2, OFF.AR1)).toBe("Extend 2AC #3:");
        // It takes the arrow's place.
        expect(grid.arrow(2, OFF.AR1)).toBeNull();
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("draws the usual arrow with them off", async () => {
        const grid = await mountPage("offcase", OFFCASE_2AC);
        grid.hot.selectCell(2, OFF.AC2);

        grid.run("cell.extend");

        expect(grid.label(2, OFF.AR1)).toBeNull();
        expect(grid.arrow(2, OFF.AR1)).toBe("->");
    });

    it("labels an extended 1NC argument in the block on case", async () => {
        useFlowStore.setState({ labelBlockExtensions: true });
        const grid = await mountPage("case", {
            [CASE.NC1]: ["No solvency", "Alt cause"],
            [CASE.AC2]: ["Ev answers this", "Not competitive"],
        });
        grid.hot.selectCell(1, CASE.NC1);

        grid.run("cell.extend");

        expect(grid.label(1, CASE.BLOCK)).toBe("Extend 1NC #2:");
        expect(grid.label(1, CASE.AC2)).toBe("1NC #2.");
    });

    it("leaves a new answer in the same column without one", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", { ...OFFCASE_2AC, [OFF.AR1]: ["New answer"] });

        expect(grid.label(0, OFF.AR1)).toBeNull();
        expect(grid.arrow(0, OFF.AR1)).toBeNull();
    });

    it("follows the argument when its number changes", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", OFFCASE_2AC);
        grid.hot.selectCell(2, OFF.AC2);
        grid.run("cell.extend");

        // One fewer argument above it.
        act(() => grid.hot.setDataAtCell(0, OFF.AC2, ""));
        expect(grid.label(2, OFF.AR1)).toBe("Extend 2AC #2:");

        act(() => grid.hot.setDataAtCell(2, OFF.AC2, "2AC #7 No impact"));
        expect(grid.label(2, OFF.AR1)).toBe("Extend 2AC #7:");
    });

    it("goes back to the arrow once the argument is gone", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", OFFCASE_2AC);
        grid.hot.selectCell(2, OFF.AC2);
        grid.run("cell.extend");

        act(() => grid.hot.setDataAtCell(2, OFF.AC2, ""));

        expect(grid.label(2, OFF.AR1)).toBeNull();
        expect(grid.arrow(2, OFF.AR1)).toBe("->");
    });

    it("leaves a typed marker out of the copy, because the label says it", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", { [OFF.AC2]: ["2AC #4 No link", "warrant"] });
        grid.hot.selectCell(0, OFF.AC2, 1, OFF.AC2);

        grid.run("cell.extend");

        expect(grid.hot.getDataAtCell(0, OFF.AR1)).toBe("No link");
        expect(grid.hot.getDataAtCell(1, OFF.AR1)).toBe("warrant");
        expect(grid.hot.getDataAtCell(0, OFF.AC2)).toBe("2AC #4 No link");
        expect(grid.label(0, OFF.AR1)).toBe("Extend 2AC #4:");
        expect(grid.label(1, OFF.AR1)).toBeNull();
        expect(grid.partner().data[0][OFF.AR1]).toBe("No link");
    });

    it("keeps the marker in the copy while labels are off", async () => {
        const grid = await mountPage("offcase", { [OFF.AC2]: ["2AC #4 No link"] });
        grid.hot.selectCell(0, OFF.AC2);

        grid.run("cell.extend");

        expect(grid.hot.getDataAtCell(0, OFF.AR1)).toBe("2AC #4 No link");
    });

    it("writes the text Settings holds", async () => {
        useFlowStore.setState({ label1arExtensions: true, extensionMarker: "Pull %Number%---" });
        const grid = await mountPage("offcase", OFFCASE_2AC);
        grid.hot.selectCell(1, OFF.AC2);

        grid.run("cell.extend");

        expect(grid.label(1, OFF.AR1)).toBe("Pull 2---");
    });

    it("undoes and redoes with the argument's name, on both screens", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", OFFCASE_2AC, {
            meta: { [`2,${OFF.AC2}`]: { starred: true } },
        });
        grid.hot.selectCell(2, OFF.AC2);

        grid.run("cell.extend");
        const { id } = grid.marks(2, OFF.AC2);
        expect(id).toBeTruthy();
        expect(grid.marks(2, OFF.AR1)).toEqual({ starred: true, extended: true, extendOf: id });

        grid.run("edit.undo");
        expect(grid.marks(2, OFF.AC2)).toEqual({ starred: true });
        expect(grid.marks(2, OFF.AR1)).toEqual({});
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        grid.run("edit.redo");
        expect(grid.label(2, OFF.AR1)).toBe("Extend 2AC #3: *");
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("undoes and redoes on the argument's own row after a partner moved it", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", OFFCASE_2AC);
        grid.hot.selectCell(2, OFF.AC2);
        grid.run("cell.extend");
        const { id } = grid.marks(2, OFF.AC2);
        let time = Date.now() + 5_000;
        const partner = { actor: "sam", clock: createClock("sam", () => time++) };
        const land = (op: CollabOp) => {
            const before = getReplica()!;
            const after = applyOp(before, op, partner);
            act(() => {
                replaceReplicaDoc(after);
                const { round, applyRemoteRound } = useFlowStore.getState();
                applyRemoteRound(projectDoc(after, round!, before));
                applyRemote(before, after);
            });
        };

        land({ kind: "insertCell", sheetId: grid.sheetId, col: OFF.AC2, row: 0 });
        expect(grid.marks(3, OFF.AC2)).toEqual({ id });

        grid.run("edit.undo");
        expect(grid.marks(3, OFF.AC2)).toEqual({});
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        grid.run("edit.redo");
        expect(grid.marks(3, OFF.AC2)).toEqual({ id });
        expect(grid.label(2, OFF.AR1)).toBe("Extend 2AC #3:");
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        // The argument itself goes, and the extension can still be undone.
        land({ kind: "removeCell", sheetId: grid.sheetId, col: OFF.AC2, row: 3 });
        expect(grid.arrow(2, OFF.AR1)).toBe("->");
        grid.run("edit.undo");
        expect(grid.hot.getDataAtCell(2, OFF.AR1)).toBeFalsy();
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("comes off with the rest of the labels", async () => {
        useFlowStore.setState({ label1arExtensions: true });
        const grid = await mountPage("offcase", OFFCASE_2AC);
        grid.hot.selectCell(2, OFF.AC2);
        grid.run("cell.extend");

        grid.run("format.clearLabels");

        expect(grid.marks(2, OFF.AR1)).toEqual({});
        expect(grid.label(2, OFF.AR1)).toBeNull();
    });
});
