import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, toast, flow } = vi.hoisted(() => ({
    invoke: vi.fn(),
    toast: vi.fn(),
    flow: { argument: "", page: "", put: vi.fn(() => true), focus: vi.fn() },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/files/atCursor", () => ({
    argumentAtCursor: () => flow.argument,
    pageTitle: () => flow.page,
    putAtCursor: flow.put,
}));
vi.mock("@/lib/grid/hotInstance", async (load) => ({
    ...(await load<typeof import("@/lib/grid/hotInstance")>()),
    focusActiveHot: flow.focus,
}));

import type { FileEntry, OutlineLine } from "@/lib/bridge/live";
import type { PanelAction } from "@/lib/files/panelRows";
import { resetFilesPanel, useFilesPanel } from "@/lib/store/useFilesPanel";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { longOutline, outlineOf } from "../../support/outline";

const file = (name: string, pinned = false): FileEntry => ({
    file: `cmfile1.${name}`,
    name,
    folder: "",
    modified: 0,
    pinned,
});

const HEG = outlineOf(
    `
    hat: Uniqueness
    block: Heg High
    tag: US leads now | Smith 24
    block: AT: Heg Low
    tag: Decline is a myth | Jones 23
    analytic: Extend Smith
`,
    "heg",
);

/** A CardMirror that answers what it is told to, as slowly as it is told to. */
let cardmirror: {
    hello: unknown;
    files: (query: string) => unknown;
    outlines: Record<string, OutlineLine[]>;
};

const asked = (route: string) =>
    invoke.mock.calls.filter(([, args]) => args.route === route).map(([, args]) => args.body);

const panel = () => useFilesPanel.getState();
const press = (...actions: PanelAction[]) => actions.forEach((action) => panel().act(action));
/** Lets every answer already given arrive, however many calls it takes. */
const settle = async () => {
    for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(0);
};
const open = async () => {
    panel().show();
    await settle();
};
const onLine = () => panel().outline!.lines[panel().line].text;

// The bridge imports it on the first call, which no fake clock can wait for.
beforeAll(async () => void (await import("@tauri-apps/api/core")));

beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.clearAllMocks();
    flow.put.mockReturnValue(true);
    [flow.argument, flow.page] = ["", ""];
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    useFlowStore.setState({ cardmirrorEnabled: true });
    resetFilesPanel();
    cardmirror = {
        hello: { ok: true, live: 1, features: ["sync", "files"] },
        files: () => ({ ok: true, files: [file("Case"), file("Heg"), file("Econ")] }),
        outlines: { "cmfile1.Heg": HEG, "cmfile1.Case": outlineOf("block: Solvency\ntag: one") },
    };
    invoke.mockImplementation(async (_, { route, body }) => {
        if (route === "hello") return cardmirror.hello;
        if (route === "files") return cardmirror.files(body.query);
        const lines = cardmirror.outlines[body.file];
        return lines ? { ok: true, lines } : { ok: false, error: "no-file" };
    });
});

