/**
 * Lines of a file landing on a mounted grid: put at the cursor, dragged from
 * beside it, taken back with undo, and seen by a partner.
 */

import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { toast } = vi.hoisted(() => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));

import HotGrid from "@/components/flow/HotGrid";
import { endFileDrag, startFileDrag } from "@/components/flow/useDragPieces";
import { projectDoc } from "@/lib/collab/doc";
import { driftedSheetIds, getReplica } from "@/lib/collab/replica";
import { executeCommand } from "@/lib/commands/commands";
import { argumentAtCursor, putAtCursor } from "@/lib/files/atCursor";
import { fileCells } from "@/lib/files/fileCells";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { letGo } from "@/lib/grid/pieceInHand";
import { makeFlowRound, makeFlowSheet, type CellMeta, type FlowSheet } from "@/lib/model/flow";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { focusedSheetId, useFlowStore } from "@/lib/store/useFlowStore";

import { handOn, LOWER, transfer, UPPER } from "../../support/dragging";
import { outlineOf } from "../../support/outline";

vi.setConfig({ testTimeout: 30_000 });

// A page that starts with the 1NC: the 2AC answers it, and the block answers that.
const AC2 = 1;
const BLOCK = 2;

const LINES = outlineOf(`
    block: Link---Signaling
    tag: Arms sales signal resolve | Smith 24
    tag: Cuts read as weakness | Jones 23
    block: AT: Perm
    tag: Perm severs
`);
const block = (at = 0) => fileCells(LINES, at, "Deterrence DA");

const DATA: (string | null)[][] = [
    ["shell", "2AC #1 No link", null],
    [null, "2AC #2 Turn", null],
    [null, "2AC #3 No impact", "mine"],
    [null, "2AC #4 Perm", null],
];

/** A sheet's text as wide as it was given here, however wide the grid saved it. */
const text = ({ data }: FlowSheet, width = 3) =>
    data.map((row) => Array.from({ length: width }, (_, col) => row[col] ?? null));

function Pane() {
    const id = useFlowStore((s) => s.activeSheetId);
    return id ? <HotGrid sheetId={id} pane={1} /> : null;
}

async function mount(data = DATA, meta: Record<string, CellMeta> = {}) {
    const round = makeFlowRound();
    const sheet: FlowSheet = {
        ...makeFlowSheet({ title: "Deterrence DA", group: "neg", order: 0 }),
        data,
        meta,
    };
    const next = { ...makeFlowSheet({ title: "2.", group: "neg", order: 1 }), data: [["other"]] };
    round.sheets = [round.sheets[0], sheet, next];
    act(() => useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id }));
    render(<Pane />);
    await waitFor(() => expect(getActiveHot()?.getDataAtCell(0, 0)).toBe(data[0][0]));
    const hot = getActiveHot()!;
    const saved = (id = sheet.id) =>
        useFlowStore.getState().round!.sheets.find((s) => s.id === id)!;
    return {
        hot,
        sheetId: sheet.id,
        nextId: next.id,
        saved,
        ...handOn(hot),
        stand: (row: number, col: number) => act(() => void hot.selectCell(row, col)),
        put: (cells = block()) => act(() => putAtCursor(cells)),
        undo: () => act(() => executeCommand("edit.undo")),
        redo: () => act(() => executeCommand("edit.redo")),
        cursor: () => hot.getSelectedLast()!.slice(0, 2),
        /** What the 2AC said, and what the block has on the same row. */
        pairs: () =>
            saved().data.map((row) =>
                [row[AC2] ?? "", (row[BLOCK] ?? "").split("\n")[0]].join(" | "),
            ),
        partner: () =>
            projectDoc(getReplica()!, useFlowStore.getState().round!).sheets.find(
                (s) => s.id === sheet.id,
            )!,
        drifted: () => driftedSheetIds(useFlowStore.getState().round!),
    };
}

beforeEach(() => vi.clearAllMocks());

afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
        letGo();
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            argNumbering: "typed",
            matchDroppedAnswers: false,
        });
        useCollabStore.getState().reset();
    });
    resetMetaUndo();
});

