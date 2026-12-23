/**
 * Bold, italic and underline on a mounted grid: what the editor's selection
 * formats, what typing does to it, and what undo, a save, and a partner see.
 */

import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import HotGrid from "@/components/flow/HotGrid";
import { projectDoc } from "@/lib/collab/doc";
import { hashText } from "@/lib/collab/hash";
import { getReplica } from "@/lib/collab/replica";
import { executeCommand } from "@/lib/commands/commands";
import type { CommandId } from "@/lib/commands/registry";
import { readMarks } from "@/lib/grid/cellMarks";
import { resetClip } from "@/lib/grid/clipMeta";
import { gridCol } from "@/lib/grid/colSpace";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { resetMetaUndo } from "@/lib/grid/metaUndo";
import { makeFlowRound, makeFlowSheet, type CellMeta } from "@/lib/model/flow";
import { parseFlowFile, serializeFlow } from "@/lib/persistence/flowFile";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

const AC2 = 2;

const BOLD = "format.toggleBold";
const ITALIC = "format.toggleItalic";
const UNDERLINE = "format.toggleUnderline";

afterEach(() => {
    act(() => {
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            splitSheetId: null,
            appendEdit: true,
            insertPaste: false,
        });
        useCollabStore.getState().reset();
    });
    resetClip();
    resetMetaUndo();
});

/** The marks of a cell saying `text`, with these ranges formatted. */
const formatted = (text: string, at: NonNullable<CellMeta["runs"]>["at"]): CellMeta => ({
    runs: { of: hashText(text), at },
});

async function mount(data: (string | null)[][], meta: Record<string, CellMeta> = {}) {
    const round = makeFlowRound();
    const sheet = { ...makeFlowSheet({ title: "1.", group: "aff", order: 0 }), data, meta };
    round.sheets = [round.sheets[0], sheet];
    useFlowStore.getState().loadRound(round, { activeSheetId: sheet.id });
    useFlowStore.setState({ splitSheetId: null });
    render(<HotGrid sheetId={sheet.id} pane={1} />);
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    const hot = getActiveHot()!;
    const box = () =>
        hot.rootElement.querySelector<HTMLTextAreaElement>("textarea.handsontableInput")!;
    return {
        hot,
        box,
        run: (id: CommandId) => act(() => executeCommand(id)),
        marks: (row: number, col: number) => readMarks(hot, row, gridCol(col)),
        /** The cell as drawn: "No [u:link]" for a cell with its last word underlined. */
        drawn: (row: number, col: number) =>
            [...hot.getCell(row, col)!.childNodes]
                .map((node) => {
                    const marks = /flow-run-(\w)/g;
                    const on = [...((node as Element).className ?? "").matchAll(marks)];
                    return on.length > 0
                        ? `[${on.map((m) => m[1]).join("")}:${node.textContent}]`
                        : node.textContent;
                })
                .join(""),
        /** Opens the editor on a cell, the way F2 or a double click does. */
        open: (row: number, col: number) =>
            act(() => {
                hot.selectCell(row, col);
                const editor = hot.getActiveEditor()!;
                editor.enableFullEditMode();
                editor.beginEditing();
            }),
        /** Types at a place in the open editor, as the browser would. */
        type: (at: number, text: string) => {
            const { value } = box();
            fireEvent.input(box(), {
                target: { value: value.slice(0, at) + text + value.slice(at) },
            });
        },
        select: (word: string) => {
            const from = box().value.indexOf(word);
            box().setSelectionRange(from, from + word.length);
        },
        close: () => act(() => hot.getActiveEditor()!.finishEditing()),
        cancel: () => act(() => hot.getActiveEditor()!.finishEditing(true)),
        saved: () => useFlowStore.getState().round!.sheets.find((s) => s.id === sheet.id)!,
        /** What a partner holding this replica would see of the sheet. */
        partner: () =>
            projectDoc(getReplica()!, useFlowStore.getState().round!).sheets.find(
                (s) => s.id === sheet.id,
            )!,
    };
}

