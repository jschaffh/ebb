/** A provider for the suite: it answers what a test tells it to and records what it was sent. */

import type { AiAnswer, AiModel, AiObject, AiPort, AiQuestion } from "./port";
import type { AiProvider } from "./settings";

export interface AiCall {
    op: keyof AiPort;
    provider?: AiProvider;
    model?: string;
    question?: AiQuestion;
}

export interface AiMemory extends AiPort {
    calls: AiCall[];
    /** What the next questions are answered with. */
    answer:
        | AiAnswer<AiObject>
        | ((question: AiQuestion, signal?: AbortSignal) => Promise<AiAnswer<AiObject>>);
    list: AiAnswer<AiModel[]>;
    saved: Map<AiProvider, string>;
}

export function createAiMemory(answer: AiObject = {}): AiMemory {
    const saved = new Map<AiProvider, string>([["anthropic", "sk-test"]]);
    const done = { ok: true, value: null } as const;
    const port: AiMemory = {
        calls: [],
        answer: { ok: true, value: answer },
        list: { ok: true, value: [] },
        saved,
        async keys() {
            port.calls.push({ op: "keys" });
            return { ok: true, value: [...saved.keys()] };
        },
        async saveKey(provider, key) {
            port.calls.push({ op: "saveKey", provider });
            saved.set(provider, key);
            return done;
        },
        async removeKey(provider) {
            port.calls.push({ op: "removeKey", provider });
            saved.delete(provider);
            return done;
        },
        async models(provider) {
            port.calls.push({ op: "models", provider });
            return port.list;
        },
        async ask(provider, model, question, signal) {
            port.calls.push({ op: "ask", provider, model, question });
            if (!saved.has(provider)) return { ok: false, code: "no-key" };
            return typeof port.answer === "function" ? port.answer(question, signal) : port.answer;
        },
    };
    return port;
}
