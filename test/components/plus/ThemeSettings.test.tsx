import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ThemeSettings from "@/components/plus/ThemeSettings";
import { PRESET_THEMES } from "@/lib/plus/themes";
import { useThemePreview } from "@/lib/plus/usePlusTheme";
import { useFlowStore } from "@/lib/store/useFlowStore";

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("sonner", async (importActual) => ({
    ...(await importActual<typeof import("sonner")>()),
    toast,
}));

const store = () => useFlowStore.getState();
const preview = () => useThemePreview.getState().preview;
const own = { name: "Night Owl", base: "dark" as const, colors: PRESET_THEMES.midnight.colors };
const field = (id: string) => screen.getByTestId(`theme-${id}`);

function open() {
    render(
        <div data-testid="around" onKeyDown={onAround}>
            <ThemeSettings />
        </div>,
    );
    return userEvent.setup();
}
const onAround = vi.fn();

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useThemePreview.setState({ preview: null });
    useFlowStore.setState({ affColor: null, negColor: null });
    store().setTheme("light");
    store().setPlus({ theme: null, themes: {} });
});

describe("theme picker", () => {
    it("offers every theme in order, the debater's own last", () => {
        store().setPlus({ themes: { "night-owl": own } });
        open();
        const group = screen.getByRole("radiogroup", { name: "Theme" });
        const names = within(group)
            .getAllByRole("radio")
            .map((radio) => radio.closest("label")?.lastElementChild?.textContent);
        expect(names).toEqual([
            "System",
            "Light",
            "Snow",
            "Paper",
            "Cream",
            "Sky",
            "Mist",
            "Slate",
            "Dark",
            "Dark/White",
            "Night Owl",
        ]);
        expect(within(group).getByText("New theme")).toBeInTheDocument();
    });

    it("names each radio by its theme alone, not by the picture of it", () => {
        open();
        expect(screen.getByRole("radio", { name: "Cream" })).toBe(field("cream"));
        expect(screen.getByRole("radio", { name: "Dark/White" })).toBe(field("dark"));
    });

    it("turns an ebb+ theme on, and off again through ebb's own looks", async () => {
        const user = open();
        expect(field("light")).toBeChecked();
        await user.click(field("midnight"));
        expect(store().plus.theme).toBe("midnight");
        expect(field("midnight")).toBeChecked();
        expect(field("light")).not.toBeChecked();
        await user.click(field("dark"));
        expect([store().theme, store().plus.theme]).toEqual(["dark", null]);
        expect(field("dark")).toBeChecked();
    });

    it("shows ebb's look as the one on when the chosen theme is gone", () => {
        store().setPlus({ theme: "deleted-elsewhere" });
        open();
        expect(field("light")).toBeChecked();
    });

    it("pictures ebb's looks with the debater's side color as ebb draws it", () => {
        useFlowStore.setState({ affColor: "#ffe08a" });
        open();
        const drawn = (id: string) =>
            within(field(id).closest("label")!).getAllByText("1AC")[0].style.color;
        expect(["light", "dark", "system"].map(drawn)).toEqual(Array(3).fill("rgb(255, 224, 138)"));
        expect(drawn("snow")).not.toBe("rgb(255, 224, 138)");
        expect(drawn("midnight")).toBe("rgb(255, 224, 138)");
    });

    it("offers Edit for a theme of the debater's and not for a preset", async () => {
        store().setPlus({ theme: "night-owl", themes: { "night-owl": own } });
        const user = open();
        expect(field("edit")).toHaveTextContent("Edit Night Owl");
        await user.click(field("cream"));
        expect(screen.queryByTestId("theme-edit")).toBeNull();
    });
});

