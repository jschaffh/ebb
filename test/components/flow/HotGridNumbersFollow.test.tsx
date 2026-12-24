/** What the numbers of the answers around one do when it, or an argument, is changed. */
import { act, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), info: vi.fn() }),
}));

import { seedDoc } from "@/lib/collab/doc";
import { applyOp, type OpContext } from "@/lib/collab/ops";
import { applyRemoteDoc } from "@/lib/collab/runtime";
import { createClock } from "@/lib/collab/stamp";
import { argumentAtCursor } from "@/lib/files/atCursor";
import type { CellMeta } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { AUTOMATIC, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";

vi.setConfig({ testTimeout: 60_000 });

beforeEach(() =>
    useFlowStore.setState({ ...AUTOMATIC, argMarker: "%Number%", enterKeepsNumber: false }),
);
afterEach(() => {
    unmountNumbers();
    useFlowStore.setState({ enterKeepsNumber: false, collabEnabled: false });
});

const { AC2, BLOCK } = OFF;
const HEADER = "format.toggleHeader";
type Page = Awaited<ReturnType<typeof mountPage>>;
const type = (grid: Page, text: string) => {
    act(() => grid.hot.getActiveEditor()!.beginEditing());
    act(() => grid.hot.getActiveEditor()!.setValue(text));
    grid.press({ key: "Enter", code: "Enter" });
};
const paste = (grid: Page, text: string) => {
    const clip = new Map([["text/plain", text]]);
    const plugin = grid.hot.getPlugin("copyPaste") as unknown as { onPaste(e: unknown): void };
    act(() =>
        plugin.onPaste({
            target: document.body,
            composedPath: () => [document.body],
            preventDefault: () => {},
            clipboardData: { setData: () => {}, getData: (t: string) => clip.get(t) ?? "" },
        }),
    );
};
const dense = (meta: Record<string, CellMeta> = {}) =>
    mountPage("offcase", { [AC2]: ["w", "x", "y", "z"], [BLOCK]: ["a", "b", "c", "d"] }, { meta });
const gap = () =>
    mountPage("offcase", { [AC2]: ["w", "x", "y", "z"], [BLOCK]: ["a", null, "c", "d"] });
const from = (n: number) => ({ app: "cardmirror", token: `t${n}`, key: `k${n}` });

describe("a paste after Enter that stays on the number", () => {
    it("shares the number when Enter stays and it is pasted", async () => {
        useFlowStore.setState({ enterKeepsNumber: true });
        const grid = await gap();
        grid.hot.selectCell(0, BLOCK);
        grid.press({ key: "Enter", code: "Enter" });
        paste(grid, "pasted line");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
    });
});

describe("the answers under one that was added to", () => {
    /** Meta+Enter under the first answer, with the others still beside their arguments. */
    const held = async () => {
        const grid = await gap();
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        type(grid, "more of a");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
        return grid;
    };
    it("comes back when Alt+/ is pressed twice on their argument", async () => {
        const grid = await held();
        grid.hot.selectCell(2, AC2);
        grid.run("number.same");
        grid.run("number.same");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
    });
    it("comes back when Alt+0 is pressed twice on their argument", async () => {
        const grid = await held();
        grid.hot.selectCell(2, AC2);
        grid.run("number.none");
        grid.run("number.none");
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "3", "4"]);
    });
    it("follows when Alt+B makes an argument above a header, as it does for Alt+0", async () => {
        const grid = await held();
        grid.hot.selectCell(1, AC2);
        grid.run("number.none");
        const alt0 = grid.labels(BLOCK, 4);
        grid.run("edit.undo");
        grid.run(HEADER);
        expect(grid.labels(BLOCK, 4)).toEqual(alt0);
    });
    it("follows when an argument above it is deleted", async () => {
        const grid = await held();
        act(() => grid.hot.setDataAtCell(1, AC2, "", "edit"));
        expect(grid.labels(BLOCK, 4)).toEqual(["1", null, "2", "3"]);
    });
});

describe("adding to an answer over one that covers several", () => {
    it("leaves the one after it its number", async () => {
        const grid = await mountPage(
            "offcase",
            { [AC2]: ["w", "x", "y", "z", "q"], [BLOCK]: ["a", null, "c", "d", "e"] },
            { meta: { [`2,${BLOCK}`]: { num: "2-3" } } },
        );
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, "2-3", "4", "5"]);
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        type(grid, "more of a");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", null, "2-3", "4", "5"]);
    });
});

describe("Meta+Enter under a header among their arguments", () => {
    it("is what Enter is there, and not a subpoint of the argument above the header", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["w", "x", "States CP", null, "z"],
            [BLOCK]: ["a", "b", null, "d", "e"],
        });
        grid.hot.selectCell(2, AC2);
        grid.run(HEADER);
        grid.run("cell.numberArg");
        type(grid, "Perm do both");
        expect(grid.labels(BLOCK, 5)).toEqual(["1", "2", null, "3", "4"]);
    });
});

describe("the keys", () => {
    it("take one undo when Alt+/ is pressed on both columns", async () => {
        const grid = await dense();
        grid.hot.selectCell(1, AC2, 1, BLOCK);
        grid.run("number.same");
        grid.run("edit.undo");
        expect(grid.saved().meta).toEqual({});
    });
    it("leave the file panel the argument under a header", async () => {
        const grid = await mountPage("offcase", {
            [AC2]: ["States CP", "Perm do both", "Theory"],
            [BLOCK]: [null, null, null],
        });
        grid.hot.selectCell(0, AC2);
        grid.run(HEADER);
        grid.hot.selectCell(1, BLOCK);
        expect(argumentAtCursor()).toBe("Perm do both");
    });
    it("have nothing to join on the first argument under an overview", async () => {
        const grid = await dense({ [`0,${AC2}`]: { num: "-" } });
        grid.hot.selectCell(1, AC2);
        grid.run("number.same");
        grid.run("number.same");
        expect(grid.saved().meta).toEqual({ [`0,${AC2}`]: { num: "-" } });
    });
});

describe("a row a partner puts in over the cell that was gone down to", () => {
    it("moves that cell, which still joins the answer above it", async () => {
        useFlowStore.setState({ collabEnabled: true });
        const grid = await gap();
        const round = useFlowStore.getState().round!;
        grid.hot.selectCell(0, BLOCK);
        grid.run("cell.numberArg");
        let t = 5_000;
        const ctx: OpContext = { actor: "sam", clock: createClock("sam", () => t++) };
        let doc = seedDoc(round);
        doc = applyOp(doc, { kind: "insertCell", sheetId: grid.sheetId, col: BLOCK, row: 0 }, ctx);
        doc = applyOp(
            doc,
            { kind: "cellText", sheetId: grid.sheetId, col: BLOCK, row: 0, text: "ov" },
            ctx,
        );
        act(() => void applyRemoteDoc(round, doc));
        await waitFor(() => expect(grid.hot.getDataAtCell(0, BLOCK)).toBe("ov"));
        const [row] = grid.hot.getSelectedLast()!;
        type(grid, "more of a");
        expect([row, grid.hot.getDataAtCol(BLOCK).slice(0, 4), grid.marks(row, BLOCK).num]).toEqual(
            [2, ["ov", "a", "more of a", "c"], "~"],
        );
    });
});