describe("putting a line at the cursor", () => {
    it("brings a block and its cards, and keeps every answer beside its argument", async () => {
        const m = await mount();
        m.stand(1, BLOCK);
        m.put();
        expect(m.pairs()).toEqual([
            "2AC #1 No link | ",
            "2AC #2 Turn | Link---Signaling",
            " | Arms sales signal resolve",
            " | Cuts read as weakness",
            "2AC #3 No impact | mine",
            "2AC #4 Perm | ",
        ]);
        expect(m.saved().data[2][BLOCK]).toBe("Arms sales signal resolve\nSmith 24");
        expect(m.drifted()).toEqual([]);
    });

    it("saves the ref, kind and block of every cell, through the file and back", async () => {
        const m = await mount();
        m.stand(1, BLOCK);
        m.put();
        const { round } = useFlowStore.getState();
        const again = parseFlowFile(serializeFlow(round!)).sheets.find((s) => s.id === m.sheetId)!;
        const marks = [1, 2, 3].map((row) => again.meta[`${row},${BLOCK}`]);
        expect(marks.map((mark) => mark.source?.ref)).toEqual([0, 1, 2].map((i) => LINES[i].ref));
        expect(marks[0].kind).toBe("block");
        expect(marks.slice(1).every((mark) => mark.card)).toBe(true);
        expect(marks[0].block).toBeDefined();
        expect(new Set(marks.map((mark) => mark.block)).size).toBe(1);
    });

    it("goes to the next argument with no answer, so three take no other key", async () => {
        const m = await mount();
        m.stand(0, BLOCK);
        m.put();
        expect(m.pairs()[m.cursor()[0]]).toBe("2AC #2 Turn | ");
        m.put();
        // The third already has an answer, so it is passed over.
        expect(m.pairs()[m.cursor()[0]]).toBe("2AC #4 Perm | ");
        m.put();
        expect(m.pairs()).toEqual([
            "2AC #1 No link | Link---Signaling",
            " | Arms sales signal resolve",
            " | Cuts read as weakness",
            "2AC #2 Turn | Link---Signaling",
            " | Arms sales signal resolve",
            " | Cuts read as weakness",
            "2AC #3 No impact | mine",
            "2AC #4 Perm | Link---Signaling",
            " | Arms sales signal resolve",
            " | Cuts read as weakness",
        ]);
        // Nothing is left to answer, so the cursor is where more would be added.
        expect(m.cursor()).toEqual([9, BLOCK]);
        m.put(block(3));
        expect(m.pairs().slice(-3)).toEqual([
            " | Cuts read as weakness",
            " | AT: Perm",
            " | Perm severs",
        ]);
    });

    it("goes under what is already in the cell, and never over it", async () => {
        const m = await mount();
        m.stand(2, BLOCK);
        m.put(block(4));
        expect(m.pairs().slice(2, 5)).toEqual([
            "2AC #3 No impact | mine",
            " | Perm severs",
            "2AC #4 Perm | ",
        ]);
    });

    it("puts a block after the one the cursor is in, wherever in it that is", async () => {
        const m = await mount();
        m.stand(3, BLOCK);
        m.put();
        for (const row of [3, 4, 5]) {
            m.stand(row, BLOCK);
            m.put(block(3));
            expect(m.pairs().slice(5)).toEqual([
                " | Cuts read as weakness",
                " | AT: Perm",
                " | Perm severs",
            ]);
            m.undo();
        }
    });

    it("is one undo and one redo, and leaves the cursor where it was put", async () => {
        const m = await mount();
        const before = text(m.saved());
        m.stand(1, BLOCK);
        m.put();
        const after = structuredClone(m.saved());
        m.undo();
        expect(text(m.saved())).toEqual(before);
        expect(m.saved().meta).toEqual({});
        expect(m.cursor()).toEqual([1, BLOCK]);
        expect(m.drifted()).toEqual([]);
        expect(m.partner().data[2][BLOCK]).toBe("mine");
        m.redo();
        expect(m.saved().data).toEqual(after.data);
        expect(m.saved().meta).toEqual(after.meta);
        expect(m.drifted()).toEqual([]);
    });

    it("undoes one block of several and leaves the rest", async () => {
        const m = await mount();
        m.stand(0, BLOCK);
        m.put();
        m.put();
        m.undo();
        expect(m.pairs()).toEqual([
            "2AC #1 No link | Link---Signaling",
            " | Arms sales signal resolve",
            " | Cuts read as weakness",
            "2AC #2 Turn | ",
            "2AC #3 No impact | mine",
            "2AC #4 Perm | ",
        ]);
    });

    it("keeps an open cell's text, and does not lose the line", async () => {
        const m = await mount();
        m.stand(1, BLOCK);
        act(() => {
            m.hot.getActiveEditor()!.beginEditing();
            m.hot.getActiveEditor()!.setValue("half typed");
        });
        m.put(block(4));
        expect(m.pairs().slice(1, 3)).toEqual(["2AC #2 Turn | half typed", " | Perm severs"]);
    });

    it("says nothing changed for a line with no words, or a partner only viewing", async () => {
        const m = await mount();
        const before = text(m.saved());
        m.stand(1, BLOCK);
        m.put([]);
        expect(toast).toHaveBeenCalledWith("There are no words on that line");
        act(() => useCollabStore.setState({ selfRole: "viewer" }));
        m.put();
        expect(toast).toHaveBeenCalledWith("You are viewing this round, not editing it");
        expect(text(m.saved())).toEqual(before);
    });

    it("answers what a blank linked cell was waiting to answer", async () => {
        const m = await mount(DATA, { "1,1": { id: "turn" }, "3,2": { replyTo: "turn" } });
        m.stand(3, BLOCK);
        m.put();
        expect(m.saved().meta[`3,${BLOCK}`].replyTo).toBe("turn");
        m.undo();
        expect(m.saved().meta[`3,${BLOCK}`]).toEqual({ replyTo: "turn" });
    });
});