describe("theme editor", () => {
    it("starts from the theme on screen, with a name ready to type over", async () => {
        store().setPlus({ theme: "slate" });
        const user = open();
        await user.click(field("new"));
        expect(field("name")).toHaveValue("My theme");
        expect(field("name")).toHaveFocus();
        expect(field("hex-background")).toHaveValue("#1f2733");
        await user.keyboard("Storm");
        expect(field("name")).toHaveValue("Storm");
    });

    it("draws the app in the draft while editing and nothing is stored", async () => {
        store().setPlus({ theme: "cream" });
        const user = open();
        await user.click(field("new"));
        await user.clear(field("hex-background"));
        await user.type(field("hex-background"), "101820");
        expect(preview()).toMatchObject({ base: "dark", colors: { background: "#101820" } });
        expect(store().plus).toMatchObject({ theme: "cream", themes: {} });
    });

    it("holds the last real color while a hex is half typed", async () => {
        const user = open();
        await user.click(field("new"));
        await user.clear(field("hex-aff"));
        await user.type(field("hex-aff"), "#12");
        expect(field("hex-aff")).toHaveAttribute("aria-invalid", "true");
        expect(preview()?.colors.aff).toBe("#1d4ed8");
        await user.tab();
        expect(field("hex-aff")).toHaveValue("#1d4ed8");
        expect(field("hex-aff")).toHaveAttribute("aria-invalid", "false");
    });

    it("never takes three digits on the way to six for a color", async () => {
        const user = open();
        await user.click(field("new"));
        await user.clear(field("hex-aff"));
        await user.type(field("hex-aff"), "1d4");
        expect(preview()?.colors.aff).toBe("#11dd44");
        await user.type(field("hex-aff"), "ed");
        expect(preview()?.colors.aff).toBe("#1d4ed8");

        await user.keyboard("{Enter}");
        expect(store().plus.themes).toEqual({});
        expect(screen.getByRole("alert")).toHaveTextContent("That is not a color yet.");
        await user.keyboard("f");
        expect(screen.queryByRole("alert")).toBeNull();
        await user.keyboard("{Enter}");
        expect(store().plus.themes["my-theme"].colors.aff).toBe("#1d4edf");
    });

    it("saves the last real color when Save is clicked on a half-typed one", async () => {
        const user = open();
        await user.click(field("new"));
        await user.clear(field("hex-aff"));
        await user.type(field("hex-aff"), "0fa1b");
        await user.click(field("save"));
        expect(store().plus.themes["my-theme"].colors.aff).toBe("#1d4ed8");
    });

    it("keeps a whole color when a stray key follows it", async () => {
        const user = open();
        await user.click(field("new"));
        await user.clear(field("hex-aff"));
        await user.type(field("hex-aff"), "#0a7d3c0");
        expect(field("hex-aff")).toHaveAttribute("aria-invalid", "true");
        expect(preview()?.colors.aff).toBe("#0a7d3c");
        await user.clear(field("hex-neg"));
        expect(field("hex-aff")).toHaveValue("#0a7d3c");
        await user.type(field("hex-neg"), "#b45309;");
        await user.click(field("save"));
        expect(store().plus.themes["my-theme"].colors).toMatchObject({
            aff: "#0a7d3c",
            neg: "#b45309",
        });
    });

    it.each(["save", "cancel", "duplicate", "delete"])(
        "keeps %s where it is while it is being pressed",
        async (button) => {
            store().setPlus({ theme: "night-owl", themes: { "night-owl": own } });
            const user = open();
            await user.click(field("edit"));
            await user.clear(field("hex-aff"));
            await user.type(field("hex-aff"), "#1d4e{Enter}");
            const said = screen.getByRole("alert");
            // Nothing here has a height, so what is counted is what takes up any.
            const drawn = () => field("editor").querySelectorAll("*").length;
            const before = drawn();

            await user.pointer({ target: field(button), keys: "[MouseLeft>]" });
            expect(field("hex-aff")).not.toHaveFocus();
            expect(drawn()).toBe(before);
            expect(said).toHaveClass("invisible");
            await user.pointer("[/MouseLeft]");
            expect(said).not.toBeInTheDocument();
        },
    );

    it("still takes the short form when that is all there is", async () => {
        const user = open();
        await user.click(field("new"));
        await user.clear(field("hex-aff"));
        await user.type(field("hex-aff"), "#0fa{Enter}");
        expect(store().plus.themes["my-theme"].colors.aff).toBe("#00ffaa");
    });

    it("saves on Enter, turns the theme on, and gives the keyboard back", async () => {
        const user = open();
        await user.click(field("new"));
        await user.keyboard("Night Owl");
        await user.clear(field("hex-background"));
        await user.type(field("hex-background"), "#101820{Enter}");
        expect(store().plus.theme).toBe("night-owl");
        expect(store().plus.themes["night-owl"]).toMatchObject({
            name: "Night Owl",
            base: "dark",
            colors: { background: "#101820" },
        });
        expect(preview()).toBeNull();
        expect(field("night-owl")).toHaveFocus();
    });

    it("cancels on Escape without closing what is around it", async () => {
        store().setPlus({ theme: "cream" });
        const user = open();
        await user.click(field("new"));
        await user.clear(field("hex-panel"));
        await user.type(field("hex-panel"), "#000000");
        onAround.mockClear();
        await user.keyboard("{Escape}");
        expect(onAround).not.toHaveBeenCalled();
        expect(preview()).toBeNull();
        expect(store().plus).toMatchObject({ theme: "cream", themes: {} });
        expect(field("cream")).toHaveFocus();
    });

    it("puts the app back when Settings closes with the editor open", async () => {
        const { unmount } = render(<ThemeSettings />);
        await userEvent.click(field("new"));
        expect(preview()).not.toBeNull();
        unmount();
        expect(preview()).toBeNull();
    });

    it("will not save a theme with no name or with one already used", async () => {
        const user = open();
        await user.click(field("new"));
        await user.clear(field("name"));
        expect(screen.getByRole("alert")).toHaveTextContent("Give the theme a name.");
        expect(field("save")).toBeDisabled();
        await user.type(field("name"), "cream{Enter}");
        expect(screen.getByRole("alert")).toHaveTextContent("already a theme with that name");
        expect(store().plus.themes).toEqual({});
    });

    it("says in words which colors are hard to read", async () => {
        const user = open();
        await user.click(field("new"));
        expect(field("warnings")).toBeEmptyDOMElement();
        await user.clear(field("hex-neg"));
        await user.type(field("hex-neg"), "#ffd0d0");
        expect(field("warnings")).toHaveTextContent(
            "Neg is hard to read on the background, the panels and the sheet.",
        );
    });

    it("says when a side color from Settings is on screen in place of the theme's", async () => {
        useFlowStore.setState({ affColor: "#1e3a5f", negColor: "#f0776b" });
        store().setPlus({ theme: "midnight" });
        const user = open();
        await user.click(field("new"));
        const said = () => [...field("warnings").children].map((li) => li.textContent);
        const shown = [
            "Your own Aff color, from Side colors, is used instead of this one. A lighter shade of it is used on the background, the panels and the sheet, so it can be read there.",
            "Your own Neg color, from Side colors, is used instead of this one.",
        ];
        expect(said()).toEqual(shown);
        // The theme's own would be lost there too, but is not what is drawn.
        await user.clear(field("hex-aff"));
        await user.type(field("hex-aff"), "#111133");
        expect(said()).toEqual(shown);
    });

    it("edits in place, under the same id", async () => {
        store().setPlus({ theme: "night-owl", themes: { "night-owl": own } });
        const user = open();
        await user.click(field("edit"));
        await user.clear(field("name"));
        await user.type(field("name"), "Barn Owl{Enter}");
        expect(Object.keys(store().plus.themes)).toEqual(["night-owl"]);
        expect(store().plus.themes["night-owl"].name).toBe("Barn Owl");
    });

    it("duplicates into a new theme and leaves the first alone", async () => {
        store().setPlus({ theme: "night-owl", themes: { "night-owl": own } });
        const user = open();
        await user.click(field("edit"));
        await user.click(field("duplicate"));
        expect(field("name")).toHaveValue("Night Owl copy");
        expect(screen.queryByTestId("theme-delete")).toBeNull();
        await user.click(field("save"));
        expect(Object.keys(store().plus.themes)).toEqual(["night-owl", "night-owl-copy"]);
        expect(store().plus.themes["night-owl"]).toEqual(own);
        expect(store().plus.theme).toBe("night-owl-copy");
    });
});

