import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

import { fileOutline, findFiles, PROBLEM_TEXT, sharesFiles } from "@/lib/bridge/live";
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

describe("whether this CardMirror shares its files", () => {
    it("is what hello says it can do", async () => {
        invoke.mockResolvedValue({ ok: true, live: 1, features: ["sync", "files"] });
        expect(await sharesFiles()).toEqual({ ok: true, value: true });
        expect(invoke).toHaveBeenCalledWith("cardmirror_live", { route: "hello", body: {} });
    });

    it.each([
        ["the usual one, which has no such route", { ok: false, error: "no-route" }],
        ["a fork without file routes yet", { ok: true, live: 1, features: ["sync"] }],
        ["an answer with no features in it", { ok: true }],
    ])("is no for %s", async (_, answer) => {
        invoke.mockResolvedValue(answer);
        expect(await sharesFiles()).toEqual({ ok: false, problem: "unsupported" });
    });
});

describe("finding files", () => {
    const entry = {
        file: "cmfile1.a",
        name: "Deterrence DA",
        folder: "Neg",
        modified: 1798000000000,
        pinned: true,
    };

    it("asks for words and a limit, and answers with the files", async () => {
        invoke.mockResolvedValue({ ok: true, files: [entry] });
        expect(await findFiles("deterrence", 50)).toEqual({ ok: true, value: [entry] });
        expect(invoke).toHaveBeenCalledWith("cardmirror_live", {
            route: "files",
            body: { query: "deterrence", limit: 50 },
        });
    });

    it("leaves out an entry it cannot read, and ignores a field it does not know", async () => {
        const files = [
            { ...entry, stars: 5 },
            { name: "no file" },
            null,
            "x",
            { file: "f", name: "F" },
        ];
        invoke.mockResolvedValue({ ok: true, files });
        expect(await findFiles("", 50)).toEqual({
            ok: true,
            value: [entry, { file: "f", name: "F", folder: "", modified: 0, pinned: false }],
        });
    });

    it.each([
        [{ ok: false, error: "files-disabled" }, "files-disabled"],
        [{ ok: false, error: "no-folders" }, "no-folders"],
        [{ ok: false, error: "no-window" }, "no-window"],
        [{ ok: false, error: "not-allowed", pending: "consent" }, "consent"],
        [{ ok: false, error: "not-allowed" }, "denied"],
        [{ ok: false, error: "inserts-disabled" }, "denied"],
        [{ ok: false, error: "internal" }, "no-answer"],
        [{ ok: false, error: "constructor" }, "no-answer"],
        ["nonsense", "no-answer"],
    ])("says why for %o", async (answer, problem) => {
        invoke.mockResolvedValue(answer);
        expect(await findFiles("", 50)).toEqual({ ok: false, problem });
    });

    it.each([
        ["not-registered", "closed"],
        ["not-running", "closed"],
        ["timeout", "no-answer"],
    ])("reads the host's %s as %s", async (thrown, problem) => {
        invoke.mockRejectedValue(thrown);
        expect(await findFiles("", 50)).toEqual({ ok: false, problem });
    });
});

describe("a file's outline", () => {
    it("is its headings in order, a cite only where there is one", async () => {
        const lines = [
            { ref: "cmref1.a", level: 3, kind: "block", text: "Link---Signaling" },
            { ref: "cmref1.b", level: 4, kind: "tag", text: "Arms sales", cite: "Smith 24" },
            { ref: "cmref1.c", level: 4, kind: "analytic", text: "" },
        ];
        invoke.mockResolvedValue({ ok: true, lines });
        expect(await fileOutline("cmfile1.a")).toEqual({ ok: true, value: lines });
        expect(invoke).toHaveBeenCalledWith("cardmirror_live", {
            route: "outline",
            body: { file: "cmfile1.a" },
        });
    });

    it("leaves out a line it could not put anywhere", async () => {
        const lines = [
            { ref: "", level: 3, kind: "block", text: "no ref" },
            { ref: "r", level: "3", kind: "block", text: "level is text" },
            { ref: "r", level: 5, kind: "footnote", text: "a kind from later" },
        ];
        invoke.mockResolvedValue({ ok: true, lines });
        expect(await fileOutline("f")).toEqual({ ok: true, value: [] });
    });

    it("says when the file is gone", async () => {
        invoke.mockResolvedValue({ ok: false, error: "no-file" });
        expect(await fileOutline("f")).toEqual({ ok: false, problem: "no-file" });
    });
});

describe("with nothing to call", () => {
    const everything = () => Promise.all([sharesFiles(), findFiles("a", 1), fileOutline("f")]);

    it("calls nothing with the integration off", async () => {
        useFlowStore.setState({ cardmirrorEnabled: false });
        expect(await everything()).toEqual(Array(3).fill({ ok: false, problem: "off" }));
        expect(invoke).not.toHaveBeenCalled();
    });

    it("calls nothing outside the desktop app", async () => {
        desktop(false);
        expect(await everything()).toEqual(Array(3).fill({ ok: false, problem: "off" }));
        expect(invoke).not.toHaveBeenCalled();
    });
});

it("says what the debater can do, in the words of the design", () => {
    expect(PROBLEM_TEXT).toMatchObject({
        closed: "Open CardMirror to see your files.",
        unsupported: "This CardMirror can't share its file list with ebb+.",
        "files-disabled": "Allow file search for other apps in CardMirror's settings.",
        "no-folders": "Add a search folder in CardMirror's settings.",
    });
});
