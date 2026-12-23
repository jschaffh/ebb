/**
 * useFilesPanel - the file panel beside the flow: the list of files, the outline
 * of the one that is open, and where in each the debater is.
 *
 * It outlives the panel's component, so closing the panel and opening it again
 * is where it was left, and what has to survive a restart goes to
 * `panelMemory`. Everything it asks CardMirror goes through `live.ts`, which
 * calls nothing while the integration is off.
 */

import { toast } from "sonner";
import { create } from "zustand";

import { cardmirrorLive } from "@/lib/bridge/enabled";
import type { PlannedCell } from "@/lib/bridge/flowPlan";
import {
    fileOutline,
    findFiles,
    PROBLEM_TEXT,
    sharesFiles,
    type FileAnswer,
    type FileEntry,
    type FileProblem,
    type OutlineLine,
} from "@/lib/bridge/live";
import { argumentAtCursor, pageTitle, putAtCursor } from "@/lib/files/atCursor";
import { fileCells, MOST_LINES } from "@/lib/files/fileCells";
import {
    changeMemory,
    findMark,
    PANEL_WIDTH,
    panelWidth,
    readMemory,
    rememberLine,
} from "@/lib/files/panelMemory";
import {
    closeLine,
    firstMatch,
    keepInView,
    openLine,
    panelRows,
    readOutline,
    revealLine,
    stepRow,
    type Depth,
    type Outline,
    type PanelAction,
    type PanelRow,
    type Shown,
} from "@/lib/files/panelRows";
import { listFiles, startLine, wordsOf } from "@/lib/files/startRow";
import { focusActiveHot } from "@/lib/grid/hotInstance";

/** How long the keys have to be still before the files are searched. */
const SEARCH_MS = 120;
/** How long an answer can take before the panel says it is waiting. */
const SLOW_MS = 250;
/** The most files listed. The rest are found by typing. */
const LISTED = 200;
/** Enough of a search for the page's title to have its file in it. */
const FOUND = 20;

type OpenFile = Pick<FileEntry, "file" | "name">;

interface FilesPanelState {
    open: boolean;
    /** Goes up each time the panel is to take the keyboard. */
    asked: number;
    width: number;
    view: "files" | "outline";
    /** What is typed in the box: a search in the list, a filter in a file. */
    text: string;
    /** Whether an answer is taking long enough to say so. */
    slow: boolean;
    /** Why there is nothing to show, if there is nothing. */
    problem: Exclude<FileProblem, "off"> | null;

    files: FileEntry[];
    /** Which of the files is selected. */
    at: number;

    file: OpenFile | null;
    outline: Outline | null;
    depth: Depth;
    rows: PanelRow[];
    /** Which line of the outline is selected. */
    line: number;
    /** Whether undo takes back a line put on the flow, rather than typing here. */
    undoable: boolean;

    show(): void;
    hide(): void;
    setText(text: string): void;
    act(action: PanelAction): void;
    openFile(file: OpenFile): void;
    selectLine(index: number): void;
    /** Opens or closes a line with the pointer, which selects it too. */
    toggleLine(index: number): void;
    /** The cells a line puts on the flow, or null when it is too much, having said so. */
    take(index: number): PlannedCell[] | null;
    setWidth(width: number): void;
    /** Asks again, after something the debater may have changed in CardMirror. */
    retry(): void;
    /** The debater turned to another page, whose file the list starts on. */
    pageChanged(): void;
}

const NO_LINES: Shown["opened"] = new Map();

const CLOSED = {
    open: false,
    asked: 0,
    width: PANEL_WIDTH,
    view: "files",
    text: "",
    slow: false,
    problem: null,
    files: [],
    at: 0,
    file: null,
    outline: null,
    depth: 4,
    rows: [],
    line: 0,
    undoable: false,
} as const satisfies Partial<FilesPanelState>;

/** The lines opened and closed by hand, in the file and in a filter of it. */
let opened: { file: Shown["opened"]; filter: Shown["opened"] } = {
    file: NO_LINES,
    filter: NO_LINES,
};
/** What was last searched for, which is what `files` is the answer to. */
let listedFor: string | null = null;
/** The search left behind on opening a file from it. */
let search = "";
/** The line that has just been put on the flow, until the next key. */
let landed: number | null = null;
/** Enter was pressed on a search that has not been answered yet. */
let openFirst = false;
/** Counts what is asked, so an answer to anything but the latest is dropped. */
let turn = 0;
let searching: ReturnType<typeof setTimeout> | undefined;
let waiting: ReturnType<typeof setTimeout> | undefined;

/** Stops anything on its way, and answers with the number of what comes next. */
function nextTurn(): number {
    clearTimeout(searching);
    clearTimeout(waiting);
    return ++turn;
}

