/**
 * Lines that are more of an answer, put on, taken off, pasted, copied and typed again: the
 * answers under them keep the numbers they had.
 */
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

import HotGrid from "@/components/flow/HotGrid";
import { executeCommand } from "@/lib/commands/commands";
import { argumentAtCursor, putAtCursor } from "@/lib/files/atCursor";
import { readMarks } from "@/lib/grid/cellMarks";
import { gridCol } from "@/lib/grid/colSpace";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { makeFlowRound, makeFlowSheet, type CellMeta } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { AUTOMATIC, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";

vi.setConfig({ testTimeout: 60_000 });

const plain = { enterKeepsNumber: false, insertPaste: false };
beforeEach(() => useFlowStore.setState({ ...AUTOMATIC, argMarker: "%Number%", ...plain }));
afterEach(() => {
    unmountNumbers();
    useFlowStore.setState(plain);
});

const { AC2, BLOCK } = OFF;
const HEADER = "format.toggleHeader";
const THEIRS = ["v", "w", "x", "y", "z", "q"];
type Page = Awaited<ReturnType<typeof mountPage>>;
const page = (block: (string | null)[], meta: Record<string, CellMeta> = {}, ac2 = THEIRS) =>
    mountPage("offcase", { [AC2]: ac2 as (string | null)[], [BLOCK]: block }, { meta });
const write = (grid: Page, text: string) => {
    act(() => grid.hot.getActiveEditor()!.beginEditing());
    act(() => grid.hot.getActiveEditor()!.setValue(text));
};
const type = (grid: Page, text: string) => {
    write(grid, text);
    grid.press({ key: "Enter", code: "Enter" });
};
/** A header on the first row with these lines typed under it with Enter. */
const headed = async (lines: string[], below: (string | null)[], col = BLOCK) => {
    const grid = await page([null, ...lines.map(() => null), ...below]);
    grid.hot.selectCell(0, col);
    grid.run(HEADER);
    for (const text of ["H", ...lines]) type(grid, text);
    return grid;
};
const clipboard = (text = "") => {
    const store = new Map([["text/plain", text]]);
    return {
        target: document.body,
        composedPath: () => [document.body],
        preventDefault: () => {},
        clipboardData: {
            setData: (t: string, value: string) => void store.set(t, value),
            getData: (t: string) => store.get(t) ?? "",
        },
    };
};
const clip = (grid: Page, key: "onCopy" | "onCut" | "onPaste", event: unknown) => {
    grid.hot.listen();
    const plugin = grid.hot.getPlugin("copyPaste") as unknown as Record<
        string,
        (e: unknown) => void
    >;
    act(() => plugin[key](event));
};
const card = (text: string) => ({ text, meta: { card: true } as CellMeta });

/** Two pages on the one grid a pane has, as switching sheets leaves it. */
const twoPages = async (first: (string | null)[], second: (string | null)[]) => {
    const round = makeFlowRound({});
    const sheets = [first, second].map((block, order) => ({
        ...makeFlowSheet({ title: `${order}`, group: "neg", order }),
        data: THEIRS.map((text, row) => [null, text, block[row] ?? null]),
        meta: {},
    }));
    round.sheets = [...round.sheets.filter((s) => s.kind === "cx"), ...sheets];
    useFlowStore.getState().loadRound(round, { activeSheetId: sheets[0].id });
    useFlowStore.setState({ splitSheetId: null });
    const view = render(<HotGrid sheetId={sheets[0].id} pane={1} />);
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    const hot = getActiveHot()!;
    return {
        hot,
        go: (at: 0 | 1) =>
            act(() => {
                useFlowStore.setState({ activeSheetId: sheets[at].id });
                view.rerender(<HotGrid sheetId={sheets[at].id} pane={1} />);
            }),
        type: (text: string) => {
            act(() => hot.getActiveEditor()!.beginEditing());
            act(() => hot.getActiveEditor()!.setValue(text));
            act(() => hot.getActiveEditor()!.finishEditing());
        },
        marks: (row: number) => readMarks(hot, row, gridCol(BLOCK)),
    };
};

describe("Meta+M", () => {
    it("leaves a partner the marks of the column it moved a cell in", async () => {
        const grid = await page(["a", "b", "c", "d"], {
            [`0,${BLOCK}`]: { num: "2" },
            [`1,${BLOCK}`]: { card: true },
        });
        grid.hot.selectCell(3, BLOCK);
        grid.run("cell.move");
        grid.press({ key: "ArrowDown", code: "ArrowDown", keyCode: 40 });
        grid.press({ key: "Enter", code: "Enter", keyCode: 13 });
        expect(grid.hot.getDataAtCell(4, BLOCK)).toBe("d");
        expect(grid.saved().meta).toEqual({
            [`0,${BLOCK}`]: { num: "2" },
            [`1,${BLOCK}`]: { card: true },
        });
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });
});

describe("Meta+Enter line after line", () => {
    it("leaves the answers below their numbers", async () => {
        const grid = await page(["a", null, "c", "d"]);
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        write(grid, "second line");
        grid.run("cell.numberArg");
        expect(grid.hot.getDataAtCol(BLOCK).slice(0, 5)).toEqual([
            "a",
            "second line",
            "",
            "c",
            "d",
        ]);
        type(grid, "third line");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, "3", "4"]);
    });
});

