/**
 * Keeps undo and redo in a cell to what was typed there since it was opened.
 *
 * Every cell is edited in the same text box, so the browser's history runs from
 * one cell into the next, and going past the first change puts back words from
 * another. A browser does not say how many changes a step takes back or whether
 * any are left, so the box is followed change by change to know when it has
 * none of its own.
 */

interface Edit {
    /** What the box said when it opened, and after each change since. */
    texts: string[];
    /** Which of them it says now. */
    at: number;
}

const edits = new WeakMap<HTMLElement, Edit>();

/** Starts over from what the box says, which is what the cell opened with. */
export function beginUndo(box: HTMLTextAreaElement): void {
    edits.set(box, { texts: [box.value], at: 0 });
    // Adding the same listeners again changes nothing.
    box.addEventListener("keydown", stopChord);
    box.addEventListener("beforeinput", stopStep);
    box.addEventListener("input", follow);
}

/**
 * The edit in a box. Text the app put there is not in the browser's history, and
 * what was typed before it can no longer be taken back, so it starts over then.
 */
function editIn(box: HTMLTextAreaElement): Edit | undefined {
    const edit = edits.get(box);
    if (edit && edit.texts[edit.at] !== box.value) beginUndo(box);
    return edits.get(box);
}

/**
 * Whether the next undo, or redo, would be of something from before this edit.
 * A change here does not rule out an old redo: WebKit on Linux holds on to it.
 */
export function undoIsSpent(field: HTMLElement, action: "undo" | "redo"): boolean {
    const edit = editIn(field as HTMLTextAreaElement);
    if (!edit) return false;
    return edit.at === (action === "undo" ? 0 : edit.texts.length - 1);
}

/**
 * WebKit takes a step it is told not to make off its history all the same, and
 * redo then puts it in. It has to be stopped at the key.
 */
function stopChord(e: KeyboardEvent): void {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "z") return;
    if (undoIsSpent(e.target as HTMLElement, e.shiftKey ? "redo" : "undo")) e.preventDefault();
}

/** Undo by any other way: a menu, or Ctrl+Y where that is redo. */
function stopStep(e: InputEvent): void {
    const box = e.target as HTMLTextAreaElement;
    if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
        if (undoIsSpent(box, e.inputType === "historyUndo" ? "undo" : "redo")) e.preventDefault();
    } else {
        // So that a change on top of the app's text is counted from there.
        editIn(box);
    }
}

function follow(e: Event): void {
    const box = e.target as HTMLTextAreaElement;
    const edit = edits.get(box)!;
    const { texts, at } = edit;
    const { inputType, isComposing } = e as InputEvent;
    const text = box.value;
    if (inputType === "historyUndo") {
        // One step can be a whole run of typing, or show nothing at all.
        const back = texts.slice(0, at).lastIndexOf(text);
        if (text === texts[0]) edit.at = Math.max(back, 0);
        else if (text !== texts[at]) land(edit, back, Math.max(at - 1, 1), text);
    } else if (text === texts[at]) {
        return;
    } else if (inputType === "historyRedo") {
        land(edit, texts.indexOf(text, at + 1), at + 1, text);
    } else {
        texts.length = at + 1;
        edit.at = texts.push(text) - 1;
        // Back to the text it opened with by typing, which a step must not run
        // across: it would look like the first change of all. Setting the
        // selection is what ends a run.
        if (text === texts[0] && !isComposing)
            box.setSelectionRange(box.selectionStart, box.selectionEnd, box.selectionDirection);
    }
}

/** Moves to where a step came out, or to `next` when that text is a new one. */
function land(edit: Edit, found: number, next: number, text: string): void {
    edit.at = found === -1 ? next : found;
    edit.texts[edit.at] = text;
}
