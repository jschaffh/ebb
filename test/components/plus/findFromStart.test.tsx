import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

    describe("while it is slow to load", () => {
        const FINDER = "@/components/plus/FlowFinder";
        let land: () => void;

        beforeEach(() => {
            const gate = new Promise<void>((resolve) => (land = resolve));
            vi.doMock(FINDER, () => gate.then(() => vi.importActual(FINDER)));
        });
        afterEach(() => vi.doUnmock(FINDER));

        /** The finder's file arrives, and is on screen if it is still wanted. */
        async function arrive() {
            land();
            await settle();
        }

        it("says that it is on its way", async () => {
            render(<StartScreen />);
            const row = screen.getByTestId("start-find");
            await userEvent.keyboard("/");
            expect(row).toHaveTextContent("/Opening Find a flow");
            await arrive();
            await userEvent.keyboard("{Escape}");
            expect(row).toHaveTextContent("/Find a flow");
        });

        it("leaves the keyboard with a dialog opened in the meantime", async () => {
            render(<StartScreen />);
            await userEvent.keyboard("/ab");
            const dialog = document.createElement("div");
            dialog.innerHTML = '<div role="dialog"><input /></div>';
            document.body.append(dialog);
            const name = dialog.querySelector("input")!;
            act(() => name.focus());
            await userEvent.keyboard("Ro");
            await arrive();
            await userEvent.keyboard("und 3");
            expect(name).toHaveValue("Round 3");
            expect(finder()).toBeNull();

            dialog.remove();
            await userEvent.keyboard("/cd");
            expect(screen.getByTestId("flow-finder-input")).toHaveValue("cd");
        });

        it("gives way to another row that is clicked", async () => {
            render(<StartScreen />);
            await userEvent.keyboard("/");
            await userEvent.click(screen.getByTestId("start-new"));
            await arrive();
            expect(finder()).toBeNull();
            expect(useFlowStore.getState().newFlowOpen).toBe(true);
        });
    });

    describe("when it cannot be loaded", () => {
        const FINDER = "@/components/plus/FlowFinder";
        beforeEach(() => {
            vi.doMock(FINDER, () => {
                throw new Error("Failed to load chunk");
            });
        });
        afterEach(() => vi.doUnmock(FINDER));

        it("says so, and runs none of the start screen's keys", async () => {
            render(<StartScreen />);
            await userEvent.keyboard("/nor");
            expect(await screen.findByRole("alert")).toHaveTextContent(
                "Find a flow could not be loaded.",
            );
            await userEvent.keyboard("thwestern 1{Enter}");
            expect(useFlowStore.getState().newFlowOpen).toBe(false);
            expect(useFlowStore.getState().settingsOpen).toBe(false);
            expect(replace).not.toHaveBeenCalled();
        });

        it("goes back on one Escape or on a click, and can be tried again", async () => {
            render(<StartScreen />);
            await userEvent.keyboard("/northwestern");
            await screen.findByRole("alert");
            await userEvent.keyboard("{Escape}");
            expect(screen.queryByRole("alert")).toBeNull();
            expect(screen.getByTestId("start-new")).toBeVisible();

            await userEvent.keyboard("/");
            await userEvent.click(await screen.findByTestId("flow-finder-back"));
            expect(screen.queryByRole("alert")).toBeNull();

            vi.doUnmock(FINDER);
            await userEvent.keyboard("/ab");
            await screen.findByTestId("flow-finder");
            expect(screen.getByTestId("flow-finder-input")).toHaveValue("ab");
        });
    });

    it("opens from its row, which carries the key", async () => {
        render(<StartScreen />);
        const row = screen.getByTestId("start-find");
        expect(row).toHaveTextContent("/Find a flow");
        // A second click, on a start screen that has not answered yet, is no
        // less a request for it.
        fireEvent.click(row);
        fireEvent.click(row);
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