describe("more than one line put down where one fits", () => {
    it("leaves the answers below a header their numbers", async () => {
        const grid = await headed([], [null, "c", "d"]);
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
        act(() => void putAtCursor([card("card 1"), card("card 2")]));
        expect(grid.hot.getDataAtCell(3, AC2)).toBe("x");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, "3", "4"]);
    });
    it("leaves the answers below their numbers after Meta+Enter and a block", async () => {
        const grid = await page(["a", null, "c", "d"]);
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        const block = "b1";
        act(
            () =>
                void putAtCursor([
                    { text: "Block", meta: { kind: "block", block } },
                    { text: "card", meta: { card: true, block } },
                ]),
        );
        expect(grid.hot.getDataAtCell(3, AC2)).toBe("x");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, "3", "4"]);
    });
});

describe("a card put between two lines of a header", () => {
    it("leaves the answers below their numbers", async () => {
        const grid = await headed(["l1", "l2"], ["d", "e"]);
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, "4", "5"]);
        grid.hot.selectCell(1, BLOCK);
        act(() => void putAtCursor([card("card")]));
        expect([4, 5].map((row) => grid.hot.getDataAtCell(row, AC2))).toEqual(["y", "z"]);
        expect(grid.labels(BLOCK, 6)).toEqual(["1", null, null, null, "4", "5"]);
    });
});

describe("a line under a header that is deleted and typed again", () => {
    it("leaves the answers below their numbers", async () => {
        const grid = await headed(["l1", "l2", "l3"], ["e"]);
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, null, "5"]);
        grid.hot.selectCell(2, BLOCK);
        act(() => grid.hot.emptySelectedCells());
        type(grid, "l2 again");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, null, "5"]);
    });
});

describe("Alt+/ on a line under a header with a line after it", () => {
    it("leaves the answers below their numbers", async () => {
        const grid = await headed(["l1", "l2"], ["d", "e"]);
        grid.hot.selectCell(1, BLOCK);
        grid.run("number.same");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", "2", null, "4", "5"]);
    });
});

describe("Alt+/ and Alt+1 on a line that took a blank cell", () => {
    const joined = async () => {
        const grid = await page(["a", null, "c", "d"]);
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        type(grid, "more of a");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
        return grid;
    };
    it("is undone by pressing Alt+/ again", async () => {
        const grid = await joined();
        grid.hot.selectCell(1, BLOCK);
        grid.run("number.same");
        grid.run("number.same");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
    });
    it("changes nothing below with Alt+1 on both cells of answer 1", async () => {
        const grid = await joined();
        grid.hot.selectCell(0, BLOCK, 1, BLOCK);
        grid.run("number.set1");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
    });
});

describe("Alt+/ on a line under a header with a blank cell after it", () => {
    it("takes the line out from under the header", async () => {
        const grid = await headed(["l1", "l2", "l3"], ["e"]);
        grid.hot.selectCell(2, BLOCK);
        act(() => grid.hot.emptySelectedCells());
        grid.hot.selectCell(1, BLOCK);
        grid.run("number.same");
        expect(grid.label(1, BLOCK)).toBe("2");
    });
});