describe("the argument beside the cursor", () => {
    it("is the one its row falls in, without the number typed on it", async () => {
        const m = await mount([...DATA, [null, null, null]]);
        m.stand(1, BLOCK);
        expect(argumentAtCursor()).toBe("Turn");
        m.stand(4, BLOCK);
        expect(argumentAtCursor()).toBe("Perm");
    });

    it("is nothing in a speech that answers none", async () => {
        const m = await mount();
        m.stand(0, 0);
        expect(argumentAtCursor()).toBe("");
    });
});

describe("dragging a line onto the flow", () => {
    const drag = (cells = block()) => {
        const dt = transfer();
        act(() => void startFileDrag(dt as unknown as DataTransfer, cells));
        return dt;
    };
    const bar = () => document.querySelector(".flow-drop-bar");

    it("shows the bar where it will land, and lands there", async () => {
        const m = await mount();
        const dt = drag();
        expect(dt.types).toContain("application/x-ebb-piece");
        expect(m.over(dt, 1, BLOCK, UPPER)).toBe(true);
        expect(bar()?.className).toContain("at-top");
        m.drop(dt, 1, BLOCK, UPPER);
        act(endFileDrag);
        expect(m.pairs().slice(1, 5)).toEqual([
            "2AC #2 Turn | Link---Signaling",
            " | Arms sales signal resolve",
            " | Cuts read as weakness",
            "2AC #3 No impact | mine",
        ]);
        expect(m.saved().meta[`1,${BLOCK}`].source?.ref).toBe(LINES[0].ref);
        expect(bar()).toBeNull();
        expect(m.drifted()).toEqual([]);
        m.undo();
        expect(text(m.saved())).toEqual(DATA);
    });

    it("goes above or below what is there, like a block that was on the flow", async () => {
        const m = await mount();
        m.drop(drag(block(4)), 2, BLOCK, LOWER);
        act(endFileDrag);
        expect(m.pairs().slice(2, 4)).toEqual(["2AC #3 No impact | mine", " | Perm severs"]);
    });

    it("lands on the sheet it was carried to", async () => {
        const m = await mount();
        const dt = drag();
        act(() => useFlowStore.getState().setActiveSheet(m.nextId));
        m.drop(dt, 1, BLOCK);
        act(endFileDrag);
        expect(m.saved(m.nextId).data[1][BLOCK]).toBe("Link---Signaling");
        expect(text(m.saved())).toEqual(DATA);
        act(() => useFlowStore.getState().setActiveSheet(m.sheetId));
        m.undo();
        expect(focusedSheetId(useFlowStore.getState())).toBe(m.nextId);
        expect(text(m.saved(m.nextId), 1)).toEqual([["other"]]);
    });

    it("changes nothing when it is let go anywhere else, and goes back to its sheet", async () => {
        const m = await mount();
        const dt = drag();
        m.over(dt, 1, BLOCK);
        act(() => useFlowStore.getState().setActiveSheet(m.nextId));
        act(endFileDrag);
        expect(focusedSheetId(useFlowStore.getState())).toBe(m.sheetId);
        expect(text(m.saved())).toEqual(DATA);
        expect(bar()).toBeNull();
        m.undo();
        expect(text(m.saved())).toEqual(DATA);
    });

    it("leaves no bar behind on any pane when the browser says nothing but the end", async () => {
        const m = await mount();
        const dt = drag();
        m.over(dt, 1, BLOCK);
        expect(bar()).not.toBeNull();
        act(endFileDrag);
        expect(bar()).toBeNull();
        expect(document.querySelector(".cell-aimed")).toBeNull();
    });

    it("does not start for a partner who is only viewing", async () => {
        await mount();
        act(() => useCollabStore.setState({ selfRole: "viewer" }));
        const dt = transfer();
        expect(startFileDrag(dt as unknown as DataTransfer, block())).toBe(false);
        expect(dt.types).toEqual([]);
    });
});

