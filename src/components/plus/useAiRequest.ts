import { useCallback, useEffect, useRef, useState } from "react";

import { askAi } from "@/lib/plus/ai/client";
import { aiMessage } from "@/lib/plus/ai/messages";
import type { AiObject, AiQuestion } from "@/lib/plus/ai/port";
import { useFlowStore } from "@/lib/store/useFlowStore";

/**
 * One request at a time. An answer nobody is waiting for any more is dropped:
 * the debater cancelled it, or what asked for it is gone.
 */
export function useAiRequest() {
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const latest = useRef(0);

    const cancel = useCallback(() => {
        latest.current += 1;
        setBusy(false);
    }, []);

    useEffect(
        () => () => {
            latest.current += 1;
        },
        [],
    );

    /** `onAnswer` says what was wrong with an answer it could not use, or nothing. */
    async function ask(question: AiQuestion, onAnswer: (answer: AiObject) => string | void) {
        const mine = ++latest.current;
        const { aiProvider } = useFlowStore.getState().plus;
        setBusy(true);
        setProblem(null);
        const answer = await askAi(question);
        if (mine !== latest.current) return;
        setBusy(false);
        const wrong = answer.ok ? onAnswer(answer.value) : aiMessage(answer.code, aiProvider);
        setProblem(wrong || null);
    }

    return { busy, problem, setProblem, ask, cancel };
}
