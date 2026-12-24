/**
 * Which undo and redo a cell's text box is let through. jsdom keeps no history,
 * so each change here is said the way a browser says it: `beforeinput`, the new
 * text, `input`. What the browsers themselves do is in the comments.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { beginUndo, undoIsSpent } from "@/lib/plus/cellUndo";

let box: HTMLTextAreaElement;

const says = (type: string, inputType: string) =>
    box.dispatchEvent(new InputEvent(type, { inputType, cancelable: type === "beforeinput" }));

/** Changes the box to `text`. False if the box would not have it. */
function change(inputType: string, text: string): boolean {
    if (!says("beforeinput", inputType)) return false;
    box.value = text;
    says("input", inputType);
    return true;
}

const type = (...texts: string[]) => texts.forEach((text) => change("insertText", text));
const undo = (text: string) => change("historyUndo", text);
const redo = (text: string) => change("historyRedo", text);

function press(init: KeyboardEventInit): boolean {
    return box.dispatchEvent(new KeyboardEvent("keydown", { cancelable: true, ...init }));
}

function open(text: string) {
    box.value = text;
    beginUndo(box);
}

beforeEach(() => {
    box = document.createElement("textarea");
    document.body.replaceChildren(box);
    // The cell before, whose changes are what is left in the browser's history.
    open("");
    type("d", "dt", "dta", "drop the argument ");
});

describe("undo in a cell", () => {
    it("stops at the text the cell opened with", () => {
        open("war");
        type("war n", "war no");
        expect(undo("war n")).toBe(true);
        expect(undo("war")).toBe(true);
        expect(undo("wardta")).toBe(false);
        expect(box.value).toBe("war");
    });

    it("stops there when one step was a whole run of typing", () => {
        open("");
        type("o", "on", "one");
        expect(undo("")).toBe(true);
        expect(undo("dta")).toBe(false);
    });

    it("brings back what was cleared to where the cell began", () => {
        open("");
        type("o", "on");
        change("deleteContentBackward", "");
        expect(undo("on")).toBe(true);
        expect(undo("o")).toBe(true);
        expect(undo("")).toBe(true);
        expect(undo("dta")).toBe(false);
    });

    it("has a step end where typing comes back to the text it opened with", () => {
        const ended = vi.spyOn(box, "setSelectionRange");
        open("ab");
        change("deleteContentBackward", "a");
        expect(ended).not.toHaveBeenCalled();
        type("ab");
        expect(ended).toHaveBeenCalledTimes(1);
        type("abc");
        // WebKit takes a letter out and typed back as one step, which shows nothing.
        expect(undo("ab")).toBe(true);
        expect(undo("ab")).toBe(true);
        expect(undo("abdta")).toBe(false);
    });

    it("does not lose its place at a step that shows nothing", () => {
        open("");
        type("one", "", "x", "xy", "x");
        // Chromium's first, where it lost hold of what it is to change.
        for (const text of ["x", "xy", "x", "", "one"]) expect(undo(text)).toBe(true);
        expect(undo("")).toBe(true);
        expect(undo("dta")).toBe(false);
    });

    it("starts over from text the app put in the box", () => {
        open("");
        type("no");
        box.value = "1. no";
        expect(undo("dta")).toBe(false);
        type("1. no link");
        expect(undo("1. no")).toBe(true);
        expect(undo("1. nodta")).toBe(false);
    });
});

describe("redo in a cell", () => {
    it("gives back only what was undone in it", () => {
        open("");
        type("o", "on");
        undo("o");
        undo("");
        expect(redo("o")).toBe(true);
        expect(redo("on")).toBe(true);
        expect(redo("ondta")).toBe(false);
    });

    it("has nothing to give in one just opened, or once something is typed", () => {
        open("");
        expect(redo("dta")).toBe(false);
        type("o", "on");
        undo("o");
        type("ok");
        expect(redo("okn")).toBe(false);
    });
});

describe("the key", () => {
    it.each([{ ctrlKey: true }, { metaKey: true }])("is stopped too, with %o", (mod) => {
        open("");
        expect(press({ key: "z", ...mod })).toBe(false);
        expect(press({ key: "Z", shiftKey: true, ...mod })).toBe(false);
        type("o");
        expect(press({ key: "z", ...mod })).toBe(true);
        expect(press({ key: "Z", shiftKey: true, ...mod })).toBe(false);
        undo("");
        expect(press({ key: "Z", shiftKey: true, ...mod })).toBe(true);
    });

    it("is left alone when it is not undo", () => {
        open("");
        expect(press({ key: "z" })).toBe(true);
        expect(press({ key: "z", ctrlKey: true, altKey: true })).toBe(true);
        expect(press({ key: "a", ctrlKey: true })).toBe(true);
    });
});

it("has no say over a box that is not a cell's", () => {
    const other = document.createElement("textarea");
    expect([undoIsSpent(other, "undo"), undoIsSpent(other, "redo")]).toEqual([false, false]);
});
