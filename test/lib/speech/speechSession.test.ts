import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
const toast = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("sonner", () => ({ toast: Object.assign(toast, { error: vi.fn(), success: vi.fn() }) }));

import { runSendToDoc } from "@/lib/bridge/commands";
import { queuePushEdit } from "@/lib/bridge/pushEdits";
import { executeCommand } from "@/lib/commands/commands";
import { setActiveHot } from "@/lib/grid/hotInstance";
import { liveKeymap } from "@/lib/keymap/effective";
import { getPresetKeymap } from "@/lib/keymap/presets";
import {
    flushSpeechSync,
    followSettings,
    isSynced,
    speechFlowClosed,
    speechFlowOpened,
    speechFlowReading,
    stopSync,
    syncedSource,
} from "@/lib/speech/speechSession";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

import { FakeCardMirror } from "../../support/fakeCardMirror";
import { metaStore } from "../../support/fakeHot";
import { shellOver } from "../../support/liveFake";
import { loadPages, marksAt, round, settle, write } from "../../support/syncing";

const desktop = (on: boolean) => {
    if (on) (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    else delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
};

let fake: FakeCardMirror;

const state = () => useSpeechSync.getState().status.state;
const sync = () => executeCommand("speech.sync");

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    toast.mockReset();
    fake = new FakeCardMirror();
    invoke.mockReset();
    invoke.mockImplementation(shellOver(fake));
    desktop(true);
    useFlowStore.setState({ cardmirrorEnabled: true, speechSync: "key" });
    followSettings();
    loadPages({ title: "DA", group: "neg", rows: "| No link | Link is about signal" });
});
afterEach(() => {
    speechFlowClosed();
    vi.useRealTimers();
    desktop(false);
    useCollabStore.getState().reset();
    useFlowStore.setState({ round: null, speechSync: "key", cardmirrorPushEdits: false });
});

/** The flow being edited for a while, with everything open that would be. */
async function work(): Promise<void> {
    write("DA", 0, "Link is about signal, not intent");
    await settle(60_000);
    await flushSpeechSync();
}

