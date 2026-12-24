import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(toast, { error: vi.fn(), success: vi.fn() }) }));

import NumberMarkDialog from "@/components/flow/NumberMarkDialog";
import { getActiveHot } from "@/lib/grid/hotInstance";
import { speechLines } from "@/lib/speech/speechLines";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { AUTOMATIC, mountPage, OFF, unmountNumbers } from "../../support/numberedPage";
import { settingsFor } from "../../support/speechRound";

vi.setConfig({ testTimeout: 20_000 });

const { BLOCK, AC2 } = OFF;

beforeEach(() => {
    toast.mockReset();
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    useFlowStore.setState({ cardmirrorEnabled: true, speechAfterNumber: "[xxx]", ...AUTOMATIC });
});
afterEach(() => {
    cleanup();
    unmountNumbers();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function mount() {
    const page = await mountPage("offcase", {
        [AC2]: ["No link", null, "Turn"],
        [BLOCK]: ["one", "one more", "two"],
    });
    render(<NumberMarkDialog />);
    const { hot } = page;
    return {
        ...page,
        select: (row: number, col = BLOCK) => act(() => void hot.selectCell(row, col)),
        numbers: () => {
            const round = useFlowStore.getState().round!;
            return speechLines(round, "block", settingsFor(round, { numbers: AUTOMATIC }), [])
                .filter(({ role }) => role === "num")
                .map(({ text }) => text);
        },
    };
}

describe("the text after one number", () => {
    it("is changed for the answer the cursor is in, on its first cell, as one undo", async () => {
        const user = userEvent.setup();
        const page = await mount();
        page.run("number.same");
        page.select(1);
        page.run("number.same");
        expect(page.numbers()).toEqual(["2AC #1. [xxx] No link", "2AC #2. [xxx] Turn"]);

        page.run("number.mark");
        const field = await screen.findByTestId("number-mark-field");
        expect(screen.getByTestId("number-mark")).toHaveTextContent("Only for 2AC #1");
        expect(field).toHaveValue("[xxx]");
        await user.clear(field);
        await user.type(field, "stop here{Enter}");
        await waitFor(() => expect(page.marks(0, BLOCK).mark).toBe("stop here"));
        expect(page.marks(1, BLOCK).mark).toBeUndefined();
        expect(page.numbers()).toEqual(["2AC #1. stop here No link", "2AC #2. [xxx] Turn"]);

        page.run("edit.undo");
        expect(page.numbers()[0]).toBe("2AC #1. [xxx] No link");
        page.run("edit.redo");
        expect(page.numbers()[0]).toBe("2AC #1. stop here No link");
    });

    it("can be nothing, and follows the setting again when it says the same", async () => {
        const user = userEvent.setup();
        const page = await mount();
        const say = async (text: string) => {
            page.select(2);
            page.run("number.mark");
            const field = await screen.findByTestId("number-mark-field");
            await user.clear(field);
            await user.type(field, text ? `${text}{Enter}` : "{Enter}");
            await waitFor(() => expect(screen.queryByTestId("number-mark-field")).toBeNull());
        };
        await say("");
        await waitFor(() => expect(page.marks(2, BLOCK).mark).toBe(""));
        expect(page.numbers()).toContain("2AC #2. Turn");
        await say("[[xxx]");
        await waitFor(() => expect(page.marks(2, BLOCK).mark).toBeUndefined());
    });

    it("changes nothing when it is put off", async () => {
        const user = userEvent.setup();
        const page = await mount();
        page.select(0);
        page.run("number.mark");
        await screen.findByTestId("number-mark-field");
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByTestId("number-mark-field")).toBeNull());
        expect(page.marks(0, BLOCK).mark).toBeUndefined();
    });

    it("is not asked for where there is no number, or with the integration off", async () => {
        const page = await mount();
        page.select(0, AC2);
        page.run("number.mark");
        expect(toast).toHaveBeenCalledWith("This cell has no argument number.");
        useFlowStore.setState({ cardmirrorEnabled: false });
        page.select(0);
        page.run("number.mark");
        await act(async () => {});
        expect(screen.queryByTestId("number-mark-field")).toBeNull();
        expect(getActiveHot()).toBe(page.hot);
    });
});
