/**
 * useNumberMark - what goes after the number of one answer in the speech doc.
 *
 * The command layer must not reach for a component, and the dialog must not know
 * what an answer is, so the two meet here.
 */

import { create } from "zustand";

export interface NumberMarkRequest {
    /** The number as the doc says it, "2AC 1". */
    number: string;
    /** What goes after it now. */
    text: string;
}

interface NumberMarkState {
    request: NumberMarkRequest | null;
    /** Settles the question with the text, or with null for backing out. */
    submit(text: string | null): void;
}

let pending: ((text: string | null) => void) | null = null;

export const useNumberMark = create<NumberMarkState>((set) => ({
    request: null,
    submit: (text) => {
        const waiting = pending;
        pending = null;
        set({ request: null });
        waiting?.(text);
    },
}));

/** Asks for the text and waits for the answer. One still being asked for is called off. */
export function askForMark(request: NumberMarkRequest): Promise<string | null> {
    useNumberMark.getState().submit(null);
    return new Promise((resolve) => {
        pending = resolve;
        useNumberMark.setState({ request });
    });
}
