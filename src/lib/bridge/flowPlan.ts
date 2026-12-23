/**
 * Turns a CardMirror send into the cells it lands in.
 *
 * Column mode writes one row per extracted item, downward from the active
 * cell. A cite never takes a row of its own: it rides as a second line
 * inside the cell above it, which is how a debater flows a card ("Perm
 * solves" over "Smith 24"). Cell mode collapses the whole send into the
 * active cell, matching what a Verbatim Flow single-cell send produces.
 */

import type { CellMeta } from "@/lib/model/flow";

import type { FlowItem } from "./protocol";

/** The origin app id every cell this module plans is stamped with. */
export const CARDMIRROR_APP = "cardmirror";

/** One cell to write, with the decorations and provenance it carries. */
export interface PlannedCell {
    text: string;
    meta: CellMeta;
}

/** Document headings read as structure on a flow, so they land bold. */
const HEADING_KINDS: Record<string, true> = { pocket: true, hat: true, block: true };

/** The kinds a cell can say it is. A tag is a card, which has a mark of its own. */
const CELL_KINDS: Record<string, CellMeta["kind"]> = {
    pocket: "pocket",
    hat: "hat",
    block: "block",
    analytic: "analytic",
};

function sourceOf(item: FlowItem, docTitle: string): CellMeta["source"] {
    if (!item.token) return undefined;
    return {
        app: CARDMIRROR_APP,
        token: item.token,
        key: item.key,
        ...(docTitle ? { title: docTitle } : {}),
    };
}

/** The marks a line of this kind wears on a flow. */
export function marksForKind(kind: string): CellMeta {
    const meta: CellMeta = {};
    if (HEADING_KINDS[kind]) meta.bold = true;
    else if (kind === "tag") meta.card = true;
    // The kind came from another app, so only the table's own keys name one.
    if (Object.hasOwn(CELL_KINDS, kind)) meta.kind = CELL_KINDS[kind];
    return meta;
}

function metaFor(item: FlowItem, docTitle: string): CellMeta {
    const meta = marksForKind(item.kind);
    const source = sourceOf(item, docTitle);
    if (source) meta.source = source;
    return meta;
}

/**
 * Names each block that came with cards under it, so the flow can move it as
 * one and number it as one answer. A block runs to the next heading, whatever
 * that heads.
 */
export function nameBlocks(cells: readonly PlannedCell[]): void {
    let block: PlannedCell[] = [];
    const close = () => {
        if (block.length > 1) {
            const name = crypto.randomUUID();
            for (const cell of block) cell.meta.block = name;
        }
        block = [];
    };
    for (const cell of cells) {
        const { kind } = cell.meta;
        if (kind && HEADING_KINDS[kind]) {
            close();
            if (kind === "block") block = [cell];
        } else if (block.length > 0 && cell.text !== "") block.push(cell);
    }
    close();
}

/**
 * Puts the blank rows a send leaves between two cells of a block in the block
 * too, so what is typed on one is part of it. The ones after its last cell stay
 * out of it.
 */
export function withBlockIds(cells: readonly PlannedCell[]): PlannedCell[] {
    const ids = cells.map((cell) => cell.meta.block);
    let last = -1; // the last row that holds anything
    cells.forEach(({ text }, row) => {
        if (!text) return;
        if (ids[row] && ids[row] === ids[last]) ids.fill(ids[row], last, row);
        last = row;
    });
    return cells.map((cell, row) =>
        ids[row] === cell.meta.block ? cell : { ...cell, meta: { ...cell.meta, block: ids[row] } },
    );
}

/** The empty separator cells a send leaves below it, as the send asked. */
function spacerCells(space: number): PlannedCell[] {
    return Array.from({ length: space }, () => ({ text: "", meta: {} }));
}

/**
 * The cells a send produces, in write order. Empty only when `items` is,
 * which the protocol layer already rejects.
 *
 * `space` appends that many blank cells below the send, so consecutive sends
 * read as separate cards. They are real writes rather than a cursor jump: an
 * insert paste shifts the column's tail into those rows, and the shift leaves
 * the vacated cells holding their old text.
 */
export function planFlowWrite(
    items: readonly FlowItem[],
    mode: "column" | "cell",
    docTitle: string,
    space = 0,
    spaceArguments = false,
): PlannedCell[] {
    if (items.length === 0) return [];

    if (mode === "cell") {
        // The whole send is one cell, so it carries no decoration (the items
        // disagree) and the first item's provenance, which is the heading the
        // send started from.
        const first = items[0];
        const source = sourceOf(first, docTitle);
        return [
            {
                text: items.map((i) => i.text).join("\n"),
                meta: source ? { source } : {},
            },
            ...spacerCells(space),
        ];
    }

    const cells: PlannedCell[] = [];
    let hasArgument = false;
    let pendingHeadingStart: number | null = null;
    for (const item of items) {
        const previous = cells[cells.length - 1];
        // A leading cite has no tag to ride on, so it falls through and takes
        // its own plain row rather than being dropped.
        if (item.kind === "cite" && previous) {
            previous.text = `${previous.text}\n${item.text}`;
            continue;
        }
        if (HEADING_KINDS[item.kind] && hasArgument && pendingHeadingStart === null) {
            pendingHeadingStart = cells.length;
        }
        if (item.kind === "tag" || item.kind === "analytic") {
            if (spaceArguments && hasArgument) {
                cells.splice(pendingHeadingStart ?? cells.length, 0, { text: "", meta: {} });
            }
            hasArgument = true;
            pendingHeadingStart = null;
        }
        cells.push({ text: item.text, meta: metaFor(item, docTitle) });
    }
    nameBlocks(cells);
    return [...cells, ...spacerCells(space)];
}
