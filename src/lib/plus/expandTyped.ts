/**
 * Writes shorthand out in the cell being typed in.
 *
 * It runs on the keydown of the space that ends the shorthand, before the space
 * is in the box, and leaves the space to the browser. Nothing else a debater
 * presses gets here, so typing costs what it did without a list.
 */

import { isGridEditorFocus } from "@/lib/keymap/intercept";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { expansionAt, type Expansion } from "./abbreviations";

/** The box's text and caret just before its last expansion. */
interface Made {
    text: string;
    caret: number;
    /** The box is back to that text, so the debater wants it as typed. */
    undone: boolean;
}

// Keyed by box, since each pane of a split view has one of its own.
const lastMade = new WeakMap<EventTarget, Made>();

/** Expands the shorthand a space is about to follow, if the caret is after any. */
export function expandTyped(e: KeyboardEvent): void {
    if (e.key !== " " || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    // 229 is how WebKit marks a key an input method took, whose keydown can
    // arrive with the composition already over.
    if (e.isComposing || e.keyCode === 229) return;
    if (!isGridEditorFocus(e.target)) return;
    const { abbreviationsEnabled, abbreviations } = useFlowStore.getState().plus;
    if (!abbreviationsEnabled || useCollabStore.getState().selfRole === "viewer") return;
    const box = e.target as HTMLTextAreaElement;
    const caret = box.selectionStart;
    if (caret !== box.selectionEnd) return;
    const found = expansionAt(box.value, caret, abbreviations);
    if (!found) return;
    const last = lastMade.get(box);
    if (last?.undone && last.caret === caret) return;
    lastMade.set(box, { text: box.value, caret, undone: false });
    // Adding the same listener again changes nothing.
    box.addEventListener("input", hearUndo);
    replace(box, found);
}

/**
 * Leaves an undone expansion ready to type past. Undo gives the shorthand back
 * selected, where the next key would write over it, and the space a debater
 * then types would expand it again.
 */
function hearUndo(e: Event): void {
    const box = e.target as HTMLTextAreaElement;
    const last = lastMade.get(box);
    if (!last) return;
    last.undone = false;
    if ((e as InputEvent).inputType !== "historyUndo") return;
    const caret = box.value === last.text ? last.caret : endOfSelected(box);
    if (caret === null) return;
    lastMade.set(box, { text: box.value, caret, undone: true });
    box.setSelectionRange(caret, caret);
}

/**
 * Where the shorthand that is selected ends, or null when something else is, or
 * nothing. This is how an expansion older than the last one is known to be back.
 */
function endOfSelected(box: HTMLTextAreaElement): number | null {
    const { value, selectionStart: from, selectionEnd: to } = box;
    if (from === to) return null;
    const { abbreviations } = useFlowStore.getState().plus;
    return expansionAt(value, to, abbreviations)?.from === from ? to : null;
}

/**
 * Goes through execCommand, which is what puts the change on the box's own undo
 * and has the browser say `input` for it, so the formatting of the letters
 * after it moves along. An engine without the command gets the words with no
 * undo rather than no words.
 */
function replace(box: HTMLTextAreaElement, { from, to, words }: Expansion): void {
    box.setSelectionRange(from, to);
    if (document.execCommand?.("insertText", false, words)) return;
    box.setRangeText(words, from, to, "end");
    box.dispatchEvent(
        new InputEvent("input", {
            bubbles: true,
            inputType: "insertReplacementText",
            data: words,
        }),
    );
}
