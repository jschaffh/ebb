import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

import { carriedOffset } from "@/lib/plus/carriedOffset";
import { useFlowStore } from "@/lib/store/useFlowStore";

type State = ReturnType<typeof useFlowStore.getState>;

/**
 * Keeps the caret in place when a partner's edit lands in the box it is in.
 *
 * React puts the new text in the box whole, which sends the caret to the end and
 * the debater's next letters with it. By the time an effect runs that has
 * happened, so the caret is read as the store changes, which is before, and put
 * back once the text is in. `textIn` reads the box's text out of the store, and
 * has to be the same function from one render to the next.
 */
export function useHeldCaret(
    box: RefObject<HTMLTextAreaElement | null>,
    textIn: (state: State) => string,
): void {
    const text = useFlowStore(textIn);
    const held = useRef<{ text: string; at: [number, number, "forward" | "backward" | "none"] }>(
        null,
    );

    useEffect(
        () =>
            useFlowStore.subscribe((state) => {
                const el = box.current;
                // The debater's own typing is in the box before it is in the store.
                if (!el || el !== document.activeElement || el.value === textIn(state)) {
                    held.current = null;
                    return;
                }
                // The first of several is the one that saw the caret where it was put.
                held.current ??= {
                    text: el.value,
                    at: [el.selectionStart, el.selectionEnd, el.selectionDirection],
                };
            }),
        [box, textIn],
    );

    useLayoutEffect(() => {
        const was = held.current;
        held.current = null;
        if (!was) return;
        const [start, end, direction] = was.at;
        box.current?.setSelectionRange(
            carriedOffset(was.text, text, start),
            carriedOffset(was.text, text, end),
            direction,
        );
    }, [box, text]);
}
