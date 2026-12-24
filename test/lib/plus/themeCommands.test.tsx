import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import SearchPalette from "@/components/palette/SearchPalette";
import { makeFlowRound } from "@/lib/model/flow";
import { themeCommands } from "@/lib/plus/themeCommands";
import { PRESET_THEMES } from "@/lib/plus/themes";
import { searchPaletteCommands } from "@/lib/search/commandSearch";
import { useFlowStore } from "@/lib/store/useFlowStore";

const own = { "night-owl": { ...PRESET_THEMES.midnight, name: "Night Owl" } };
const labels = (query: string) => searchPaletteCommands(query, [], own).map((hit) => hit.label);

describe("themes in the command palette", () => {
    beforeEach(() => {
        useFlowStore.getState().setTheme("light");
        useFlowStore.getState().setPlus({ theme: null, themes: own });
    });

    it("lists every preset and the debater's own by name", () => {
        expect(themeCommands(own).map((t) => t.label)).toEqual([
            "Theme: Snow",
            "Theme: Paper",
            "Theme: Cream",
            "Theme: Sky",
            "Theme: Mist",
            "Theme: Slate",
            "Theme: Dark",
            "Theme: Night Owl",
        ]);
    });

    it("finds a theme beside ebb's own three, with no two called the same", () => {
        expect(labels("theme: cream")[0]).toBe("Theme: Cream");
        expect(labels("owl")[0]).toBe("Theme: Night Owl");
        expect(labels("theme: dark")).toEqual(["Theme: Dark", "Theme: Dark/White"]);
        const all = labels("theme:");
        expect(all).toEqual(expect.arrayContaining(["Theme: Light", "Theme: System"]));
        expect(new Set(all).size).toBe(all.length);
    });

    it("puts the theme on when it is run", async () => {
        useFlowStore.getState().loadRound(makeFlowRound({}));
        useFlowStore.setState({ paletteSeed: ">", quickSwitcherOpen: true });
        render(<SearchPalette />);
        await userEvent.type(screen.getByTestId("search-palette-input"), "night owl{Enter}");
        expect(useFlowStore.getState().plus.theme).toBe("night-owl");
        expect(useFlowStore.getState().quickSwitcherOpen).toBe(false);
    });
});
