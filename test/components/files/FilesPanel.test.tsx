import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, flow } = vi.hoisted(() => ({
    invoke: vi.fn(),
    flow: { put: vi.fn(() => true), run: vi.fn(), focus: vi.fn() },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/lib/files/atCursor", () => ({
    argumentAtCursor: () => "",
    pageTitle: () => "",
    putAtCursor: flow.put,
}));
vi.mock("@/lib/grid/hotInstance", async (load) => ({
    ...(await load<typeof import("@/lib/grid/hotInstance")>()),
    focusActiveHot: flow.focus,
}));
vi.mock("@/lib/commands/commands", () => ({ executeCommand: flow.run }));

import FilesPanel from "@/components/files/FilesPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { OutlineLine } from "@/lib/bridge/live";
import { heldText, letGo } from "@/lib/grid/pieceInHand";
import { runNativeEditActionForChord } from "@/lib/keymap/nativeEdit";
import { isMacPlatform } from "@/lib/platform";
import { useCollabStore } from "@/lib/store/useCollabStore";
import { resetFilesPanel, useFilesPanel } from "@/lib/store/useFilesPanel";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { transfer } from "../../support/dragging";
import { longOutline, outlineOf } from "../../support/outline";

const LINES = outlineOf(`
    pocket: Deterrence DA
    hat: Links
    block: Link---Signaling
    tag: Arms sales signal resolve | Smith 24
    analytic: Extend this
`);

const FILE = { file: "f", name: "Deterrence DA", folder: "Neg", modified: 0, pinned: true };
let outline: OutlineLine[];
let files: unknown;

const box = () => screen.getByTestId("files-box");
const rows = () => screen.queryAllByTestId(/^files-row-/);
const key = (name: string, held = {}) =>
    act(async () => void fireEvent.keyDown(box(), { key: name, code: name, ...held }));
const settle = () =>
    act(async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve();
        await new Promise((done) => setTimeout(done));
    });

async function mount({ inFile = true } = {}) {
    act(() => useFilesPanel.getState().show());
    render(
        <TooltipProvider>
            <FilesPanel />
        </TooltipProvider>,
    );
    await settle();
    if (!inFile) return;
    await key("Enter");
    await settle();
}

beforeAll(async () => void (await import("@tauri-apps/api/core")));

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetFilesPanel();
    outline = LINES;
    files = { ok: true, files: [FILE, { ...FILE, file: "g", name: "Heg", pinned: false }] };
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    useFlowStore.setState({ cardmirrorEnabled: true });
    invoke.mockImplementation(async (_, { route }) => {
        if (route === "hello") return { ok: true, live: 1, features: ["files"] };
        return route === "files" ? files : { ok: true, lines: outline };
    });
});

