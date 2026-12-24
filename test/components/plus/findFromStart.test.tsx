import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeFlowRound } from "@/lib/model/flow";
import { serializeFlow } from "@/lib/persistence/flowFile";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { FLOWS_DIR, installFakeFlowFs, type FakeFlowFs } from "../../support/fakeFlowFs";

const replace = vi.fn();
const stableRouter = { replace };
vi.mock("next/navigation", () => ({ useRouter: () => stableRouter }));

import StartScreen from "@/components/start/StartScreen";

let fs: FakeFlowFs;

beforeEach(() => {
    fs = installFakeFlowFs();
    replace.mockReset();
    localStorage.setItem("ebb-idb-migrated", "1");
    useFlowStore.setState({ newFlowOpen: false, settingsOpen: false, flowsDir: null });
});

const finder = () => screen.queryByTestId("flow-finder");

/** Long enough for the finder to have loaded and read the folder, had it been asked to. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

describe("finding a flow from the start screen", () => {
    it("reads the folder when the finder opens, and at no point before", async () => {
        render(<StartScreen />);
        await settle();
        await userEvent.keyboard("{ArrowDown}{ArrowUp}");
        await settle();
        expect(fs.listed).toEqual([]);

        await userEvent.keyboard("/");
        await screen.findByTestId("flow-finder");
        await waitFor(() => expect(fs.listed).toEqual([FLOWS_DIR]));
        // The key that opens it is not the first letter of the query.
        expect(screen.getByTestId("flow-finder-input")).toHaveValue("");
        expect(screen.getByTestId("flow-finder-input")).toHaveFocus();
    });

    it("keeps every letter typed straight after the key", async () => {
        render(<StartScreen />);
        await userEvent.keyboard("/berkeley");
        await screen.findByTestId("flow-finder");
        expect(screen.getByTestId("flow-finder-input")).toHaveValue("berkeley");
    });

    describe("before the finder has loaded", () => {
        /** Pressed in one go, so nothing loads in between. */
        const press = (...keys: string[]) => {
            for (const key of keys) fireEvent.keyDown(document.body, { key });
            expect(finder()).toBeNull();
        };

        it("holds the query, and runs none of the start screen's keys", async () => {
            render(<StartScreen />);
            press("/", "n", "s", "x", "Backspace", " ", "3", "Enter", "ArrowDown");
            expect(screen.getByTestId("start-find")).toBeVisible();
            await screen.findByTestId("flow-finder");
            const input = screen.getByTestId<HTMLInputElement>("flow-finder-input");
            expect(input).toHaveValue("ns 3");
            expect([input.selectionStart, input.selectionEnd]).toEqual([4, 4]);
            expect(useFlowStore.getState().newFlowOpen).toBe(false);
            expect(useFlowStore.getState().settingsOpen).toBe(false);
            expect(replace).not.toHaveBeenCalled();
        });

        it("clears it on Escape, and leaves on a second", async () => {
            render(<StartScreen />);
            press("/", "x", "Escape", "y");
            await screen.findByTestId("flow-finder");
            expect(screen.getByTestId("flow-finder-input")).toHaveValue("y");
            await userEvent.keyboard("{Escape}{Escape}");

            press("n");
            expect(useFlowStore.getState().newFlowOpen).toBe(true);
        });

        it("does not open once Escape has left it", async () => {
            render(<StartScreen />);
            press("/", "x", "Escape", "Escape");
            await settle();
            expect(finder()).toBeNull();
            press("s");
            expect(useFlowStore.getState().settingsOpen).toBe(true);
        });
    });

    it("opens from its row, which carries the key", async () => {
        render(<StartScreen />);
        const row = screen.getByTestId("start-find");
        expect(row).toHaveTextContent("/Find a flow");
        await userEvent.click(row);
        expect(await screen.findByTestId("flow-finder")).toBeInTheDocument();
    });

    it("opens the chosen flow by the route a recent takes", async () => {
        const round = makeFlowRound({});
        round.scouting.tournament = "Berkeley";
        fs.files.set(`${FLOWS_DIR}/a.ebb`, serializeFlow(round));
        render(<StartScreen />);
        await userEvent.keyboard("/");
        await screen.findByRole("option");
        await userEvent.keyboard("berkeley{Enter}");
        expect(replace).toHaveBeenCalledExactlyOnceWith(
            `/flow?path=${encodeURIComponent(`${FLOWS_DIR}/a.ebb`)}`,
        );
    });

    it("keeps the start screen's own keys quiet while it is open, and gives them back", async () => {
        render(<StartScreen />);
        await userEvent.keyboard("/");
        await screen.findByTestId("flow-finder");
        act(() => screen.getByTestId("flow-finder-decision-any").focus());
        await userEvent.keyboard("ns");
        expect(useFlowStore.getState().newFlowOpen).toBe(false);
        expect(useFlowStore.getState().settingsOpen).toBe(false);
        expect(screen.getByTestId("flow-finder-input")).toHaveValue("ns");

        await userEvent.keyboard("{Escape}{Escape}");
        expect(finder()).toBeNull();
        expect(screen.getByTestId("start-new")).toBeVisible();
        await userEvent.keyboard("n");
        expect(useFlowStore.getState().newFlowOpen).toBe(true);
    });

    it("reads the folder afresh each time it opens", async () => {
        render(<StartScreen />);
        await userEvent.keyboard("/");
        await waitFor(() => expect(fs.listed).toHaveLength(1));
        await userEvent.keyboard("{Escape}/");
        await waitFor(() => expect(fs.listed).toHaveLength(2));
    });

    it.each([
        ["a dialog", '<div role="dialog"><button id="t">Close</button></div>'],
        ["a text box", '<input id="t" />'],
        ["a text area", '<textarea id="t"></textarea>'],
        ["an editor", '<div contenteditable="true"><p id="t">notes</p></div>'],
    ])("leaves / to %s that has the keyboard", async (_name, html) => {
        render(<StartScreen />);
        const host = document.createElement("div");
        host.innerHTML = html;
        document.body.append(host);
        const event = fireEvent.keyDown(host.querySelector("#t")!, { key: "/" });
        await settle();
        host.remove();
        // Not prevented, so the character still lands where it was typed.
        expect(event).toBe(true);
        expect(finder()).toBeNull();
        expect(fs.listed).toEqual([]);
    });

    it("leaves keys pressed in anything drawn over it to that", async () => {
        render(<StartScreen />);
        const over = document.createElement("div");
        // A button on a toast, and the list of a dropdown in Settings, which is
        // not inside its dialog.
        over.innerHTML =
            "<button>Join</button><div role='listbox'><div role='option' tabindex='0'></div></div>";
        document.body.append(over);
        const join = vi.fn();
        const button = over.querySelector("button")!;
        button.addEventListener("click", join);
        act(() => button.focus());
        await userEvent.keyboard("{Enter}ns");
        act(() => over.querySelector<HTMLElement>("[role='option']")!.focus());
        await userEvent.keyboard("{Enter}ns/");
        over.remove();
        expect(join).toHaveBeenCalledOnce();
        expect(useFlowStore.getState().newFlowOpen).toBe(false);
        expect(useFlowStore.getState().settingsOpen).toBe(false);
        expect(finder()).toBeNull();
    });
});