describe("with no sync asked for", () => {
    it.each([
        ["the setting is on the key and it was not pressed", () => {}],
        [
            "the integration is off, whatever the setting says",
            () => useFlowStore.setState({ cardmirrorEnabled: false, speechSync: "automatic" }),
        ],
        [
            "this is a browser",
            () => {
                desktop(false);
                useFlowStore.setState({ speechSync: "automatic" });
            },
        ],
    ])("no call is made and no timer runs: %s", async (_, set) => {
        set();
        followSettings();
        speechFlowOpened(round().id);
        expect(vi.getTimerCount()).toBe(0);
        await work();
        expect(invoke).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
        expect(marksAt("DA", 0).id).toBeUndefined();
        expect(state()).toBe("off");
    });

    it("the key does nothing either while the integration is off", async () => {
        useFlowStore.setState({ cardmirrorEnabled: false });
        speechFlowOpened(round().id);
        sync();
        await work();
        expect(invoke).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("the key is the browser's own while the integration is off", () => {
        const settings = { keymapOverrides: {}, argNumbering: "typed" as const };
        const bound = () => Object.values(liveKeymap(settings).bindings).includes("speech.sync");
        expect(bound()).toBe(true);
        desktop(false);
        expect(bound()).toBe(false);
    });
});

describe("the key for syncing", () => {
    it("is Mod+L", () => {
        const { bindings } = getPresetKeymap();
        const chord = Object.keys(bindings).find((key) => bindings[key] === "speech.sync");
        expect(chord).toMatch(/^(Meta|Ctrl)\+l$/);
    });

    it("starts a sync through the real port, and opens its menu once one is going", async () => {
        speechFlowOpened(round().id);
        sync();
        await settle();
        expect(fake.texts()).toEqual([
            "hat: DA",
            "block: AT: 2AC #1---2NC",
            "analytic: 2AC #1 [xxx] No link",
            "analytic: Link is about signal",
        ]);
        expect(useSpeechSync.getState()).toMatchObject({
            status: { state: "synced", title: "Speech 2NC" },
            menuOpen: false,
        });
        sync();
        expect(useSpeechSync.getState().menuOpen).toBe(true);
        expect(state()).toBe("synced");
    });

    it("does nothing with no flow open", async () => {
        sync();
        await settle();
        expect(invoke).not.toHaveBeenCalled();
    });

    it("is refused to somebody who is only viewing the flow", async () => {
        useCollabStore.setState({ selfRole: "viewer" });
        speechFlowOpened(round().id);
        sync();
        await settle();
        expect(invoke).not.toHaveBeenCalled();
        expect(toast).toHaveBeenCalledWith("You are viewing this round, not editing it");
    });

    it("says so when CardMirror is the usual one, and lets go", async () => {
        fake.fork = false;
        speechFlowOpened(round().id);
        sync();
        await settle();
        expect(toast).toHaveBeenCalledWith("This CardMirror can't sync with ebb+.");
        expect(state()).toBe("off");
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe("stopping", () => {
    it("ends every call and timer, and holds until it is asked for again", async () => {
        useFlowStore.setState({ speechSync: "automatic" });
        speechFlowOpened(round().id);
        await settle();
        expect(state()).toBe("synced");
        stopSync();
        fake.stir();
        await settle(25_000);
        const calls = invoke.mock.calls.length;
        followSettings();
        await work();
        expect(invoke).toHaveBeenCalledTimes(calls);
        expect(vi.getTimerCount()).toBe(0);
        sync();
        await settle();
        expect(state()).toBe("synced");
    });

    it("happens when the integration is switched off, and when the flow is left", async () => {
        speechFlowOpened(round().id);
        sync();
        await settle();
        useFlowStore.setState({ cardmirrorEnabled: false });
        followSettings();
        expect(state()).toBe("off");
        useFlowStore.setState({ cardmirrorEnabled: true });
        sync();
        await settle();
        speechFlowClosed();
        expect(state()).toBe("off");
        await settle(25_000);
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe("a sync that starts by itself", () => {
    it("connects as soon as a flow is open and there is a speech doc", async () => {
        useFlowStore.setState({ speechSync: "automatic" });
        followSettings();
        await settle();
        expect(invoke).not.toHaveBeenCalled();
        speechFlowOpened(round().id);
        await settle();
        expect(fake.texts()).toHaveLength(4);
    });

    it("says nothing on screen until there is a doc to sync with", async () => {
        fake.running = false;
        useFlowStore.setState({ speechSync: "automatic" });
        speechFlowOpened(round().id);
        await settle();
        expect(state()).toBe("off");
        expect(toast).not.toHaveBeenCalled();
        fake.running = true;
        fake.stir();
        await settle();
        expect(state()).toBe("synced");
    });

    it("starts when the setting is turned to it", async () => {
        speechFlowOpened(round().id);
        useFlowStore.setState({ speechSync: "automatic" });
        followSettings();
        await settle();
        expect(state()).toBe("synced");
    });
});

describe("a flow read off the disk again while it is synced", () => {
    it("starts over, so what the file is behind on is asked about and not deleted", async () => {
        speechFlowOpened(round().id);
        const old = structuredClone(round());
        sync();
        await settle();
        write("DA", 1, "typed since the file was written");
        await settle();
        expect(fake.texts()).toContain("analytic: typed since the file was written");

        speechFlowReading();
        useFlowStore.getState().loadRound(old);
        speechFlowOpened(old.id);
        await settle();
        expect(fake.texts()).toContain("analytic: typed since the file was written");
        expect(useSpeechSync.getState().question).toMatchObject({ ask: "lines", count: 1 });
    });
});

describe("a cell with a line in the doc", () => {
    it("is not pushed another way, and is jumped to in the doc", async () => {
        speechFlowOpened(round().id);
        expect(isSynced("DA", 2)).toBe(false);
        sync();
        await settle();
        expect(isSynced("DA", 2)).toBe(true);
        expect(isSynced("DA", 1)).toBe(false);
        const { id } = marksAt("DA", 0);
        expect(syncedSource(id)).toBe(`cmsrc1.${id}`);
        expect(syncedSource("somewhere else")).toBeNull();
        expect(syncedSource(undefined)).toBeNull();
    });

    it("is neither pushed nor sent while its speech is synced", async () => {
        useFlowStore.setState({ cardmirrorPushEdits: true });
        const meta = metaStore();
        meta.setCellMeta(0, 2, "source", { app: "cardmirror", token: "cmsrc1.old", key: "k" });
        const hot = {
            getCellMeta: meta.getCellMeta,
            setCellMeta: meta.setCellMeta,
            getDataAtCell: (row: number) => (row === 0 ? "Link is about signal" : null),
            countRows: () => 1,
            getSelectedLast: () => [0, 2, 0, 2],
            getSelectedRange: () => [
                {
                    getTopLeftCorner: () => ({ row: 0, col: 2 }),
                    getBottomRightCorner: () => ({ row: 0, col: 2 }),
                },
            ],
        };
        setActiveHot(hot as never, vi.fn(), "DA", 0);
        const asked = (command: string) =>
            invoke.mock.calls.filter(([name]) => name === command).length;

        speechFlowOpened(round().id);
        sync();
        await settle();
        queuePushEdit("DA", 0, 2);
        await settle();
        await runSendToDoc();
        expect([asked("cardmirror_replace"), asked("cardmirror_insert")]).toEqual([0, 0]);
        expect(toast).toHaveBeenCalledWith(
            "This speech is synced, so it is already in the speech doc.",
        );

        stopSync();
        queuePushEdit("DA", 0, 2);
        await settle();
        expect(asked("cardmirror_replace")).toBe(1);
        setActiveHot(null, null, null, 0);
    });
});

describe("a window that is closing", () => {
    it("sends what is waiting, and does not wait for long", async () => {
        speechFlowOpened(round().id);
        sync();
        await settle();
        write("DA", 1, "one last thing");
        const flushed = flushSpeechSync();
        await vi.advanceTimersByTimeAsync(100);
        await flushed;
        expect(fake.texts()).toContain("analytic: one last thing");

        write("DA", 2, "never answered");
        fake.trouble = () => "timeout";
        let left = false;
        void flushSpeechSync().then(() => (left = true));
        await vi.advanceTimersByTimeAsync(1_600);
        expect(left).toBe(true);
    });
});