it("takes its argument's number when dropped answers are to match", async () => {
    const m = await mount([
        ["shell", "2AC #1 No link", "a"],
        [null, null, "b"],
        [null, "2AC #2 Turn", null],
    ]);
    act(() => useFlowStore.setState({ argNumbering: "automatic", matchDroppedAnswers: true }));
    m.stand(2, BLOCK);
    m.put(block(3));
    expect(m.hot.getCell(2, BLOCK)?.textContent).toContain("2AC #2");
});

describe("many at random", () => {
    /** Small and repeatable, so a failing run can be run again. */
    function dice(seed: number) {
        let state = seed;
        return (n: number) => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return state % n;
        };
    }

    it("loses no cell, doubles none, and moves no answer off its argument", async () => {
        const m = await mount();
        const roll = dice(8);
        const own = () =>
            m
                .saved()
                .data.flatMap((row) =>
                    row.slice(0, 3).filter((text) => text && !/\n|---|AT:|severs/.test(text)),
                );
        const beside = () => {
            const row = m.saved().data.findIndex((cells) => cells[BLOCK] === "mine");
            return m
                .saved()
                .data.slice(0, row + 1)
                .findLast((cells) => cells[AC2])?.[AC2];
        };
        const start = own().toSorted();
        const refs = () => Object.values(m.saved().meta).flatMap(({ source }) => source?.ref ?? []);
        const ROUNDS = 40;
        let put = 0;
        for (let i = 0; i < ROUNDS; i++) {
            const cells = block([0, 1, 3, 4][roll(4)]);
            m.stand(roll(m.saved().data.length + 2), BLOCK);
            m.put(cells);
            put += cells.length;
            expect(refs()).toHaveLength(put);
            expect(own().toSorted()).toEqual(start);
            expect(beside()).toBe("2AC #3 No impact");
            if (roll(3) === 0) {
                const now = structuredClone(m.saved().data);
                m.undo();
                expect(refs()).toHaveLength(put - cells.length);
                m.redo();
                expect(m.saved().data).toEqual(now);
            }
        }
        expect(m.drifted()).toEqual([]);
        for (let i = 0; i < ROUNDS; i++) m.undo();
        expect(text(m.saved())).toEqual(DATA);
        expect(m.drifted()).toEqual([]);
    });
});

it("wears no rail until a document has it, and loses its ref with its text", async () => {
    const m = await mount();
    m.stand(1, BLOCK);
    m.put(block(4));
    expect(m.hot.getCell(1, BLOCK)?.className).not.toContain("cell-linked");
    m.stand(1, BLOCK);
    act(() => m.hot.emptySelectedCells());
    expect(m.saved().meta[`1,${BLOCK}`]?.source).toBeUndefined();
});