afterEach(() => {
    act(() => {
        letGo();
        useCollabStore.getState().reset();
    });
    resetFilesPanel();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("what a screen reader is told", () => {
    it("is what each line is, then what it says", async () => {
        await mount();
        expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual([
            "Pocket, Deterrence DA",
            "Hat, Links",
            "Block, Link---Signaling",
            "Card, Arms sales signal resolve, Smith 24",
            "Analytic, Extend this",
        ]);
        expect(screen.getByRole("treeitem", { name: "Block, Link---Signaling" })).toHaveAttribute(
            "aria-expanded",
            "true",
        );
    });

    it("follows the selection, with the keyboard still in the box", async () => {
        await mount();
        await key("ArrowDown");
        await key("ArrowDown");
        expect(box()).toHaveFocus();
        const on = document.getElementById(box().getAttribute("aria-activedescendant")!);
        expect(on).toHaveAttribute("aria-label", "Block, Link---Signaling");
        expect(on).toHaveAttribute("aria-selected", "true");
    });

    it("has where a file is, and whether it is pinned", async () => {
        await mount({ inFile: false });
        expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual([
            "Deterrence DA, Neg, Pinned",
            "Heg, Neg",
        ]);
    });
});

it("tags every line, in the colors the flow uses", async () => {
    await mount();
    const tags = rows().map((row) => row.querySelector("[class*=flow-kind-]")!);
    expect(tags.map((tag) => tag.textContent)).toEqual(["POC", "HAT", "BLK", "CARD", "ANL"]);
    expect(tags.map((tag) => /flow-kind-(\w+)/.exec(tag.className)![1])).toEqual([
        "pocket",
        "hat",
        "block",
        "card",
        "analytic",
    ]);
});

it("draws only the rows in view of 5,000, down to the last", async () => {
    outline = longOutline(5000);
    await mount();
    expect(rows().length).toBeLessThan(80);
    const list = screen.getByTestId("files-list");
    act(() => {
        list.scrollTop = 5000 * 26;
        fireEvent.scroll(list);
    });
    expect(rows().at(-1)).toHaveAttribute("aria-posinset", "5000");
    expect(rows().length).toBeLessThan(80);
});

describe("the pointer", () => {
    it("selects a line with one click, and puts nothing on the flow", async () => {
        await mount();
        fireEvent.click(rows()[3]);
        expect(rows()[3]).toHaveAttribute("aria-selected", "true");
        expect(flow.put).not.toHaveBeenCalled();
        expect(box()).toHaveFocus();
    });

    it("opens and closes a line by its arrow", async () => {
        await mount();
        fireEvent.click(rows()[2].querySelector("[data-toggle]")!);
        expect(rows()).toHaveLength(3);
        expect(rows()[2]).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(rows()[2].querySelector("[data-toggle]")!);
        expect(rows()).toHaveLength(5);
    });

    it("drags a block with its cards", async () => {
        await mount();
        const list = screen.getByTestId("files-list");
        expect(list.draggable).toBeFalsy();
        fireEvent.mouseDown(rows()[2], { button: 0 });
        expect(list.draggable).toBe(true);
        const dt = transfer();
        fireEvent.dragStart(list, { dataTransfer: dt });
        expect(dt.types).toEqual(["application/x-ebb-piece"]);
        expect(heldText()).toEqual({ text: "Link---Signaling", more: 2 });
        fireEvent.dragEnd(list);
        expect(heldText()).toBeNull();
        expect(list.draggable).toBe(false);
    });

    it("drags nothing once a press is over, or for a partner only viewing", async () => {
        await mount();
        const list = screen.getByTestId("files-list");
        fireEvent.mouseDown(rows()[2], { button: 0 });
        fireEvent.mouseUp(document.body);
        expect(list.draggable).toBe(false);
        act(() => useCollabStore.setState({ selfRole: "viewer" }));
        fireEvent.mouseDown(rows()[2], { button: 0 });
        expect(list.draggable).toBe(false);
    });

    it("sets the width by the edge, within its bounds", async () => {
        await mount();
        const edge = screen.getByTestId("files-edge");
        fireEvent.keyDown(edge, { key: "ArrowLeft" });
        expect(screen.getByTestId("files-panel").style.width).toBe("370px");
        fireEvent.pointerDown(edge, { button: 0, pointerId: 1, clientX: 1000 });
        fireEvent.pointerMove(edge, { pointerId: 1, clientX: 100 });
        fireEvent.pointerUp(edge, { pointerId: 1, clientX: 100 });
        expect(edge).toHaveAttribute("aria-valuenow", "560");
    });
});

describe("undo in the box", () => {
    const mod = isMacPlatform() ? { metaKey: true } : { ctrlKey: true };
    const chord = isMacPlatform() ? "Meta+z" : "Ctrl+z";

    it("is the flow's right after a line went there, from the menu too", async () => {
        await mount();
        await key("Enter");
        expect(flow.put).toHaveBeenCalled();
        await key("z", mod);
        expect(flow.run).toHaveBeenCalledWith("edit.undo");
        expect(runNativeEditActionForChord(chord, box())).toBe(false);
    });

    it("is the typing's otherwise", async () => {
        await mount();
        await key("Enter");
        fireEvent.change(box(), { target: { value: "x" } });
        await key("z", mod);
        expect(flow.run).not.toHaveBeenCalled();
        document.execCommand = vi.fn();
        expect(runNativeEditActionForChord(chord, box())).toBe(true);
    });
});

describe("when it has nothing to list", () => {
    it.each([
        ["files-disabled", "Allow file search for other apps in CardMirror's settings."],
        ["no-folders", "Add a search folder in CardMirror's settings."],
    ])("says why for %s, and looks again on the way back", async (error, text) => {
        const working = files;
        files = { ok: false, error };
        await mount({ inFile: false });
        expect(screen.getByRole("status")).toHaveTextContent(text);
        expect(box()).not.toHaveAttribute("aria-activedescendant");
        files = working;
        act(() => void window.dispatchEvent(new Event("focus")));
        await settle();
        expect(rows()).toHaveLength(2);
    });

    it("says when no line or no file matches", async () => {
        await mount();
        fireEvent.change(box(), { target: { value: "zebra" } });
        expect(screen.getByRole("status")).toHaveTextContent("No lines match");
    });
});
