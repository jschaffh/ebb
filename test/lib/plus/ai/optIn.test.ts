import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeFlowRound } from "@/lib/model/flow";
import { askAi, listModels, removeKey, savedKeys, saveKey, testAi } from "@/lib/plus/ai/client";
import { aiLive } from "@/lib/plus/ai/live";
import { pairingQuestion } from "@/lib/plus/ai/pairing";
import { type AiAnswer, setAiPort } from "@/lib/plus/ai/port";
import { reportQuestion } from "@/lib/plus/ai/report";
import { resolvePlus } from "@/lib/plus/settings";
import { useFlowStore } from "@/lib/store/useFlowStore";

/**
 * A shell that records what it is asked. It stands where Tauri's does, under
 * the real adapter, so an empty record is about the app and not about a fake.
 */
const invoke = vi.fn();
const desktop = window as unknown as { __TAURI_INTERNALS__?: { invoke: typeof invoke } };
const asked = () => invoke.mock.calls.map(([command]) => command);

/** Every route out, with everything a real one carries. */
const ROUTES: Record<string, () => Promise<AiAnswer<unknown>>> = {
    ai_keys: () => savedKeys(),
    ai_save_key: () => saveKey("anthropic", "sk-test-key"),
    ai_remove_key: () => removeKey("anthropic"),
    ai_models: () => listModels("anthropic"),
    "ai_ask, for a test": () => testAi(),
    "ai_ask, for a pairing": () => askAi(pairingQuestion("Round 5, Emory RV", "policy")),
    "ai_ask, for a report": () => {
        const round = makeFlowRound();
        round.sheets[1].data = [["Taiwan"]];
        return askAi(reportQuestion(round)!);
    },
};

const setAi = (on: boolean) =>
    useFlowStore.setState({
        plus: resolvePlus({ ...useFlowStore.getState().plus, aiEnabled: on }),
    });

beforeEach(() => {
    invoke.mockReset().mockResolvedValue({});
    desktop.__TAURI_INTERNALS__ = { invoke };
    setAiPort(null);
});

afterEach(() => {
    delete desktop.__TAURI_INTERNALS__;
    setAiPort(null);
    setAi(false);
});

/**
 * The positive control for the suite below. An untouched shell only means the
 * gate held if the same route reaches it when the gate is open.
 */
describe("with AI switched on", () => {
    beforeEach(() => setAi(true));

    it.each(Object.entries(ROUTES))("%s reaches the shell", async (name, route) => {
        expect(await route()).toMatchObject({ ok: true });
        expect(asked()).toEqual([name.split(",")[0]]);
    });

    it("names a provider and a model, and never an address", async () => {
        await testAi();
        const [, args] = invoke.mock.calls[0];
        expect(args).toMatchObject({ provider: "anthropic", model: "claude-opus-5-6" });
        expect(JSON.stringify(args)).not.toMatch(/https?:|anthropic\.com|openrouter\.ai/);
    });
});

describe("with AI switched off", () => {
    beforeEach(() => setAi(false));

    it.each(Object.entries(ROUTES))("%s never reaches the shell", async (_name, route) => {
        expect(await route()).toEqual({ ok: false, code: "off" });
        expect(invoke).not.toHaveBeenCalled();
    });

    it("is how the app ships", () => {
        expect(resolvePlus(null).aiEnabled).toBe(false);
    });
});

describe("in a browser", () => {
    it.each(Object.entries(ROUTES))("%s goes nowhere, switch on included", async (_name, route) => {
        setAi(true);
        delete desktop.__TAURI_INTERNALS__;
        expect(aiLive()).toBe(false);
        expect(await route()).toEqual({ ok: false, code: "off" });
        expect(invoke).not.toHaveBeenCalled();
    });
});

/** The shell reads the switch off the disk, where a change lands a moment late. */
describe("a switch thrown a moment ago", () => {
    beforeEach(() => setAi(true));

    it("is written down and asked again when the shell has not heard it", async () => {
        invoke.mockRejectedValueOnce("off");
        expect(await testAi()).toMatchObject({ ok: true });
        expect(asked()).toEqual(["ai_ask", "write_config", "ai_ask"]);
        expect(invoke.mock.calls[1][1].config.plus.ai_enabled).toBe(true);
    });

    it("is not argued with when the shell still says off", async () => {
        invoke.mockImplementation(async (command) => {
            if (command === "ai_ask") throw "off";
        });
        expect(await testAi()).toEqual({ ok: false, code: "off" });
        expect(asked()).toEqual(["ai_ask", "write_config", "ai_ask"]);
    });

    it("is left alone when it was thrown back before the answer came", async () => {
        invoke.mockImplementation(async () => {
            setAi(false);
            throw "off";
        });
        expect(await testAi()).toEqual({ ok: false, code: "off" });
        expect(asked()).toEqual(["ai_ask"]);
    });
});