export const useFilesPanel = create<FilesPanelState>((set, get) => {
    /** Runs a call, unless it has been overtaken by the time it answers. */
    async function ask<T>(call: () => Promise<FileAnswer<T>>, then: (value: T) => void) {
        const mine = nextTurn();
        waiting = setTimeout(() => set({ slow: true }), SLOW_MS);
        const shares = await sharesFiles();
        const answer = shares.ok && mine === turn ? await call() : shares;
        if (mine !== turn) return;
        clearTimeout(waiting);
        if (answer.ok) {
            set({ slow: false, problem: null });
            then(answer.value as T);
            return;
        }
        openFirst = false;
        // Switched off while it was asking. There is no panel to say it in.
        if (answer.problem === "off") set({ slow: false, open: false });
        else set({ slow: false, problem: answer.problem });
    }

    function list(): void {
        const query = get().text.trim();
        const page = pageTitle();
        void ask(
            async () => {
                const all = await findFiles(query, LISTED);
                if (!all.ok) return all;
                const titled = !query && wordsOf(page).size > 0;
                const found = titled ? await findFiles(page, FOUND) : null;
                return {
                    ok: true,
                    value: { all: all.value, found: found?.ok ? found.value : [] },
                };
            },
            ({ all, found }) => {
                const { files, start } = query
                    ? { files: all, start: indexOf(all, get().file) }
                    : listFiles(all, found, page, get().file?.file);
                listedFor = query;
                set({ files, at: start });
                if (openFirst && files.length > 0) get().openFile(files[start]);
                openFirst = false;
            },
        );
    }

    const indexOf = (files: readonly FileEntry[], left: OpenFile | null) =>
        Math.max(
            files.findIndex(({ file }) => file === left?.file),
            0,
        );

    /** Works the rows out again after a change, and keeps the selection on one. */
    function draw(change: Partial<Pick<FilesPanelState, "text" | "depth" | "line" | "outline">>) {
        const state = { ...get(), ...change };
        const { outline } = state;
        if (!outline) return set(change);
        const rows = panelRows(outline, shownBy(state));
        const line = keepInView(outline, rows, state.line) ?? state.line;
        set({ ...change, rows, line });
        if (state.file && outline.lines[line]) {
            rememberLine(state.file.file, { ref: outline.lines[line].ref, at: line });
        }
    }

    const shownBy = ({ depth, text }: Pick<FilesPanelState, "depth" | "text">): Shown => ({
        depth,
        filter: text,
        opened: text.trim() ? opened.filter : opened.file,
    });

    function setOpened(next: Shown["opened"]): void {
        if (get().text.trim()) opened = { ...opened, filter: next };
        else opened = { ...opened, file: next };
        draw({});
    }

    /** Opens the way down to a line, with no filter on. */
    function reveal(outline: Outline, line: number): void {
        const shown = { depth: get().depth, filter: "", opened: opened.file };
        opened = { file: revealLine(outline, shown, line), filter: NO_LINES };
    }

    function read(file: OpenFile): void {
        void ask<OutlineLine[] | null>(
            async () => {
                const answer = await fileOutline(file.file);
                // Said in passing, since the list is where to go on from.
                return !answer.ok && answer.problem === "no-file"
                    ? { ok: true, value: null }
                    : answer;
            },
            (lines) => {
                if (!lines) {
                    toast(PROBLEM_TEXT["no-file"]);
                    changeMemory((memory) => {
                        memory.file = null;
                        delete memory.lines[file.file];
                    });
                    set({ view: "files", file: null, outline: null, rows: [], text: "" });
                    list();
                    return;
                }
                const had = get().outline;
                const same =
                    had?.lines.length === lines.length &&
                    had.lines.every(
                        ({ ref, text }, i) => ref === lines[i].ref && text === lines[i].text,
                    );
                if (same) return;
                const outline = readOutline(lines);
                const mark = readMemory().lines[file.file];
                const line = mark ? findMark(lines, mark) : startLine(lines, argumentAtCursor());
                changeMemory((memory) => (memory.file = { file: file.file, name: file.name }));
                opened = { file: NO_LINES, filter: NO_LINES };
                reveal(outline, line);
                draw({ outline, line });
            },
        );
    }

    /** Puts the selected line on the flow, if it is one that shows. */
    function put(): void {
        const { rows, line, take } = get();
        const lines = rows.some(({ index }) => index === line) ? take(line) : null;
        if (!lines || !putAtCursor(lines)) return;
        landed = line;
        set({ undoable: true });
    }

    function actOnList(action: PanelAction): void {
        const { at, files, problem, text } = get();
        if (action.do === "step") {
            set({ at: Math.max(Math.min(at + action.by, files.length - 1), 0) });
        } else if (action.do === "enter") {
            if (problem) get().retry();
            else if (text.trim() !== listedFor) {
                // Pressed ahead of the answer, so it is for what was typed.
                openFirst = true;
                list();
            } else if (files[at]) get().openFile(files[at]);
        } else if (action.do === "back") get().hide();
    }

    function actInFile(action: PanelAction): void {
        const { outline, rows, line, problem } = get();
        const onFlow = landed === line;
        landed = null;
        if (action.do === "back") {
            set({ view: "files", text: search, undoable: false, asked: get().asked + 1 });
            list();
        } else if (action.do === "enter" && problem) get().retry();
        else if (!outline) return;
        else if (action.do === "step") {
            // Its cards went on the flow with it, so the way on is past them.
            const past = onFlow && action.by === 1 && !action.blocks;
            const next = past ? rows.find(({ index }) => index >= outline.ends[line]) : undefined;
            draw({
                line: past ? (next?.index ?? line) : stepRow(outline, rows, line, action),
            });
        } else if (action.do === "depth") {
            opened = { file: NO_LINES, filter: NO_LINES };
            draw({ depth: action.to, text: "" });
        } else if (action.do === "enter") put();
        else {
            const row = rows.find(({ index }) => index === line);
            if (!row) return;
            const shown = shownBy(get());
            const next = action.do === "open" ? openLine(row, shown) : closeLine(row, shown);
            const parent = outline.parents[line];
            if (next !== shown.opened) setOpened(next);
            else if (action.do === "close" && parent >= 0) draw({ line: parent });
        }
    }

    return {
        ...CLOSED,

        show() {
            if (!cardmirrorLive()) return;
            const { open, asked, file } = get();
            set({ open: true, asked: asked + 1 });
            if (open) return;
            const memory = readMemory();
            set({ width: memory.width, undoable: false });
            const last = file ?? memory.file;
            if (last) get().openFile(last);
            else list();
        },

        hide() {
            nextTurn();
            openFirst = false;
            set({ open: false, slow: false, problem: null, undoable: false });
            focusActiveHot();
        },

        setText(text) {
            const { view, outline } = get();
            landed = null;
            set({ undoable: false });
            if (view === "files") {
                nextTurn();
                openFirst = false;
                set({ text });
                searching = setTimeout(list, SEARCH_MS);
                return;
            }
            opened = { ...opened, filter: NO_LINES };
            if (outline && !text.trim()) reveal(outline, get().line);
            draw({ text });
            const match = outline && text.trim() ? firstMatch(outline, get().rows, text) : null;
            if (match !== null) draw({ line: match });
        },

        act(action) {
            if (action.do === "flow") focusActiveHot();
            else if (get().view === "files") actOnList(action);
            else actInFile(action);
        },

        openFile(file) {
            const { file: had, outline, view, text } = get();
            if (view === "files") search = text;
            const again = had?.file === file.file && outline !== null;
            if (!again) {
                opened = { file: NO_LINES, filter: NO_LINES };
                set({ file, outline: null, rows: [], line: 0 });
            }
            set({ view: "outline", problem: null, undoable: false });
            if (view === "files") draw({ text: "" });
            // Read even when it is still here, since the file may have changed.
            read(file);
        },

        selectLine(index) {
            landed = null;
            draw({ line: index });
        },

        toggleLine(index) {
            draw({ line: index });
            const row = get().rows.find((at) => at.index === index);
            if (!row) return;
            const shown = shownBy(get());
            setOpened(row.open ? closeLine(row, shown) : openLine(row, shown));
        },

        take(index) {
            const { outline, file } = get();
            if (!outline || !file) return null;
            const count = outline.ends[index] - index;
            if (count > MOST_LINES) {
                toast(`That is ${count} lines. Pick a hat or a block in it instead.`);
                return null;
            }
            return fileCells(outline.lines, index, file.name);
        },

        setWidth(width) {
            const next = panelWidth(width);
            changeMemory((memory) => (memory.width = next));
            set({ width: next });
        },

        retry() {
            const { view, file } = get();
            if (view === "outline" && file) read(file);
            else list();
        },

        pageChanged() {
            const { open, view, text } = get();
            if (open && view === "files" && !text.trim()) list();
        },
    };
});

/** Forgets everything but what is stored, as a restart does. */
export function resetFilesPanel(): void {
    nextTurn();
    opened = { file: NO_LINES, filter: NO_LINES };
    listedFor = null;
    search = "";
    openFirst = false;
    landed = null;
    useFilesPanel.setState(CLOSED);
}