describe("formatting words in the open editor", () => {
    it.each<[CommandId, "b" | "i" | "u"]>([
        [BOLD, "b"],
        [ITALIC, "i"],
        [UNDERLINE, "u"],
    ])("%s formats just the selected words, once the cell is left", async (command, mark) => {
        const grid = await mount([["No link here"]]);
        grid.open(0, 0);
        grid.select("link");

        grid.run(command);
        // Still being typed in, so the text is plain and the editor is open.
        expect(grid.hot.getActiveEditor()!.isOpened()).toBe(true);
        expect(grid.box().value).toBe("No link here");
        grid.close();

        expect(grid.drawn(0, 0)).toBe(`No [${mark}:link] here`);
        expect(grid.hot.getDataAtCell(0, 0)).toBe("No link here");
        expect(grid.saved().meta["0,0"]).toEqual(formatted("No link here", [[3, 7, mark]]));
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        grid.open(0, 0);
        grid.select("link");
        grid.run(command);
        grid.close();

        expect(grid.drawn(0, 0)).toBe("No link here");
        expect(grid.saved().meta["0,0"]).toBeUndefined();
        expect(grid.partner().meta).toEqual({});
    });

    it("formats words typed in the same edit, and one undo takes back both", async () => {
        const grid = await mount([["first"], [null]]);
        grid.open(1, 0);
        grid.type(0, "No link");
        grid.select("link");
        grid.run(UNDERLINE);
        grid.type(7, " here");
        grid.close();
        expect(grid.drawn(1, 0)).toBe("No [u:link] here");

        grid.run("edit.undo");
        expect(grid.hot.getDataAtCell(1, 0)).toBeFalsy();
        expect(grid.marks(1, 0)).toEqual({});
        expect(grid.partner().meta).toEqual({});

        grid.run("edit.redo");
        expect(grid.drawn(1, 0)).toBe("No [u:link] here");
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("undoes the formatting alone when no text changed", async () => {
        const grid = await mount([["No link"]]);
        act(() => grid.hot.setDataAtCell(1, 0, "typed before"));
        grid.open(0, 0);
        grid.select("link");
        grid.run(ITALIC);
        grid.close();

        grid.run("edit.undo");

        expect(grid.drawn(0, 0)).toBe("No link");
        expect(grid.hot.getDataAtCell(1, 0)).toBe("typed before");
        expect(grid.partner().meta).toEqual({});
    });

    it("forgets formatting made in an edit that Esc abandoned", async () => {
        const grid = await mount([["No link"]]);
        grid.open(0, 0);
        grid.select("link");
        grid.run(UNDERLINE);
        grid.cancel();
        expect(grid.drawn(0, 0)).toBe("No link");

        // Nor does it wait for the next change to the cell.
        act(() => grid.hot.setDataAtCell(0, 0, "No link turn"));

        expect(grid.drawn(0, 0)).toBe("No link turn");
        expect(grid.marks(0, 0)).toEqual({});
    });

    it("formats the whole cell when the caret selects no words", async () => {
        const grid = await mount([["No link"]]);
        grid.open(0, 0);
        grid.run(UNDERLINE);
        grid.run(BOLD);
        grid.close();

        expect(grid.marks(0, 0)).toEqual({
            bold: true,
            ...formatted("No link", [[0, 7, "u"]]),
        });
    });

    it("takes bold off some words of a bold cell", async () => {
        const grid = await mount([["No link"]], { "0,0": { bold: true } });
        grid.open(0, 0);
        grid.select("link");
        grid.run(BOLD);
        grid.close();

        expect(grid.drawn(0, 0)).toBe("[b:No ]link");
        expect(grid.hot.getCell(0, 0)).not.toHaveClass("flow-bold");
    });
});

describe("typing in a cell with a formatted word", () => {
    const LINK = { "0,0": formatted("No link here", [[3, 7, "u"]]) };

    it.each<[string, number, string, string]>([
        ["before it", 0, "Well, ", "Well, No [u:link] here"],
        ["inside it", 5, "XX", "No [u:liXXnk] here"],
        ["after it", 12, " too", "No [u:link] here too"],
        ["against its front", 3, "X", "No X[u:link] here"],
        ["against its back", 7, "X", "No [u:link]X here"],
    ])("leaves the right letters underlined, %s", async (_name, at, text, expected) => {
        const grid = await mount([["No link here"]], LINK);
        grid.open(0, 0);
        grid.type(at, text);
        grid.close();

        expect(grid.drawn(0, 0)).toBe(expected);
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        grid.run("edit.undo");
        expect(grid.drawn(0, 0)).toBe("No [u:link] here");
        expect(grid.partner().meta).toEqual(LINK);

        grid.run("edit.redo");
        expect(grid.drawn(0, 0)).toBe(expected);
    });

    it("leaves the right letters underlined on both sides of it in one edit", async () => {
        const grid = await mount([["No link here"]], LINK);
        grid.open(0, 0);
        grid.type(12, " too");
        grid.type(0, "Well, ");
        grid.close();

        expect(grid.drawn(0, 0)).toBe("Well, No [u:link] here too");
    });

    it("keeps whole-cell formatting on a cell typed over with append mode off", async () => {
        useFlowStore.setState({ appendEdit: false });
        const grid = await mount([["No link"]], {
            "0,0": { bold: true, ...formatted("No link", [[0, 7, "i"]]) },
        });
        act(() => {
            grid.hot.selectCell(0, 0);
            grid.hot.getActiveEditor()!.beginEditing();
        });
        expect(grid.box().value).toBe("");
        grid.type(0, "T");
        grid.type(1, "urn");
        grid.close();

        expect(grid.drawn(0, 0)).toBe("[i:Turn]");
        expect(grid.marks(0, 0).bold).toBe(true);
    });

    it("drops the formatting with the text, and undo brings back both", async () => {
        const grid = await mount([["No link here"]], LINK);
        grid.hot.selectCell(0, 0);

        act(() => grid.hot.emptySelectedCells());
        expect(grid.marks(0, 0)).toEqual({});
        expect(grid.partner().meta).toEqual({});

        grid.run("edit.undo");
        expect(grid.drawn(0, 0)).toBe("No [u:link] here");
    });

    it("leaves a link CardMirror made since the edit in place when it is undone", async () => {
        const source = { app: "cardmirror", token: "cmsrc1abc" };
        const grid = await mount([["No link here"], ["No impact"]], LINK);
        grid.open(0, 0);
        grid.type(12, " too");
        grid.close();
        // A send links the cells it sent, and makes no undo step of its own.
        act(() => {
            grid.hot.setCellMeta(0, 0, "source", source);
            grid.hot.setCellMeta(1, 0, "source", source);
        });

        grid.run("edit.undo");

        expect(grid.marks(0, 0)).toEqual({ ...LINK["0,0"], source });
        expect(grid.marks(1, 0)).toEqual({ source });
    });
});

describe("formatting whole cells", () => {
    it.each<[CommandId, "i" | "u"]>([
        [ITALIC, "i"],
        [UNDERLINE, "u"],
    ])("%s formats all of every selected cell, and takes it off again", async (command, mark) => {
        const grid = await mount([["No link"], [null], ["Turn"]]);
        grid.hot.selectCell(0, 0, 2, 0);

        grid.run(command);
        expect([0, 1, 2].map((row) => grid.drawn(row, 0))).toEqual([
            `[${mark}:No link]`,
            "",
            `[${mark}:Turn]`,
        ]);
        // A blank cell has no text to format, so it is left with no mark.
        expect(Object.keys(grid.saved().meta)).toEqual(["0,0", "2,0"]);
        expect(grid.partner().meta).toEqual(grid.saved().meta);

        grid.run(command);
        expect(grid.saved().meta).toEqual({});

        grid.run("edit.undo");
        expect(grid.drawn(2, 0)).toBe(`[${mark}:Turn]`);
        grid.run("edit.undo");
        expect(grid.saved().meta).toEqual({});
        expect(grid.partner().meta).toEqual({});
    });

    it("sets a mixed range to what its first cell was not", async () => {
        const grid = await mount([["No link"], ["Turn"]], {
            "0,0": formatted("No link", [[0, 7, "u"]]),
            "1,0": formatted("Turn", [[0, 2, "u"]]),
        });
        grid.hot.selectCell(0, 0, 1, 0);

        grid.run(UNDERLINE);

        expect(grid.saved().meta).toEqual({});
    });

    it("answers from the first cell with text when the range starts on a blank", async () => {
        const grid = await mount([[null], ["Turn"]], {
            "1,0": formatted("Turn", [[0, 4, "u"]]),
        });
        grid.hot.selectCell(0, 0, 1, 0);

        grid.run(UNDERLINE);

        expect(grid.saved().meta).toEqual({});
    });

    it("bolds a whole cell with the mark an older ebb reads, over any bold words", async () => {
        const grid = await mount([["No link"]], { "0,0": formatted("No link", [[3, 7, "b"]]) });
        grid.hot.selectCell(0, 0);

        grid.run(BOLD);
        expect(grid.marks(0, 0)).toEqual({ bold: true });

        grid.run(BOLD);
        expect(grid.marks(0, 0)).toEqual({});
    });

    it("is refused for a partner who is only viewing", async () => {
        const grid = await mount([["No link"]]);
        grid.hot.selectCell(0, 0);
        act(() => useCollabStore.setState({ selfRole: "viewer" }));

        grid.run(ITALIC);
        grid.run(UNDERLINE);

        expect(grid.saved().meta).toEqual({});
    });
});

describe("drawing formatted text", () => {
    it("shows markup typed into a cell as the characters it is", async () => {
        const text = "<b>No</b> <img src=x>";
        const grid = await mount([[text], [text]], { "0,0": formatted(text, [[3, 5, "u"]]) });

        for (const row of [0, 1]) {
            expect(grid.hot.getCell(row, 0)!.textContent).toBe(text);
            expect(grid.hot.getCell(row, 0)!.querySelector("b, img")).toBeNull();
        }
        expect(grid.drawn(0, 0)).toBe("<b>[u:No]</b> <img src=x>");
    });

    it("draws plain text when a partner on an older ebb changed it", async () => {
        const grid = await mount([["No impact"]], {
            "0,0": formatted("No link", [[3, 7, "u"]]),
        });

        expect(grid.drawn(0, 0)).toBe("No impact");
    });

    it("draws the labels in front and the tag in the corner, as on plain text", async () => {
        const grid = await mount([["No link"]], {
            "0,0": { starred: true, card: true, ...formatted("No link", [[3, 7, "u"]]) },
        });

        expect(grid.hot.getCell(0, 0)!.textContent).toBe("CARD* No link");
    });

    it("skips the spaces the grid trims, so the right letters are drawn", async () => {
        const grid = await mount([["  No link"]], {
            "0,0": formatted("  No link", [[5, 9, "u"]]),
        });

        expect(grid.drawn(0, 0)).toBe("No [u:link]");
    });
});

describe("carrying formatting with the cell", () => {
    const TEXT = "No link\nSmith 24";
    const WORD: CellMeta = formatted(TEXT, [
        [3, 7, "u"],
        [8, 13, "b"],
    ]);

    it("survives a save and reopen", async () => {
        const grid = await mount([[null]]);
        grid.open(0, 0);
        grid.type(0, TEXT);
        grid.select("link");
        grid.run(UNDERLINE);
        grid.select("Smith");
        grid.run(BOLD);
        grid.close();

        const reopened = parseFlowFile(serializeFlow(useFlowStore.getState().round!));

        expect(reopened.sheets[1].data[0][0]).toBe(TEXT);
        expect(reopened.sheets[1].meta).toEqual({ "0,0": WORD });
    });

    it("goes along with an extension", async () => {
        const grid = await mount([[TEXT]], { "0,0": WORD });
        grid.hot.selectCell(0, 0);

        grid.run("cell.extend");

        const { id } = grid.marks(0, 0);
        expect(id).toBeTruthy();
        expect(grid.marks(0, AC2)).toEqual({ ...WORD, extended: true, extendOf: id });
        expect(grid.partner().meta[`0,${AC2}`]).toEqual(grid.marks(0, AC2));
    });

    it.each([false, true])("goes along with a cut and paste (insert: %s)", async (insertPaste) => {
        const grid = await mount([[TEXT], ["plain"]], { "0,0": WORD });
        act(() => useFlowStore.setState({ insertPaste }));
        grid.hot.listen();
        const clip = new Map<string, string>();
        const event = {
            target: document.body,
            composedPath: () => [document.body],
            preventDefault: () => {},
            clipboardData: {
                setData: (type: string, value: string) => clip.set(type, value),
                getData: (type: string) => clip.get(type) ?? "",
            },
        };
        const plugin = grid.hot.getPlugin("copyPaste") as unknown as {
            onCut(e: unknown): void;
            onPaste(e: unknown): void;
        };

        grid.hot.selectCell(0, 0);
        act(() => plugin.onCut(event));
        grid.hot.selectCell(3, 0);
        act(() => plugin.onPaste(event));

        expect(grid.drawn(3, 0)).toBe("No [u:link]\n[b:Smith] 24");
        expect(grid.saved().meta).toEqual({ "3,0": WORD });
        expect(grid.partner().meta).toEqual(grid.saved().meta);
    });

    it("keeps its place when an argument number is written in front", async () => {
        const grid = await mount([["No link"]], { "0,0": formatted("No link", [[3, 7, "u"]]) });
        grid.hot.selectCell(0, 0);

        grid.run("cell.numberArg");
        grid.type(grid.box().value.length, " turn");
        grid.close();

        expect(grid.drawn(0, 0)).toMatch(/^1AC #1.*No \[u:link\] turn$/);
    });
});
