import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

import SheetMenu from "@/components/flow/SheetMenu";
import SpeechSyncDialog from "@/components/flow/SpeechSyncDialog";
import SpeechSyncStatus from "@/components/flow/SpeechSyncStatus";
import { TooltipProvider } from "@/components/ui/tooltip";
import { executeCommand } from "@/lib/commands/commands";
import { sharing } from "@/lib/speech/sharing";
import { speechFlowClosed, speechFlowOpened } from "@/lib/speech/speechSession";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

import { FakeCardMirror } from "../../support/fakeCardMirror";
import { shellOver } from "../../support/liveFake";
import { column, line, loadPages, round } from "../../support/syncing";

vi.setConfig({ testTimeout: 20_000 });

let fake: FakeCardMirror;

beforeEach(() => {
    window.localStorage.clear();
    fake = new FakeCardMirror();
    invoke.mockImplementation(shellOver(fake));
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    useFlowStore.setState({ cardmirrorEnabled: true, speechSync: "key" });
    loadPages(
        { title: "DA", group: "neg", rows: "| No link | Link is about signal" },
        { title: "K", group: "neg", rows: "| Perm | " },
    );
    render(
        <TooltipProvider>
            <SpeechSyncStatus />
            <SpeechSyncDialog />
            <SheetMenu>
                <button data-sheet-id="DA">DA</button>
                <button data-sheet-id="K">K</button>
                <button data-sheet-id="cx" data-sheet-kind="cx">
                    CX
                </button>
            </SheetMenu>
        </TooltipProvider>,
    );
});
afterEach(() => {
    act(() => {
        speechFlowClosed();
        fake.quit();
    });
    cleanup();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    useFlowStore.setState({ round: null });
});

const sync = () => act(() => executeCommand("speech.sync"));
const status = () => screen.queryByTestId("speech-sync-status");
/** By key, since a mouse button held for as long as a slow machine takes closes it again. */
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
    act(() => status()!.focus());
    await user.keyboard("{Enter}");
    await screen.findByRole("menu");
}
const says = (text: string) => waitFor(() => expect(status()).toHaveTextContent(text));

async function start() {
    act(() => speechFlowOpened(round().id));
    sync();
    await says("Synced with Speech 2NC");
}

describe("the words in the top bar", () => {
    it("are nothing until a sync is asked for", () => {
        act(() => speechFlowOpened(round().id));
        expect(status()).toBeNull();
    });

    it("say which doc it is synced with, and that it is paused when CardMirror closes", async () => {
        await start();
        act(() => fake.quit());
        await says("Sync paused");
        act(() => fake.restart());
        await waitFor(() => expect(status()).toHaveTextContent("Synced with"), { timeout: 8_000 });
    });
});

describe("the menu", () => {
    it("opens by the key, and stops the sync", async () => {
        const user = userEvent.setup();
        await start();
        sync();
        await screen.findByTestId("speech-sync-menu");
        expect(screen.getByTestId("speech-sync-show")).toBeVisible();
        await user.click(screen.getByTestId("speech-sync-stop"));
        await waitFor(() => expect(status()).toBeNull());
    });

    it("changes the speech the doc goes with", async () => {
        const user = userEvent.setup();
        await start();
        await openMenu(user);
        expect(screen.getByTestId("speech-sync-to-block")).toHaveAttribute("aria-current", "true");
        await user.click(screen.getByTestId("speech-sync-to-1ar"));
        await waitFor(() => expect(fake.texts()).toEqual([]));
        expect(useSpeechSync.getState().speech).toBe("1ar");
    });

    it("brings the doc to the front", async () => {
        const user = userEvent.setup();
        await start();
        await openMenu(user);
        await user.click(screen.getByTestId("speech-sync-show"));
        await waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("cardmirror_jump", {
                source: `cmsrc1.${fake.lines[0].id}`,
            }),
        );
    });
});

