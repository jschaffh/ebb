import { describe, expect, it } from "vitest";

import { DEFAULT_ABBREVIATIONS } from "@/lib/plus/abbreviations";
import { plusFromFile, plusToFile, resolvePlus } from "@/lib/plus/settings";

const colors = {
    background: "#101010",
    panel: "#202020",
    text: "#fafafa",
    sheet: "#181818",
    sheetText: "#fafafa",
    aff: "#7da2ff",
    neg: "#f0776b",
    accent: "#a78bfa",
};

describe("ebb+ settings", () => {
    it("starts with the shorthand list on, ebb's own theme, and AI off", () => {
        expect(resolvePlus(undefined)).toEqual({
            abbreviationsEnabled: true,
            abbreviations: DEFAULT_ABBREVIATIONS,
            theme: null,
            themes: {},
            aiEnabled: false,
            aiProvider: "anthropic",
            aiModels: { anthropic: "claude-opus-5-6", openrouter: "" },
        });
    });

    it("comes back from the file as it went in", () => {
        const settings = resolvePlus({
            abbreviationsEnabled: false,
            abbreviations: { "nu/": "Non-unique:", dta: "drop the argument" },
            theme: "midnight",
            themes: { midnight: { name: "Midnight", base: "dark", colors } },
            aiEnabled: true,
            aiProvider: "openrouter",
            aiModels: { anthropic: "claude-haiku-5-5", openrouter: "a/b" },
        });
        expect(plusFromFile(JSON.parse(JSON.stringify(plusToFile(settings))))).toEqual(settings);
    });

    it("keeps an emptied shorthand list empty rather than refilling it", () => {
        expect(resolvePlus({ abbreviations: {} }).abbreviations).toEqual({});
    });

    it("keeps the order the debater put the list in", () => {
        const abbreviations = { "z/": "last", "a/": "first" };
        expect(Object.keys(resolvePlus({ abbreviations }).abbreviations)).toEqual(["z/", "a/"]);
    });

    it("drops what a hand-edited file got wrong", () => {
        const plus = plusFromFile({
            abbreviations: { "two words": "x", "": "x", ok: "fine", blank: "  ", n: 3 },
            theme: "not a slug!",
            themes: {
                broken: { name: "Broken", base: "dark", colors: { ...colors, aff: "blue" } },
                "Bad Id": { name: "Bad", base: "dark", colors },
                good: { name: " Good ", base: "nonsense", colors },
            },
            ai_enabled: "yes",
            ai_provider: "somewhere",
            ai_models: { anthropic: "has spaces", openrouter: 4 },
        });
        expect(plus.abbreviations).toEqual({ ok: "fine" });
        expect(plus.theme).toBeNull();
        expect(plus.themes).toEqual({ good: { name: "Good", base: "light", colors } });
        expect(plus.aiEnabled).toBe(false);
        expect(plus.aiProvider).toBe("anthropic");
        expect(plus.aiModels).toEqual({ anthropic: "claude-opus-5-6", openrouter: "" });
    });

    it("never lets a trigger reach the prototype", () => {
        const abbreviations = JSON.parse('{"__proto__": "x", "constructor": "y"}');
        const kept = resolvePlus({ abbreviations }).abbreviations;
        expect(Object.getPrototypeOf(kept)).toBe(Object.prototype);
        expect(Object.keys(kept)).toEqual(["__proto__", "constructor"]);
    });
});
