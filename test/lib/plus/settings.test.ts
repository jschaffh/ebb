import { describe, expect, it } from "vitest";

import { configFromState, toAppConfig } from "@/lib/config/configFile";
import { DEFAULT_ABBREVIATIONS } from "@/lib/plus/abbreviations";
import { changePlus, plusFromFile, plusToFile, resolvePlus } from "@/lib/plus/settings";
import { useFlowStore } from "@/lib/store/useFlowStore";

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
            unread: { abbreviations: [], themes: [] },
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

    it("uses nothing a hand-edited file got wrong, and says what to leave in it", () => {
        const plus = plusFromFile({
            abbreviations: { "two words": "x", "": "x", ok: "fine", blank: "  ", n: 3 },
            theme: 4,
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
        expect(plus.themes).toEqual({ good: { name: "Good", base: "dark", colors } });
        expect(plusToFile(plus).unread).toEqual({
            abbreviations: ["two words", "", "blank", "n"],
            themes: ["broken", "Bad Id"],
        });
        expect(plus.aiEnabled).toBe(false);
        expect(plus.aiProvider).toBe("anthropic");
        expect(plus.aiModels).toEqual({ anthropic: "claude-opus-5-6", openrouter: "" });
    });

    it("leaves what is past the limit in the file as well", () => {
        const many = (n: number, entry: unknown) =>
            Object.fromEntries(Array.from({ length: n }, (_, i) => [`e${i}`, entry]));
        const plus = plusFromFile({
            abbreviations: many(501, "x"),
            themes: many(51, { name: "One", colors }),
        });
        expect(plus.unread).toEqual({ abbreviations: ["e500"], themes: ["e50"] });
    });

    it("keeps pointing at a theme it could not read, for when the typo is put right", () => {
        const themes = { Ocean: { name: "Ocean", colors } };
        expect(plusToFile(plusFromFile({ theme: "Ocean", themes })).theme).toBe("Ocean");
    });

    it("takes over a broken entry the debater gives a value of their own", () => {
        const file = plusFromFile({ abbreviations: { "x/": "", "two words": "x" } });
        expect(file.unread.abbreviations).toEqual(["x/", "two words"]);
        const added = changePlus(file, { abbreviations: { "x/": "Extra" } });
        expect(added.unread.abbreviations).toEqual(["two words"]);
        // Deleting it again deletes it from the file.
        expect(changePlus(added, { abbreviations: {} }).unread.abbreviations).toEqual([
            "two words",
        ]);
    });

    it("never lets a trigger reach the prototype", () => {
        const abbreviations = JSON.parse('{"__proto__": "x", "constructor": "y"}');
        const kept = resolvePlus({ abbreviations }).abbreviations;
        expect(Object.getPrototypeOf(kept)).toBe(Object.prototype);
        expect(Object.keys(kept)).toEqual(["__proto__", "constructor"]);
    });

    it("names what it could not read in every write, whatever setting it is for", () => {
        const store = () => useFlowStore.getState();
        const written = () => configFromState(store()).plus;
        const ocean = { name: "Ocean", colors: { ...colors, sheet: "#fffff" } };
        const plus = { theme: "ocean", themes: { ocean }, abbreviations: { "x/": "", a: "b" } };
        store().applyExternalConfig(toAppConfig({ plus }));
        store().setSidebarCollapsed(true);
        expect(written()).toMatchObject({
            theme: "ocean",
            themes: {},
            unread: { abbreviations: ["x/"], themes: ["ocean"] },
        });
        store().setPlus({ abbreviations: { "x/": "Extra" } });
        expect(written().unread).toEqual({ abbreviations: [], themes: ["ocean"] });
    });
});