describe("their arguments typed under a header with Enter", () => {
    it("are arguments and not subpoints of the first", async () => {
        const grid = await mountPage("offcase", { [AC2]: [null], [BLOCK]: [null, "a", "b", "c"] });
        grid.hot.selectCell(0, AC2);
        grid.run(HEADER);
        for (const text of ["States CP", "Perm do both", "Solvency deficit", "Theory"])
            type(grid, text);
        expect(grid.labels(AC2, 4)).toEqual([null, null, null, null]);
        expect(grid.labels(BLOCK, 4)).toEqual([null, "1", "2", "3"]);
    });
});

describe("the file panel beside arguments under a header", () => {
    const under = async () => {
        const block = "own-1";
        const grid = await page(
            [null],
            {
                [`0,${AC2}`]: { kind: "block", bold: true, num: "-", block },
                [`1,${AC2}`]: { block },
                [`2,${AC2}`]: { block },
            },
            ["States CP", "Perm do both", "Solvency deficit"],
        );
        grid.hot.selectCell(1, BLOCK);
        return grid;
    };
    it("knows the argument beside the cursor", async () => {
        await under();
        expect(argumentAtCursor()).toBe("Perm do both");
    });
    it("goes on to the next one that is not answered", async () => {
        const grid = await under();
        act(() => void putAtCursor([card("answer")]));
        expect(grid.hot.getSelectedLast()).toEqual([2, BLOCK, 2, BLOCK]);
    });
    it("makes room rather than run past the next one", async () => {
        const grid = await under();
        act(() => void putAtCursor([card("answer"), card("more")]));
        expect(grid.hot.getDataAtCell(3, AC2)).toBe("Solvency deficit");
    });
});

describe("Alt+B on a line of an answer", () => {
    it("does not take in the next answer", async () => {
        const grid = await page(["a", null, "b", "c"], {}, ["v", null, "w", "x"] as string[]);
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        type(grid, "Second reason");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "2", "3"]);
        grid.hot.selectCell(1, BLOCK);
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "2", "3"]);
    });
});

describe("Alt+B where a cell was once put in", () => {
    it("does not take in the next answer after that was undone", async () => {
        const grid = await page(["a", "b", "c", "d"]);
        grid.hot.selectCell(1, BLOCK);
        grid.run("cell.insert");
        grid.run("edit.undo");
        grid.hot.selectCell(1, BLOCK);
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "2", "3", "4"]);
    });
    it("does not take in the next answer on another page", async () => {
        const pages = await twoPages(["a", "b"], ["p", "q", "r"]);
        pages.hot.selectCell(1, BLOCK);
        act(() => executeCommand("cell.insert"));
        pages.type("put in");
        pages.go(1);
        pages.hot.selectCell(1, BLOCK);
        act(() => executeCommand(HEADER));
        expect(pages.marks(1).kind).toBe("block");
        expect(pages.marks(2)).toEqual({});
    });
});

describe("the cell gone down to, on another page", () => {
    it("is not joined to the answer above it", async () => {
        const pages = await twoPages(["a", null, "c"], ["p", null, "r"]);
        pages.go(1);
        pages.hot.selectCell(1, BLOCK);
        pages.go(0);
        pages.hot.selectCell(0, BLOCK);
        act(() => executeCommand("cell.numberArg"));
        pages.go(1);
        expect(pages.hot.getSelectedLast()).toEqual([1, BLOCK, 1, BLOCK]);
        pages.type("q");
        expect(pages.marks(1)).toEqual({});
    });
});

describe("an answer Enter came down onto", () => {
    it("keeps its number when it is deleted and typed again", async () => {
        const grid = await headed(["l1"], ["c", "d"]);
        expect(grid.hot.getSelectedLast()).toEqual([2, BLOCK, 2, BLOCK]);
        act(() => grid.hot.emptySelectedCells());
        type(grid, "c in other words");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
    });
});

