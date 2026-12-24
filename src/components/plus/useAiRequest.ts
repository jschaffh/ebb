import { useCallback, useEffect, useRef, useState } from "react";

import { askAi } from "@/lib/plus/ai/client";
import { aiMessage } from "@/lib/plus/ai/messages";
import type { AiObject, AiQuestion } from "@/lib/plus/ai/port";
import { useFlowStore } from "@/lib/store/useFlowStore";

/**
 * One request at a time. One nobody is waiting for any more is stopped, and an
 * answer it already had is dropped: the debater cancelled it, AI was switched
 * off, or what asked for it is gone.
 */
export function useAiRequest() {
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const running = useRef<AbortController | null>(null);

    const cancel = useCallback(() => {
        running.current?.abort();
        setBusy(false);
    }, []);

    useEffect(() => () => running.current?.abort(), []);

    /** `onAnswer` says what was wrong with an answer it could not use, or nothing. */
    async function ask(question: AiQuestion, onAnswer: (answer: AiObject) => string | void) {
        running.current?.abort();
        const mine = new AbortController();
        running.current = mine;
        const { aiProvider } = useFlowStore.getState().plus;
        setBusy(true);
        setProblem(null);
        const answer = await askAi(question, mine.signal);
        if (mine.signal.aborted) return;
        setBusy(false);
        const wrong = answer.ok ? onAnswer(answer.value) : aiMessage(answer.code, aiProvider);
        setProblem(wrong || null);
    }

    return { busy, problem, setProblem, ask, cancel };
}
