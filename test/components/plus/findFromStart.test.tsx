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
});