afterEach(() => {
    resetFilesPanel();
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("opening the panel", () => {
    it("lists the files the first time, on the one that goes with the page", async () => {
        flow.page = "Heg";
        await open();
        expect(panel()).toMatchObject({ open: true, view: "files", at: 0, problem: null });
        expect(panel().files.map(({ name }) => name)).toEqual(["Heg", "Case", "Econ"]);
        expect(asked("files").map(({ query }) => query)).toEqual(["", "Heg"]);
    });

    it("does not search for a page that has only a number", async () => {
        flow.page = "1.";
        await open();
        expect(asked("files").map(({ query }) => query)).toEqual([""]);
    });

    it("comes back to the same file and line, after a restart too", async () => {
        await open();
        press({ do: "step", by: 1 }, { do: "enter" });
        await settle();
        press({ do: "step", by: 1 }, { do: "step", by: 1 }, { do: "step", by: 1 });
        expect(onLine()).toBe("AT: Heg Low");
        press({ do: "back" });
        await settle();
        press({ do: "back" });
        expect(panel().open).toBe(false);

        await open();
        expect(panel().view).toBe("outline");
        expect(onLine()).toBe("AT: Heg Low");

        resetFilesPanel();
        await open();
        expect(panel().file?.name).toBe("Heg");
        expect(onLine()).toBe("AT: Heg Low");
    });

    it("finds the line again when the file has been added to since", async () => {
        await open();
        press({ do: "step", by: 1 }, { do: "enter" });
        await settle();
        press({ do: "step", by: 1, blocks: true }, { do: "step", by: 1, blocks: true });
        expect(onLine()).toBe("AT: Heg Low");
        resetFilesPanel();
        cardmirror.outlines["cmfile1.Heg"] = [...outlineOf("block: New\ntag: new", "new"), ...HEG];
        await open();
        expect(onLine()).toBe("AT: Heg Low");
    });

    it("goes to the list when the file it was in is gone, and says so", async () => {
        await open();
        press({ do: "step", by: 1 }, { do: "enter" });
        await settle();
        resetFilesPanel();
        delete cardmirror.outlines["cmfile1.Heg"];
        await open();
        expect(toast).toHaveBeenCalledWith(
            "CardMirror can't open that file. It may have been moved or deleted.",
        );
        expect(panel()).toMatchObject({ view: "files", problem: null, file: null });
        expect(panel().files).toHaveLength(3);
    });

    it("asks for the keyboard again when it is already open", async () => {
        await open();
        const before = panel().asked;
        invoke.mockClear();
        await open();
        expect(panel().asked).toBe(before + 1);
        expect(invoke).not.toHaveBeenCalled();
    });
});

describe("the line a file opens on", () => {
    const openHeg = async () => {
        await open();
        press({ do: "step", by: 1 }, { do: "enter" });
        await settle();
    };

    it("goes with the argument beside the cursor the first time", async () => {
        flow.argument = "Decline is not a myth";
        await openHeg();
        expect(onLine()).toBe("Decline is a myth");
    });

    it("is the top when no line does", async () => {
        flow.argument = "Perm do both";
        await openHeg();
        expect(onLine()).toBe("Uniqueness");
    });

    it("shows even when the depth would hide it", async () => {
        await openHeg();
        press({ do: "depth", to: 3 }, { do: "back" });
        await settle();
        cardmirror.outlines["cmfile1.Case"] = outlineOf(
            "block: Solvency\ntag: plan solves warming",
        );
        flow.argument = "Plan never solves warming";
        panel().openFile(file("Case"));
        await settle();
        expect(onLine()).toBe("plan solves warming");
        expect(panel().rows).toHaveLength(2);
    });
});

describe("searching for a file", () => {
    it("waits 120 ms after the last key, and searches once", async () => {
        await open();
        invoke.mockClear();
        for (const text of ["h", "he", "heg"]) {
            panel().setText(text);
            await vi.advanceTimersByTimeAsync(119);
        }
        expect(asked("files")).toEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(asked("files").map(({ query }) => query)).toEqual(["heg"]);
    });

    it("drops an answer that comes back after a newer search", async () => {
        await open();
        const answers: Record<string, (value: unknown) => void> = {};
        cardmirror.files = (query) => new Promise((resolve) => (answers[query] = resolve));
        panel().setText("a");
        await vi.advanceTimersByTimeAsync(120);
        panel().setText("ab");
        await vi.advanceTimersByTimeAsync(120);
        answers.ab({ ok: true, files: [file("AB")] });
        await settle();
        answers.a({ ok: true, files: [file("A")] });
        await settle();
        expect(panel().files.map(({ name }) => name)).toEqual(["AB"]);
    });

    it("opens the file searched for, and not one still listed from before", async () => {
        await open();
        cardmirror.files = (query) => ({ ok: true, files: query ? [file("Heg")] : [file("Case")] });
        panel().setText("heg");
        press({ do: "enter" });
        await settle();
        expect(panel().file?.name).toBe("Heg");
        expect(panel().text).toBe("");
    });

    it("keeps the search for when the file turns out to be the wrong one", async () => {
        await open();
        panel().setText("heg");
        press({ do: "enter" });
        await settle();
        press({ do: "back" });
        await settle();
        expect(panel()).toMatchObject({ view: "files", text: "heg" });
    });
});

describe("in a file", () => {
    const names = () => panel().rows.map(({ index }) => panel().outline!.lines[index].text);
    beforeEach(async () => {
        await open();
        press({ do: "step", by: 1 }, { do: "enter" });
        await settle();
        invoke.mockClear();
    });

    it("filters without a call, on the first line that matches", () => {
        panel().setText("myth");
        expect(names()).toEqual(["Uniqueness", "AT: Heg Low", "Decline is a myth"]);
        expect(onLine()).toBe("Decline is a myth");
        expect(invoke).not.toHaveBeenCalled();
    });

    it("stays on the line it found once the filter is cleared", () => {
        press({ do: "depth", to: 2 });
        panel().setText("myth");
        panel().setText("");
        expect(onLine()).toBe("Decline is a myth");
        expect(names()).toContain("Decline is a myth");
    });

    it("shows the whole file at a depth when one is asked for while filtering", () => {
        panel().setText("myth");
        press({ do: "depth", to: 3 });
        expect(panel().text).toBe("");
        expect(names()).toEqual(["Uniqueness", "Heg High", "AT: Heg Low"]);
        expect(onLine()).toBe("AT: Heg Low");
    });

    it("closes a line, then goes to the one it is under", () => {
        press({ do: "step", by: 1 });
        press({ do: "close" });
        expect(names()).not.toContain("US leads now");
        expect(onLine()).toBe("Heg High");
        press({ do: "close" });
        expect(onLine()).toBe("Uniqueness");
        press({ do: "step", by: 1 }, { do: "open" });
        expect(names()).toContain("US leads now");
    });

    it("puts the line on the flow, and keeps its place", () => {
        press({ do: "step", by: 1 }, { do: "enter" });
        const [lines] = flow.put.mock.calls[0] as unknown as [{ text: string }[]];
        expect(lines.map(({ text }) => text)).toEqual(["Heg High", "US leads now\nSmith 24"]);
        expect(onLine()).toBe("Heg High");
        expect(panel().undoable).toBe(true);
        panel().setText("x");
        expect(panel().undoable).toBe(false);
    });

    it("goes past the cards that came with a block, so Down is on to the next one", () => {
        press({ do: "step", by: 1 }, { do: "enter" }, { do: "step", by: 1 });
        expect(onLine()).toBe("AT: Heg Low");
        press({ do: "step", by: 1 });
        expect(onLine()).toBe("Decline is a myth");
        // Only the step right after it: a block nothing was put down from is read through.
        press({ do: "step", by: -1 }, { do: "enter" }, { do: "step", by: -1 });
        expect(onLine()).toBe("US leads now");
        press({ do: "step", by: 1 }, { do: "enter" }, { do: "step", by: 1 });
        // It was the last block, so there is nothing past it to go to.
        expect(onLine()).toBe("AT: Heg Low");
    });

    it("will not pour a whole file onto the flow, and says why", async () => {
        cardmirror.outlines["cmfile1.Case"] = longOutline(600);
        panel().openFile(file("Case"));
        await settle();
        expect(panel().line).toBe(0);
        press({ do: "enter" });
        expect(flow.put).not.toHaveBeenCalled();
        expect(panel().take(0)).toBeNull();
        expect(toast).toHaveBeenCalledWith(
            "That is 600 lines. Pick a hat or a block in it instead.",
        );
        press({ do: "step", by: 1 }, { do: "enter" });
        expect(flow.put).toHaveBeenCalledTimes(1);
    });

    it("reads a block's cards one by one once there has been typing since", () => {
        press({ do: "step", by: 1 }, { do: "enter" });
        panel().setText("heg");
        panel().setText("");
        panel().selectLine(1);
        press({ do: "step", by: 1 });
        expect(onLine()).toBe("US leads now");
    });

    it("puts nothing down when no line matches", () => {
        panel().setText("zebra");
        press({ do: "enter" });
        expect(flow.put).not.toHaveBeenCalled();
    });

    it("gives the keyboard back to the flow and stays open", () => {
        press({ do: "flow" });
        expect(flow.focus).toHaveBeenCalled();
        expect(panel().open).toBe(true);
    });
});

describe("when there are no files to show", () => {
    it.each([
        [{ hello: { ok: false, error: "no-route" } }, "unsupported"],
        [{ files: () => ({ ok: false, error: "files-disabled" }) }, "files-disabled"],
        [{ files: () => ({ ok: false, error: "no-folders" }) }, "no-folders"],
    ])("says why for %o, and shows them once that changes", async (off, problem) => {
        const working = cardmirror;
        cardmirror = { ...cardmirror, ...off };
        await open();
        expect(panel()).toMatchObject({ problem, files: [] });
        cardmirror = working;
        panel().retry();
        await settle();
        expect(panel().problem).toBeNull();
        expect(panel().files).toHaveLength(3);
    });

    it("asks the usual CardMirror for nothing but hello", async () => {
        cardmirror.hello = { ok: false, error: "no-route" };
        await open();
        expect(invoke.mock.calls.map(([, { route }]) => route)).toEqual(["hello"]);
    });

    it("takes Enter to try again", async () => {
        invoke.mockRejectedValueOnce("timeout");
        await open();
        expect(panel().problem).toBe("no-answer");
        press({ do: "enter" });
        await settle();
        expect(panel().problem).toBeNull();
    });
});

it("does nothing and calls nothing with the integration off", async () => {
    useFlowStore.setState({ cardmirrorEnabled: false });
    await open();
    expect(panel().open).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(invoke).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});

it("leaves no timer behind once it is closed", async () => {
    await open();
    panel().setText("h");
    panel().hide();
    invoke.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(invoke).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
});

it("keeps the width it was dragged to", async () => {
    await open();
    panel().setWidth(900);
    expect(panel().width).toBe(560);
    resetFilesPanel();
    await open();
    expect(panel().width).toBe(560);
});
