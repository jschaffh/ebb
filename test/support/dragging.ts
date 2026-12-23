/**
 * Dragging on a mounted grid, for the suites that pick a piece up by its tag
 * or its grip and put it down. jsdom has no layout and no drag of its own, so
 * this stands in for both.
 */

import { act, fireEvent } from "@testing-library/react";
import type Handsontable from "handsontable";
import { vi } from "vitest";

/** Where in a cell to point: the half above its middle, or the half below. */
export const UPPER = 4;
export const LOWER = 16;

/** The parts of a DataTransfer the drag uses. jsdom has none of its own. */
export function transfer(types: string[] = []) {
    const data = new Map(types.map((type) => [type, "x"]));
    return {
        effectAllowed: "none",
        dropEffect: "none",
        get types() {
            return [...data.keys()];
        },
        setData: (type: string, value: string) => void data.set(type, value),
        getData: (type: string) => data.get(type) ?? "",
        setDragImage: vi.fn(),
    };
}

export type Transfer = ReturnType<typeof transfer>;

/** jsdom lays nothing out, so each cell is given a box to be pointed at in. */
function boxes() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
        () => ({ top: 0, bottom: 20, height: 20, left: 0, right: 100, width: 100 }) as DOMRect,
    );
}

/** With no layout nothing is in view, so the cells near the top are asked for. */
export function drawAll(hot: Handsontable) {
    act(() =>
        hot.updateSettings({ viewportRowRenderingOffset: 12, viewportColumnRenderingOffset: 10 }),
    );
}

/** The hand on a grid. The suite restores its mocks, which takes the boxes away again. */
export function handOn(hot: Handsontable) {
    boxes();
    drawAll(hot);
    const td = (row: number, col: number) => hot.getCell(row, col)!;
    const handle = (row: number, col: number) =>
        td(row, col).querySelector<HTMLElement>(".flow-kind, .flow-grip")!;
    const send = (type: string, dt: Transfer, row: number, col: number, clientY: number) => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY });
        Object.defineProperty(event, "dataTransfer", { value: dt });
        td(row, col).dispatchEvent(event);
        return event.defaultPrevented;
    };
    return {
        td,
        handle,
        /** Presses the tag and starts dragging it. */
        grab(row: number, col: number, dt = transfer()) {
            act(() => {
                fireEvent.mouseDown(handle(row, col), { button: 0 });
                // The press closes an open editor, which draws the tag anew.
                fireEvent.dragStart(handle(row, col), { dataTransfer: dt });
            });
            return dt;
        },
        over(dt: Transfer, row: number, col: number, clientY = UPPER) {
            let allowed = false;
            act(() => void (allowed = send("dragover", dt, row, col, clientY)));
            return allowed;
        },
        drop(dt: Transfer, row: number, col: number, clientY = UPPER) {
            act(() => {
                for (const type of ["dragover", "drop", "dragend"]) {
                    send(type, dt, row, col, clientY);
                }
            });
        },
    };
}
