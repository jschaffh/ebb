import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import AbbreviationSettings from "@/components/plus/AbbreviationSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { type Abbreviations, DEFAULT_ABBREVIATIONS } from "@/lib/plus/abbreviations";
import { useFlowStore } from "@/lib/store/useFlowStore";

const plus = useFlowStore.getState().plus;
const saved = () => Object.entries(useFlowStore.getState().plus.abbreviations);
const setTable = (abbreviations: Abbreviations) =>
    useFlowStore.setState({
        plus: { ...plus, abbreviationsEnabled: true, abbreviations },
    });

beforeEach(() => {
    localStorage.clear();
    setTable({ "t/": "Turn:", dtd: "debater", dta: "argument" });
});

afterEach(() => useFlowStore.setState({ plus }));

function mount() {
    const user = userEvent.setup();
    const view = render(
        <TooltipProvider>
            <AbbreviationSettings />
        </TooltipProvider>,
    );
    const rows = () => screen.queryAllByTestId("abbreviation-row");
    const trigger = (at: number) => within(rows()[at]).getByTestId("abbreviation-trigger");
    const words = (at: number) => within(rows()[at]).getByTestId("abbreviation-words");
    const text = () =>
        rows().map((_, at) => [
            (trigger(at) as HTMLInputElement).value,
            (words(at) as HTMLInputElement).value,
        ]);
    const problems = () =>
        screen.queryAllByTestId("abbreviation-problem").map((el) => el.textContent);
    const add = () => user.click(screen.getByTestId("abbreviation-add"));
    return { user, view, rows, trigger, words, text, problems, add };
}

describe("the shorthand list", () => {
    it("shows each entry in order and saves a change as it is typed", async () => {
        const { user, text, words } = mount();
        expect(text()).toEqual([
            ["t/", "Turn:"],
            ["dtd", "debater"],
            ["dta", "argument"],
        ]);
        await user.type(words(1), "s");
        expect(saved()).toEqual([
            ["t/", "Turn:"],
            ["dtd", "debaters"],
            ["dta", "argument"],
        ]);
    });

    it("turns off without touching the list", async () => {
        const { user, text } = mount();
        await user.click(screen.getByRole("switch", { name: "Expand abbreviations" }));
        expect(useFlowStore.getState().plus.abbreviationsEnabled).toBe(false);
        expect(text()).toHaveLength(3);
    });

    it("adds a row from the keyboard alone, and another from its end", async () => {
        const { user, trigger, words, rows, add } = mount();
        await add();
        expect(trigger(3)).toHaveFocus();
        await user.keyboard("x/{Enter}");
        expect(words(3)).toHaveFocus();
        await user.keyboard("extinction{Enter}");
        expect(rows()).toHaveLength(5);
        expect(trigger(4)).toHaveFocus();
        expect(saved()[3]).toEqual(["x/", "extinction"]);
    });

    it("never piles up empty rows", async () => {
        const { user, rows, trigger, words, add } = mount();
        await add();
        await add();
        expect(rows()).toHaveLength(4);
        expect(trigger(3)).toHaveFocus();
        await user.click(words(3));
        await user.keyboard("{Enter}");
        expect(rows()).toHaveLength(4);
        expect(trigger(3)).toHaveFocus();
    });

    it("goes to the next row on Enter from one that is not the last", async () => {
        const { user, trigger, words, rows } = mount();
        await user.click(words(0));
        await user.keyboard("{Enter}");
        expect(trigger(1)).toHaveFocus();
        expect(rows()).toHaveLength(3);
    });

    it("removes a row and puts the cursor in the one that took its place", async () => {
        const { user, trigger } = mount();
        await user.click(screen.getByRole("button", { name: "Remove dtd" }));
        expect(saved().map(([t]) => t)).toEqual(["t/", "dta"]);
        expect(trigger(1)).toHaveFocus();
        await user.click(screen.getByRole("button", { name: "Remove dta" }));
        expect(trigger(0)).toHaveFocus();
        await user.click(screen.getByRole("button", { name: "Remove t/" }));
        expect(screen.getByTestId("abbreviation-add")).toHaveFocus();
        expect(screen.getByTestId("abbreviations-empty")).toBeInTheDocument();
        expect(saved()).toEqual([]);
    });

    it("names every field and button for a screen reader", () => {
        const { trigger, words } = mount();
        expect(trigger(1)).toHaveAccessibleName("Trigger 2");
        expect(words(1)).toHaveAccessibleName("What dtd turns into");
        expect(screen.getByRole("button", { name: "Remove dtd" })).toBeInTheDocument();
    });
});

