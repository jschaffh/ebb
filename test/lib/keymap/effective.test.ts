import { afterEach, describe, it, expect } from "vitest";

import { NUMBER_COMMANDS } from "@/lib/commands/registry";
import { effectiveKeymap, liveKeymap } from "@/lib/keymap/effective";
import { getPresetKeymap } from "@/lib/keymap/presets";
import { isMacPlatform } from "@/lib/platform";
import { useFlowStore } from "@/lib/store/useFlowStore";

const mod = isMacPlatform() ? "Meta" : "Ctrl";

describe("effectiveKeymap", () => {
    it("returns the preset bindings when there are no overrides", () => {
        const keymap = effectiveKeymap({});
        const preset = getPresetKeymap();
        expect(keymap.bindings).toEqual(preset.bindings);
    });

    it("applies an override and removes the old preset chord for that command", () => {
        const keymap = effectiveKeymap({ "sheet.next": "g" });
        expect(keymap.bindings["g"]).toBe("sheet.next");
        // The preset chord for sheet.next is gone.
        expect(keymap.bindings[`${mod}+]`]).toBeUndefined();
    });

    it("leaves other bindings untouched", () => {
        const keymap = effectiveKeymap({ "sheet.next": "g" });
        expect(keymap.bindings[`${mod}+[`]).toBe("sheet.prev");
        expect(keymap.bindings["?"]).toBe("help.open");
    });

    it("ignores empty override chords", () => {
        const keymap = effectiveKeymap({ "sheet.next": "" });
        expect(keymap.bindings[`${mod}+]`]).toBe("sheet.next");
    });

    it("names the keymap to indicate overrides are applied", () => {
        expect(effectiveKeymap({}).name).toBe("default+overrides");
    });
});

describe("liveKeymap", () => {
    it("has the number keys only while numbers are drawn", () => {
        const bound = (argNumbering: "typed" | "automatic") =>
            Object.values(liveKeymap({ keymapOverrides: {}, argNumbering }).bindings);

        expect(bound("automatic")).toEqual(expect.arrayContaining([...NUMBER_COMMANDS]));
        expect(bound("typed").filter((id) => NUMBER_COMMANDS.includes(id))).toEqual([]);
        expect(bound("typed")).toContain("cell.answer");
    });

    it("leaves another command alone on a chord the number keys gave up", () => {
        const { bindings } = liveKeymap({
            keymapOverrides: { "sheet.jump1": "Alt+1" },
            argNumbering: "typed",
        });
        expect(bindings["Alt+1"]).toBe("sheet.jump1");
    });
});

describe("the file panel's key", () => {
    const bound = () =>
        liveKeymap({ keymapOverrides: {}, argNumbering: "typed" }).bindings[`${mod}+f`];
    const desktop = window as unknown as Record<string, unknown>;
    afterEach(() => {
        delete desktop.__TAURI_INTERNALS__;
        useFlowStore.setState({ cardmirrorEnabled: true });
    });

    it("is bound only in the desktop app with the integration on", () => {
        expect(bound()).toBeUndefined();
        desktop.__TAURI_INTERNALS__ = {};
        expect(bound()).toBe("panel.files");
        useFlowStore.setState({ cardmirrorEnabled: false });
        expect(bound()).toBeUndefined();
    });
});

describe("platform modifier bindings", () => {
    it("mod+shift+a → sheet.newAff", () => {
        const km = effectiveKeymap({});
        expect(km.bindings[`${mod}+A`]).toBe("sheet.newAff");
    });

    it("mod+shift+n → sheet.newNeg", () => {
        const km = effectiveKeymap({});
        expect(km.bindings[`${mod}+N`]).toBe("sheet.newNeg");
    });

    it("mod+r → sheet.rename", () => {
        const km = effectiveKeymap({});
        expect(km.bindings[`${mod}+r`]).toBe("sheet.rename");
    });
});
