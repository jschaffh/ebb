/**
 * Shorthand in a mounted grid: which key writes it out, and what that does to
 * the text, the formatting, and undo. jsdom runs no default action for a key
 * and has no execCommand, so the typing here is done by hand and the command is
 * stood in for where a test is about it.
 */

import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type Handsontable from "handsontable";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HotGrid from "@/components/flow/HotGrid";
import { executeCommand } from "@/lib/commands/commands";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { makeFlowRound } from "@/lib/model/flow";
import { DEFAULT_ABBREVIATIONS } from "@/lib/plus/abbreviations";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.setConfig({ testTimeout: 30_000 });

const plus = useFlowStore.getState().plus;

beforeEach(() => {
    const round = makeFlowRound();
    useFlowStore.setState({
        round,
        activeSheetId: round.sheets[0].id,
        splitSheetId: null,
        appendEdit: true,
        plus: { ...plus, abbreviationsEnabled: true, abbreviations: DEFAULT_ABBREVIATIONS },
    });
});

afterEach(() => {
    delete (document as { execCommand?: unknown }).execCommand;
    act(() => useCollabStore.getState().reset());
    useFlowStore.setState({ round: null, activeSheetId: null, appendEdit: true, plus });
});

async function mount() {
    const sheetId = useFlowStore.getState().activeSheetId!;
    render(<HotGrid sheetId={sheetId} pane={1} />);
    await waitFor(() => expect(getActiveHot()).not.toBeNull());
    const hot = getActiveHot()!;
    return { hot, ...typist(hot) };
}

function typist(hot: Handsontable) {
    const box = () =>
        hot.rootElement.querySelector<HTMLTextAreaElement>("textarea.handsontableInput")!;
    const down = (key: string, init: KeyboardEventInit = {}) => {
        const event = new KeyboardEvent("keydown", {
            key,
            keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
            bubbles: true,
            cancelable: true,
            ...init,
        });
        (document.activeElement ?? hot.rootElement).dispatchEvent(event);
        return event;
    };
    /** Presses keys one by one, putting in each what the browser would. */
    const type = (text: string, init?: KeyboardEventInit) => {
        for (const char of text) {
            if (down(char, init).defaultPrevented) continue;
            const { value, selectionStart: from, selectionEnd: to } = box();
            // `fireEvent` sets the value the way an edit does and says `input`.
            fireEvent.input(box(), {
                target: { value: value.slice(0, from) + char + value.slice(to) },
            });
            box().setSelectionRange(from + 1, from + 1);
        }
    };
    return { box, down, type };
}

describe("a space after shorthand", () => {
    it("writes it out, with the space after it", async () => {
        const { hot, box, type, down } = await mount();
        hot.selectCell(2, 0);
        type("dta ");
        expect(box().value).toBe("drop the argument ");
        expect(box().selectionStart).toBe(18);
        type("because");
        down("Enter");
        expect(hot.getDataAtCell(2, 0)).toBe("drop the argument because");
    });

    it("works on a second line, and with text after the caret", async () => {
        const { hot, box, type } = await mount();
        hot.setDataAtCell(2, 0, "first\n because");
        hot.selectCell(2, 0);
        act(() => {
            hot.getActiveEditor()!.enableFullEditMode();
            hot.getActiveEditor()!.beginEditing();
        });
        box().setSelectionRange(6, 6);
        type("t/ ");
        expect(box().value).toBe("first\nTurn:  because");
        expect(box().selectionStart).toBe(12);
    });

    it("adds to the cell with append mode on, and starts it over with it off", async () => {
        const { hot, type, down } = await mount();
        hot.setDataAtCell(2, 0, "uniqueness");
        hot.selectCell(2, 0);
        type(" nu/ x");
        down("Enter");
        expect(hot.getDataAtCell(2, 0)).toBe("uniqueness Non-unique: x");

        useFlowStore.setState({ appendEdit: false });
        hot.selectCell(2, 0);
        type("nu/ x");
        down("Enter");
        expect(hot.getDataAtCell(2, 0)).toBe("Non-unique: x");
    });

    it("keeps bold on the word after it", async () => {
        const { hot, box, type, down } = await mount();
        hot.setDataAtCell(2, 0, "alpha beta");
        hot.selectCell(2, 0);
        act(() => {
            hot.getActiveEditor()!.enableFullEditMode();
            hot.getActiveEditor()!.beginEditing();
        });
        box().setSelectionRange(6, 10);
        act(() => executeCommand("format.toggleBold"));
        box().setSelectionRange(6, 6);
        type("dta ");
        down("Enter");
        expect(hot.getDataAtCell(2, 0)).toBe("alpha drop the argument beta");
        const bold = [...hot.getCell(2, 0)!.querySelectorAll(".flow-run-b")];
        expect(bold.map((el) => el.textContent)).toEqual(["beta"]);
    });
});

