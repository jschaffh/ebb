import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

import { liveDoc } from "@/lib/bridge/liveDoc";
import { useFlowStore } from "@/lib/store/useFlowStore";

const desktop = (on: boolean) => {
    if (on) (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    else delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
};

beforeEach(() => {
    invoke.mockReset();
    desktop(true);
    useFlowStore.setState({ cardmirrorEnabled: true });
});
afterEach(() => desktop(false));

const LINE = { id: "a", kind: "analytic", text: "Link", stamp: "1f0c", source: "cmsrc1.a" };
const DOC = { id: "d1", title: "Speech 2NC 12-23 1-05PM.cmir", locked: false };

describe("with the integration off", () => {
    it.each([
        ["switched off", () => useFlowStore.setState({ cardmirrorEnabled: false })],
        ["in a browser", () => desktop(false)],
    ])("asks nothing: %s", async (_, turnOff) => {
        turnOff();
        const off = { ok: false, problem: "off" };
        expect(await liveDoc.hello()).toEqual(off);
        expect(await liveDoc.watch(null)).toEqual(off);
        expect(await liveDoc.apply("d1", "c", [], true)).toMatchObject(off);
        expect(invoke).not.toHaveBeenCalled();
    });
});

describe("whether a CardMirror can sync", () => {
    it("is what hello says, with which run of it this is", async () => {
        invoke.mockResolvedValue({ ok: true, live: 1, features: ["sync", "files"], run: 3 });
        expect(await liveDoc.hello()).toEqual({ ok: true, run: 3 });
    });

    it.each([
        ["unsupported", { ok: false, error: "no-route" }],
        ["unsupported", { ok: true, live: 1, features: ["files"] }],
        ["consent", { ok: true, pending: "consent" }],
        ["denied", { ok: false, error: "not-allowed" }],
        ["no-answer", { ok: false, error: "internal" }],
        ["no-answer", null],
    ])("is %s for %o", async (problem, answer) => {
        invoke.mockResolvedValue(answer);
        expect(await liveDoc.hello()).toEqual({ ok: false, problem });
    });

    it("is told apart from one that is not running", async () => {
        invoke.mockRejectedValue("not-running");
        expect(await liveDoc.hello()).toEqual({ ok: false, problem: "closed" });
        invoke.mockRejectedValue("timeout");
        expect(await liveDoc.hello()).toEqual({ ok: false, problem: "no-answer" });
    });
});

describe("watching the doc", () => {
    it("asks for all of it, and then for what is new", async () => {
        invoke.mockResolvedValue({ ok: true, rev: 5, doc: DOC, lines: [LINE] });
        expect(await liveDoc.watch(null)).toEqual({ ok: true, rev: 5, doc: DOC, lines: [LINE] });
        expect(invoke).toHaveBeenLastCalledWith("cardmirror_live", {
            route: "watch",
            body: { wait: 20_000 },
        });
        invoke.mockResolvedValue({ ok: true, rev: 5 });
        expect(await liveDoc.watch(5)).toEqual({ ok: true, rev: 5, doc: null });
        expect(invoke).toHaveBeenLastCalledWith("cardmirror_live", {
            route: "watch",
            body: { rev: 5, wait: 20_000 },
        });
    });

    it("says a shared doc is one, and passes a cite on", async () => {
        const doc = { ...DOC, shared: "room-1" };
        const lines = [{ ...LINE, kind: "tag", cite: "Smith 24" }];
        invoke.mockResolvedValue({ ok: true, rev: 1, doc, lines });
        expect(await liveDoc.watch(null)).toEqual({ ok: true, rev: 1, doc, lines });
    });

    it("is no answer when any line cannot be read, since one left out would look deleted", async () => {
        for (const odd of [{ ...LINE, kind: "table" }, { ...LINE, id: 7 }, null]) {
            invoke.mockResolvedValue({ ok: true, rev: 1, doc: DOC, lines: [LINE, odd] });
            expect(await liveDoc.watch(null)).toEqual({ ok: false, problem: "no-answer" });
        }
    });

    it("says when no doc is marked as the speech doc", async () => {
        invoke.mockResolvedValue({ ok: false, error: "no-speech-doc" });
        expect(await liveDoc.watch(null)).toEqual({ ok: false, problem: "no-doc" });
    });

    it("does not take waiting for a yes as a doc with nothing in it", async () => {
        invoke.mockResolvedValue({ ok: true, pending: "consent" });
        expect(await liveDoc.watch(null)).toEqual({ ok: false, problem: "consent" });
    });
});

describe("changing the doc", () => {
    const changes = [{ do: "remove", id: "a", stamp: "1f0c" }] as const;

    it("sends the whole list under one name, and answers with what went in", async () => {
        invoke.mockResolvedValue({ ok: true, rev: 8, made: [[LINE], []] });
        expect(await liveDoc.apply("d1", "c1", changes, true)).toEqual({
            ok: true,
            made: [[LINE], []],
            rev: 8,
        });
        expect(invoke).toHaveBeenCalledWith("cardmirror_live", {
            route: "apply",
            body: { doc: "d1", call: "c1", undo: true, changes },
        });
    });

    it.each([
        ["changed", { ok: false, error: "changed", at: 2 }, { refused: "changed", at: 2 }],
        ["no-doc", { ok: false, error: "no-speech-doc" }, { refused: "no-doc" }],
        ["stale-ref", { ok: false, error: "stale-ref", at: 0 }, { refused: "stale-ref", at: 0 }],
    ])("is refused for %s", async (_, answer, expected) => {
        invoke.mockResolvedValue(answer);
        expect(await liveDoc.apply("d1", "c", changes, true)).toEqual({ ok: false, ...expected });
    });

    it.each([
        ["a time out", () => invoke.mockRejectedValue("timeout"), "no-answer"],
        ["an error inside CardMirror", () => invoke.mockResolvedValue({ ok: false }), "no-answer"],
        [
            "an answer with no lines in it",
            () => invoke.mockResolvedValue({ ok: true }),
            "no-answer",
        ],
        ["one that has quit", () => invoke.mockRejectedValue("not-running"), "closed"],
    ])("may have happened after %s, so it is not said to be refused", async (_, set, problem) => {
        set();
        const answer = await liveDoc.apply("d1", "c", changes, true);
        expect(answer).toEqual({ ok: false, refused: null, problem });
    });
});
