import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askAi, savedKeys, saveKey } from "@/lib/plus/ai/client";
import { aiMessage } from "@/lib/plus/ai/messages";
import { type AiCode, isAiCode, setAiPort } from "@/lib/plus/ai/port";
import { createAiMemory } from "@/lib/plus/ai/portMemory";
import { resolvePlus } from "@/lib/plus/settings";
import { useFlowStore } from "@/lib/store/useFlowStore";

const invoke = vi.fn();
const desktop = window as unknown as { __TAURI_INTERNALS__?: { invoke: typeof invoke } };
const question = { system: "s", text: "t", schema: {} };

function stoppable() {
    const controller = new AbortController();
    return { signal: controller.signal, abort: () => controller.abort() };
}

beforeEach(() => {
    invoke.mockReset().mockResolvedValue({});
    desktop.__TAURI_INTERNALS__ = { invoke };
    setAiPort(null);
    useFlowStore.setState({ plus: resolvePlus({ aiEnabled: true }) });
});

afterEach(() => {
    delete desktop.__TAURI_INTERNALS__;
    setAiPort(null);
    useFlowStore.setState({ plus: resolvePlus(null) });
});

describe("asking", () => {
    it("uses the provider and the model from Settings", async () => {
        const port = createAiMemory({ yes: true });
        port.saved.set("openrouter", "sk-or");
        setAiPort(port);
        useFlowStore.getState().setPlus({
            aiProvider: "openrouter",
            aiModels: { anthropic: "claude-opus-5-6", openrouter: "a/b" },
        });
        expect(await askAi(question)).toEqual({ ok: true, value: { yes: true } });
        expect(port.calls).toEqual([{ op: "ask", provider: "openrouter", model: "a/b", question }]);
    });

    it("asks for a model before it asks a provider with none picked", async () => {
        useFlowStore.getState().setPlus({ aiProvider: "openrouter" });
        expect(await askAi(question)).toEqual({ ok: false, code: "no-model" });
        expect(invoke).not.toHaveBeenCalled();
    });

    it("passes the shell's word for a failure through", async () => {
        for (const code of ["no-key", "bad-key", "refused", "cut-off", "offline"]) {
            invoke.mockRejectedValueOnce(code);
            expect(await askAi(question)).toEqual({ ok: false, code });
        }
    });

    it("has a word for a failure the shell did not name", async () => {
        invoke.mockRejectedValue("command ai_ask not found");
        expect(await askAi(question)).toEqual({ ok: false, code: "bad-answer" });
        expect(await saveKey("anthropic", "sk")).toEqual({ ok: false, code: "not-saved" });
        expect(await savedKeys()).toEqual({ ok: false, code: "not-saved" });
    });
});

describe("stopping a question", () => {
    const asked = () => invoke.mock.calls.map(([command]) => command);

    it("tells the shell which one, once", async () => {
        const { signal, abort } = stoppable();
        let answer = (_code: string) => {};
        invoke.mockImplementation((command) =>
            command === "ai_ask" ? new Promise((_, reject) => (answer = reject)) : null,
        );
        const asking = askAi(question, signal);
        await vi.waitFor(() => expect(asked()).toEqual(["ai_ask"]));
        abort();
        await vi.waitFor(() => expect(asked()).toEqual(["ai_ask", "ai_cancel"]));
        const [[, sent], [, stopped]] = invoke.mock.calls;
        expect(stopped).toEqual({ id: sent.id });
        expect(sent.id).toMatch(/^[0-9a-f-]{36}$/);
        answer("cancelled");
        expect(await asking).toEqual({ ok: false, code: "cancelled" });
        expect(asked()).toEqual(["ai_ask", "ai_cancel"]);
    });

    it("says nothing about one that was answered, and never asks one stopped first", async () => {
        const answered = stoppable();
        expect(await askAi(question, answered.signal)).toMatchObject({ ok: true });
        answered.abort();
        expect(asked()).toEqual(["ai_ask"]);

        invoke.mockClear();
        const early = stoppable();
        early.abort();
        expect(await askAi(question, early.signal)).toEqual({ ok: false, code: "cancelled" });
        expect(asked()).toEqual([]);
    });

    it("does not ask again about a switch the shell had not heard of", async () => {
        const { signal, abort } = stoppable();
        invoke.mockImplementation(async (command) => {
            if (command === "write_config") abort();
            if (command === "ai_ask") throw "off";
        });
        expect(await askAi(question, signal)).toEqual({ ok: false, code: "cancelled" });
        expect(asked().filter((command) => command === "ai_ask")).toHaveLength(1);
    });
});

describe("what a failure tells the debater", () => {
    const CODES: AiCode[] = [
        "off",
        "cancelled",
        "no-key",
        "bad-key",
        "no-credit",
        "rate-limited",
        "overloaded",
        "unknown-model",
        "refused",
        "cut-off",
        "bad-answer",
        "offline",
        "timeout",
        "too-large",
        "not-saved",
        "no-model",
    ];

    it("is a sentence with its fix, for every code", () => {
        for (const code of CODES) {
            expect(isAiCode(code)).toBe(true);
            const said = aiMessage(code, "openrouter");
            expect(said, code).toMatch(/^[\x20-\x7e]+\.$/);
            expect(said, code).toMatch(/Settings|try again|settings folder|Fix that/i);
        }
        expect(isAiCode("Network error: sk-123")).toBe(false);
    });

    it("names the provider, and where its credit is added", () => {
        expect(aiMessage("bad-key", "anthropic")).toContain("Anthropic");
        expect(aiMessage("no-credit", "openrouter")).toContain("openrouter.ai/settings/credits");
    });
});