describe("a row that cannot be saved", () => {
    it("says a trigger is taken, and leaves both entries as they were", async () => {
        const before = saved();
        const { user, trigger, problems } = mount();
        await user.clear(trigger(0));
        await user.type(trigger(0), "dta");
        expect(problems()).toEqual(["Not saved. dta is already in the list."]);
        expect(trigger(0)).toBeInvalid();
        expect(trigger(0)).toHaveAccessibleDescription("Not saved. dta is already in the list.");
        expect(screen.getByRole("status")).toHaveTextContent("dta is already in the list");
        expect(saved()).toEqual(before);
        await user.type(trigger(0), "2");
        expect(problems()).toEqual([]);
        expect(saved()[0]).toEqual(["dta2", "Turn:"]);
    });

    it("waits until the cursor has left to ask for what is missing", async () => {
        const before = saved();
        const { user, trigger, words, problems } = mount();
        await user.clear(trigger(0));
        expect(problems()).toEqual([]);
        await user.click(words(0));
        expect(problems()).toEqual([]);
        await user.click(words(1));
        expect(problems()).toEqual(["Not saved. It needs a trigger."]);
        expect(saved()).toEqual(before);
    });

    it("says nothing of a new row left empty", async () => {
        const { user, words, problems, add } = mount();
        await add();
        await user.click(words(0));
        expect(problems()).toEqual([]);
        expect(saved()).toHaveLength(3);
    });

    it("flags a space at once", async () => {
        const { user, trigger, problems } = mount();
        await user.type(trigger(0), " x");
        expect(problems()).toEqual(["Not saved. A trigger cannot have a space in it."]);
    });

    it("comes back as it was the next time the page is opened", async () => {
        const { user, trigger, view } = mount();
        await user.clear(trigger(0));
        view.unmount();
        expect(mount().text()[0]).toEqual(["t/", "Turn:"]);
    });
});

describe("a change from the config file or another window", () => {
    it("shows, without taking what is being typed", async () => {
        const { user, words, text, add } = mount();
        await add();
        await user.keyboard("x/{Enter}exti");
        act(() => setTable({ "t/": "Turning:", dta: "argument" }));
        expect(text()).toEqual([
            ["t/", "Turning:"],
            ["dta", "argument"],
            ["x/", "exti"],
        ]);
        expect(words(2)).toHaveFocus();
        await user.keyboard("nction");
        expect(saved()).toEqual([
            ["t/", "Turning:"],
            ["dta", "argument"],
            ["x/", "extinction"],
        ]);
    });

    it("keeps a flagged row on the page", async () => {
        const { user, trigger, text, problems, add } = mount();
        await add();
        await user.keyboard("dta");
        await user.click(trigger(0));
        act(() => setTable({ dta: "arg" }));
        expect(text()).toEqual([
            ["t/", "Turn:"],
            ["dta", "arg"],
            ["dta", ""],
        ]);
        expect(problems()).toEqual(["Not saved. dta is already in the list."]);
        expect(saved()).toEqual([["dta", "arg"]]);
        // The row the cursor was in had nothing typed in it, so it goes once left.
        await user.click(trigger(1));
        expect(text()).toEqual([
            ["dta", "arg"],
            ["dta", ""],
        ]);
    });
});

describe("restoring the defaults", () => {
    it("is not offered for a list that has them all", () => {
        setTable({ mine: "my own", ...DEFAULT_ABBREVIATIONS, "t/": "Turn -" });
        mount();
        expect(screen.queryByTestId("abbreviations-restore")).toBeNull();
    });

    it("adds what is missing after a debater's own entries", async () => {
        setTable({ mine: "my own", ...DEFAULT_ABBREVIATIONS, "t/": "Turn -" });
        const { user, trigger } = mount();
        await user.click(screen.getByRole("button", { name: "Remove nu/" }));
        const restore = screen.getByRole("button", { name: "Restore defaults" });
        expect(restore).toHaveAccessibleDescription("Adds back 1 and leaves yours alone.");
        await user.click(restore);
        const table = useFlowStore.getState().plus.abbreviations;
        expect(table).toMatchObject({ mine: "my own", "t/": "Turn -", "nu/": "Non-unique:" });
        expect(Object.keys(table).at(-1)).toBe("nu/");
        expect(trigger(10)).toHaveFocus();
        expect(screen.queryByTestId("abbreviations-restore")).toBeNull();
    });
});
