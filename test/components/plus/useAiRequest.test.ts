import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAiRequest } from "@/components/plus/useAiRequest";

import { offDesktop, onDesktop } from "./aiDesktop";

const question = { system: "s", text: "t", schema: {} };
const onAnswer = vi.fn();

/** A provider that never answers, and what each of its questions was handed to stop it. */
function waiting() {
    const signals: AbortSignal[] = [];
    onDesktop().answer = (_question, signal) => {
        signals.push(signal!);
        return new Promise(() => {});
    };
    return signals;
}

async function asking() {
    const hook = renderHook(() => useAiRequest());
    await act(async () => void hook.result.current.ask(question, onAnswer));
    expect(hook.result.current.busy).toBe(true);
    return hook;
}

afterEach(() => {
    onAnswer.mockReset();
    offDesktop();
});

describe("a request nobody is waiting for", () => {
    it("is stopped when it is cancelled", async () => {
        const signals = waiting();
        const { result } = await asking();
        expect(signals[0].aborted).toBe(false);
        act(() => result.current.cancel());
        expect(signals[0].aborted).toBe(true);
        expect(result.current).toMatchObject({ busy: false, problem: null });
    });

    it("is stopped when what asked for it is gone", async () => {
        const signals = waiting();
        const { unmount } = await asking();
        unmount();
        expect(signals[0].aborted).toBe(true);
    });

    it("is stopped by the next one, which is not", async () => {
        const signals = waiting();
        const { result } = await asking();
        await act(async () => void result.current.ask(question, onAnswer));
        expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
        expect(result.current.busy).toBe(true);
        expect(onAnswer).not.toHaveBeenCalled();
    });
});