describe("a copy of a header and its lines", () => {
    const copied = async () => {
        const grid = await headed(["l1", "l2"], [null, null, null, null, "far below"]);
        const event = clipboard();
        grid.hot.selectCell(0, BLOCK, 2, BLOCK);
        clip(grid, "onCopy", event);
        grid.hot.selectCell(3, BLOCK);
        clip(grid, "onPaste", event);
        expect(grid.labels(BLOCK, 6)).toEqual(["1", null, null, "4", null, null]);
        return grid;
    };
    it("takes in what is typed under it with Enter", async () => {
        const grid = await copied();
        grid.hot.selectCell(5, BLOCK);
        type(grid, "l2");
        type(grid, "l3");
        expect(grid.labels(BLOCK, 7)).toEqual(["1", null, null, "4", null, null, null]);
    });
    it("has a line taken out from under it with Alt+/", async () => {
        const grid = await copied();
        grid.hot.selectCell(5, BLOCK);
        grid.run("number.same");
        expect(grid.labels(BLOCK, 6)).toEqual(["1", null, null, "4", null, "6"]);
    });
});

describe("a line cut from under a header", () => {
    it("has the number of the argument it is pasted beside", async () => {
        const grid = await headed(["l1", "l2"], ["d"]);
        const event = clipboard();
        grid.hot.selectCell(2, BLOCK);
        clip(grid, "onCut", event);
        grid.hot.selectCell(4, BLOCK);
        clip(grid, "onPaste", event);
        expect(grid.hot.getDataAtCell(4, BLOCK)).toBe("l2");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, "4", "5"]);
    });
});

describe("the answer after a header with no lines", () => {
    it("is an answer of its own when the file panel goes on to their next argument", async () => {
        const grid = await page([null]);
        grid.hot.selectCell(0, BLOCK);
        const heading: CellMeta = { kind: "block", bold: true, block: "b1" };
        act(() => void putAtCursor([{ text: "AT: Condo", meta: heading }]));
        expect(grid.hot.getSelectedLast()).toEqual([1, BLOCK, 1, BLOCK]);
        act(() => void putAtCursor([card("Perm")]));
        expect(grid.labels(BLOCK, 2)).toEqual(["1", "2"]);
    });
    it("is an answer of its own when it is gone down to with the arrow", async () => {
        const grid = await page([null]);
        grid.hot.selectCell(0, BLOCK);
        grid.run(HEADER);
        type(grid, "AT: Condo");
        grid.hot.selectCell(0, BLOCK);
        grid.press({ key: "ArrowDown", code: "ArrowDown", keyCode: 40 });
        expect(grid.hot.getSelectedLast()).toEqual([1, BLOCK, 1, BLOCK]);
        type(grid, "Perm");
        expect(grid.labels(BLOCK, 2)).toEqual(["1", "2"]);
    });
});

describe("a paste after a key that stays on the answer", () => {
    it("has every line of it under the header", async () => {
        const grid = await headed([], [null, null, null, "e"]);
        clip(grid, "onPaste", clipboard("l1\nl2\nl3"));
        expect(grid.hot.getDataAtCell(3, BLOCK)).toBe("l3");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, null, "5"]);
    });
    it("leaves the answers it pushes down their numbers", async () => {
        useFlowStore.setState({ insertPaste: true });
        const grid = await page(["a", null, "c", "d"]);
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        clip(grid, "onPaste", clipboard("more of a"));
        expect(grid.hot.getDataAtCell(3, BLOCK)).toBe("c");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, null, "3", "4"]);
    });
});

describe("Alt+0 on one of their arguments", () => {
    it("is undone on a subpoint by pressing it again", async () => {
        const grid = await page(["a", "b", "c", "d"], { [`1,${AC2}`]: { num: "=" } });
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "1", "2", "3"]);
        grid.hot.selectCell(1, AC2);
        grid.run("number.none");
        grid.run("number.none");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", "1", "2", "3"]);
    });
    it("counts the rest from 1 where the answer beside it was set by hand", async () => {
        const grid = await page(["a", "b", "c", "d"], { [`0,${BLOCK}`]: { num: "1" } });
        grid.hot.selectCell(0, AC2);
        grid.run("number.none");
        expect(grid.labels(BLOCK, 4).slice(1)).toEqual(["1", "2", "3"]);
    });
});