describe("deleting a theme", () => {
    async function remove() {
        store().setPlus({ theme: "night-owl", themes: { "night-owl": own } });
        const user = open();
        await user.click(field("edit"));
        await user.click(field("delete"));
        const [message, { action }] = toast.mock.calls[0];
        expect(message).toBe("Deleted Night Owl");
        return () => act(() => action.onClick());
    }

    it("goes back to ebb's look, and Undo brings the theme back on", async () => {
        const undo = await remove();
        expect(store().plus).toMatchObject({ theme: null, themes: {} });
        undo();
        expect(store().plus).toMatchObject({ theme: "night-owl", themes: { "night-owl": own } });
    });

    it("does not take the screen back from a theme chosen since", async () => {
        const undo = await remove();
        act(() => store().setPlus({ theme: "cream" }));
        undo();
        expect(store().plus.theme).toBe("cream");
        expect(store().plus.themes).toEqual({ "night-owl": own });
    });

    it("does not write over a theme made since under the same name", async () => {
        const undo = await remove();
        const later = { ...own, colors: PRESET_THEMES.sky.colors };
        act(() => store().setPlus({ theme: "night-owl", themes: { "night-owl": later } }));
        undo();
        expect(store().plus.themes["night-owl"]).toEqual(later);
        expect(store().plus.themes["night-owl-2"]).toEqual(own);
        expect(store().plus.theme).toBe("night-owl");
    });
});