describe("what leaves shorthand alone", () => {
    it("is every other key", async () => {
        const { hot, type, down } = await mount();
        hot.selectCell(2, 0);
        type("t/");
        down("Enter");
        expect(hot.getDataAtCell(2, 0)).toBe("t/");
        hot.selectCell(3, 0);
        type("t/");
        down("Tab");
        expect(hot.getDataAtCell(3, 0)).toBe("t/");
        hot.selectCell(4, 0);
        type("t/.");
        down("Enter");
        expect(hot.getDataAtCell(4, 0)).toBe("t/.");
    });

    it("is a space held with a modifier, or taken by an input method", async () => {
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        for (const init of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }]) {
            type("t/");
            type(" ", init);
            expect(box().value.endsWith("t/ ")).toBe(true);
        }
    });

    it("is a space typed over a selection", async () => {
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("t/x");
        box().setSelectionRange(2, 3);
        type(" ");
        expect(box().value).toBe("t/ ");
    });

    it("is the switch turned off", async () => {
        useFlowStore.getState().setPlus({ abbreviationsEnabled: false });
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("t/ ");
        expect(box().value).toBe("t/ ");
    });

    it("is a round open to read", async () => {
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("t/");
        act(() => useCollabStore.getState().setSelfRole("viewer"));
        box().setSelectionRange(2, 2);
        box().focus();
        type(" ");
        expect(box().value).not.toContain("Turn");
    });

    it("is a word with no entry", async () => {
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("data impact/t/ ok ");
        expect(box().value).toBe("data impact/t/ ok ");
    });
});

describe("the browser's own undo", () => {
    /** Stands in for the command: edits the box and says `input`, as a browser does. */
    function browserCommand(run: (box: HTMLTextAreaElement, words: string) => boolean) {
        const command = vi.fn((_name: string, _ui: boolean, words: string) =>
            run(document.activeElement as HTMLTextAreaElement, words),
        );
        (document as { execCommand: unknown }).execCommand = command;
        return command;
    }

    function said(box: HTMLTextAreaElement, inputType: string) {
        box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType }));
    }

    const insert = (box: HTMLTextAreaElement, words: string) => {
        box.setRangeText(words, box.selectionStart, box.selectionEnd, "end");
        said(box, "insertText");
        return true;
    };

    it("is given the change, over the shorthand and nothing else", async () => {
        const over: string[] = [];
        const command = browserCommand((box, words) => {
            over.push(box.value.slice(box.selectionStart, box.selectionEnd));
            return insert(box, words);
        });
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("they say dta ");
        expect(command.mock.calls).toEqual([["insertText", false, "drop the argument"]]);
        expect(over).toEqual(["dta"]);
        expect(box().value).toBe("they say drop the argument ");
    });

    it("is done without where the browser turns the change down", async () => {
        browserCommand(() => false);
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("they say dta ");
        expect(box().value).toBe("they say drop the argument ");
    });

    it("brings the shorthand back ready to type past, and it stays", async () => {
        browserCommand(insert);
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("they say dta ");

        box().value = "they say dta";
        box().setSelectionRange(9, 12);
        said(box(), "historyUndo");
        expect([box().selectionStart, box().selectionEnd]).toEqual([12, 12]);

        type(" twice, dta ");
        expect(box().value).toBe("they say dta twice, drop the argument ");
    });

    it.each([
        ["a letter", "x", "they say t/x"],
        ["a space", " foo ", "they say t/ foo "],
    ])("brings back every one it is taken past, ready for %s", async (_name, typed, left) => {
        browserCommand(insert);
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("they say t/ nl/ ");
        expect(box().value).toBe("they say Turn: No link: ");
        // What Chromium and WebKit leave in the box at each step back.
        const back: [text: string, from: number, to: number][] = [
            ["they say Turn: nl/", 15, 18],
            ["they say Turn: ", 15, 15],
            ["they say t/", 9, 11],
        ];
        for (const [text, from, to] of back) {
            box().value = text;
            box().setSelectionRange(from, to);
            said(box(), "historyUndo");
            expect([box().selectionStart, box().selectionEnd]).toEqual([to, to]);
        }
        type(typed);
        expect(box().value).toBe(left);
    });

    it("leaves a selection that is not shorthand as undo put it", async () => {
        browserCommand(insert);
        const { hot, box, type } = await mount();
        hot.selectCell(2, 0);
        type("t/ they say ");
        box().value = "Turn: they";
        box().setSelectionRange(6, 10);
        said(box(), "historyUndo");
        expect([box().selectionStart, box().selectionEnd]).toEqual([6, 10]);
    });

    it("does not reach the cell typed in before", async () => {
        const { hot, type, down } = await mount();
        const undo = () => !down("z", { ctrlKey: true }).defaultPrevented;
        hot.setDataAtCell(3, 0, "extinction");
        hot.selectCell(2, 0);
        type("dta ");
        expect(undo()).toBe(true);
        down("Enter");

        hot.selectCell(3, 0);
        type(" n");
        expect(undo()).toBe(true);
        down("Escape");

        // Opened with the text in it, and nothing typed there yet.
        hot.selectCell(3, 0);
        act(() => {
            hot.getActiveEditor()!.enableFullEditMode();
            hot.getActiveEditor()!.beginEditing();
        });
        expect(undo()).toBe(false);
    });

    it("is one refusal and not a rule", async () => {
        browserCommand(insert);
        const { hot, box, type, down } = await mount();
        hot.selectCell(2, 0);
        type("dta ");
        box().value = "dta";
        said(box(), "historyUndo");
        type(" ");
        down("Enter");

        hot.selectCell(3, 0);
        type("dta ");
        expect(box().value).toBe("drop the argument ");
    });
});