describe("a doc shared with a partner", () => {
    it("says whose computer is syncing it", async () => {
        await start();
        act(() =>
            useSpeechSync.setState({
                status: { state: "standby", title: "Speech 2NC", by: "Sam" },
            }),
        );
        expect(status()).toHaveTextContent("Synced by Sam");
    });

    it("offers to sync from here while the computer hosting the flow is out of reach", async () => {
        const user = userEvent.setup();
        const takeOver = vi.spyOn(sharing, "takeOver");
        await start();
        act(() =>
            useSpeechSync.setState({
                status: { state: "paused", title: "Speech 2NC", why: "partner" },
            }),
        );
        await openMenu(user);
        expect(await screen.findByTestId("speech-sync-menu")).toHaveTextContent(
            "Waiting for the computer that hosts the flow.",
        );
        await user.click(screen.getByTestId("speech-sync-here"));
        expect(takeOver).toHaveBeenCalledOnce();
    });

    it("offers it too while the doc here is missing what a partner put in", async () => {
        const user = userEvent.setup();
        await start();
        act(() =>
            useSpeechSync.setState({
                status: { state: "paused", title: "Speech 2NC", why: "behind" },
            }),
        );
        await openMenu(user);
        expect(await screen.findByTestId("speech-sync-menu")).toHaveTextContent(
            "Lines put in on your partner's computer have not reached this doc yet.",
        );
        expect(screen.getByTestId("speech-sync-here")).toBeInTheDocument();
    });
});

describe("what it asks", () => {
    const EXTRA = [
        line("d5d5d5d5-0000-4000-8000-000000000001", "DA", { kind: "hat" }),
        line("d5d5d5d5-0000-4000-8000-000000000002", "Uniqueness first"),
        line("d5d5d5d5-0000-4000-8000-000000000003", "Then the link"),
    ];

    it("is whether lines the doc has go on the flow, with the safe answer in hand", async () => {
        const user = userEvent.setup();
        fake.lines = EXTRA;
        act(() => speechFlowOpened(round().id));
        sync();
        const dialog = await screen.findByTestId("speech-sync-question");
        expect(dialog).toHaveTextContent("This doc has 2 lines that aren't on your flow.");
        await waitFor(() => expect(screen.getByTestId("sync-lines-leave")).toHaveFocus());
        expect(column("DA")).toEqual(["Link is about signal"]);
        await user.click(screen.getByTestId("sync-lines-add"));
        await waitFor(() => expect(column("DA")).toContain("Then the link"));
    });

    it("waits behind the top bar when it is put off, and comes back with the key", async () => {
        const user = userEvent.setup();
        fake.lines = EXTRA;
        act(() => speechFlowOpened(round().id));
        sync();
        await screen.findByTestId("speech-sync-question");
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByTestId("speech-sync-question")).toBeNull());
        expect(status()).toHaveTextContent("Sync paused");
        expect(fake.applied).toEqual([]);
        sync();
        await screen.findByTestId("speech-sync-question");
        await user.click(screen.getByTestId("sync-lines-leave"));
        await says("Synced with Speech 2NC");
        expect(column("DA")).toEqual(["Link is about signal"]);
        expect(fake.texts()).toContain("analytic: Uniqueness first");
    });

    it("is which speech a doc is for, when its name does not say", async () => {
        const user = userEvent.setup();
        fake.doc = { ...fake.doc, title: "Practice.cmir" };
        act(() => speechFlowOpened(round().id));
        sync();
        const dialog = await screen.findByTestId("speech-sync-question");
        expect(dialog).toHaveTextContent('Which speech is "Practice" for?');
        await user.click(screen.getByTestId("sync-speech-block"));
        await says("Synced with Practice");
    });
});

describe("the menu on a sheet", () => {
    it("puts a page in the speech and takes it out", async () => {
        const user = userEvent.setup();
        await start();
        const choose = async (sheet: string) => {
            await user.pointer({ keys: "[MouseRight]", target: screen.getByText(sheet) });
            return screen.findByTestId("sheet-menu-speech");
        };
        let item = await choose("K");
        expect(item).toHaveTextContent("Add to the speech doc");
        await user.click(item);
        await waitFor(() => expect(useSpeechSync.getState().pages).toEqual(["DA", "K"]));

        item = await choose("DA");
        expect(item).toHaveTextContent("Take out of the speech doc");
        await user.click(item);
        await waitFor(() => expect(fake.texts()).not.toContain("hat: DA"));
        expect(column("DA")).toEqual(["Link is about signal"]);
    });

    it("is not there for cross-ex, or with no sync going", async () => {
        const user = userEvent.setup();
        await user.pointer({ keys: "[MouseRight]", target: screen.getByText("DA") });
        expect(screen.queryByTestId("sheet-menu-speech")).toBeNull();
        await start();
        await user.pointer({ keys: "[MouseRight]", target: screen.getByText("CX") });
        expect(screen.queryByTestId("sheet-menu-speech")).toBeNull();
    });
});
