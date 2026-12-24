import { invoke } from "@tauri-apps/api/core";
import Handsontable from "handsontable/base";
import { registerAllModules } from "handsontable/registry";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runExtend, executeCommand, hasNumber, syncedSource, joinable, isOnHeader } = vi.hoisted(
    () => ({
        runExtend: vi.fn(),
        executeCommand: vi.fn(),
        hasNumber: vi.fn(() => false),
        syncedSource: vi.fn((): string | null => null),
        joinable: vi.fn((): { is: "answer" | "argument"; joined: boolean } | null => null),
        isOnHeader: vi.fn(() => false),
    }),
);

vi.mock("@/lib/commands/commands", () => ({ runExtend, executeCommand }));
vi.mock("@/lib/commands/speechCommands", () => ({ hasNumber }));
vi.mock("@/lib/commands/numberCommands", () => ({ joinable, isOnHeader }));
vi.mock("@/lib/speech/speechSession", () => ({ syncedSource, isSynced: () => false }));

import { FLOW_CONTEXT_MENU } from "@/lib/grid/contextMenu";
import type { CellSource } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("sonner", () => ({ toast: vi.fn() }));

registerAllModules();

const invoked = vi.mocked(invoke);

const SRC: CellSource = {
    app: "cardmirror",
    token: "cmsrc1abc",
    key: "doc1|perm solves",
    title: "AT - Cap K",
};

/**
 * Driven against a real grid and the real ContextMenu plugin, because what is
 * under test is which items Handsontable's own hidden-item filter keeps.
 */
describe("flow context menu", () => {
    let hot: Handsontable;

    beforeEach(() => {
        runExtend.mockReset();
        executeCommand.mockReset();
        hasNumber.mockReturnValue(false);
        syncedSource.mockReturnValue(null);
        joinable.mockReturnValue(null);
        isOnHeader.mockReturnValue(false);

        invoked.mockReset();
        invoked.mockResolvedValue({ ok: true });
        (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
        useFlowStore.setState({ cardmirrorEnabled: true });
        const el = document.createElement("div");
        document.body.appendChild(el);
        hot = new Handsontable(el, {
            data: [
                ["Perm solves", "b"],
                ["c", "d"],
            ],
            contextMenu: FLOW_CONTEXT_MENU as unknown as string[],
            licenseKey: "non-commercial-and-evaluation",
        });
        hot.setCellMeta(0, 0, "source", SRC);
    });

    afterEach(() => {
        hot.destroy();
        delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    });

    /** The item labels the menu actually renders, after hidden items are dropped. */
    function openOver(row: number, col: number): string[] {
        const plugin = hot.getPlugin("contextMenu");
        plugin.close();
        hot.selectCell(row, col);
        plugin.open({ top: 0, left: 0 });
        return Array.from(
            document.querySelectorAll<HTMLElement>(".htContextMenu .htCore td"),
            (td) => td.textContent ?? "",
        );
    }

    it("offers the jump on a cell a document sent in", () => {
        expect(openOver(0, 0)).toContain("Jump to source");
    });

    it("leaves the jump and its separator out on a cell typed here", () => {
        const items = openOver(1, 1);
        expect(items).not.toContain("Jump to source");
        expect(items.at(-1)).toBe("Make this a block header");
    });

    it("leaves the jump out on a line from a file, which no document has yet", () => {
        hot.setCellMeta(1, 0, "source", { ...SRC, token: "", ref: "cmref1.a" });
        expect(openOver(1, 0)).not.toContain("Jump to source");
    });

    it("drops the jump while the integration is switched off", () => {
        useFlowStore.setState({ cardmirrorEnabled: false });
        expect(openOver(0, 0)).not.toContain("Jump to source");
    });

    it("jumps to a cell's line in a synced doc before where it first came from", async () => {
        syncedSource.mockReturnValue("cmsrc1.synced");
        expect(openOver(1, 1)).toContain("Jump to source");
        hot.selectCell(0, 0);
        hot.getPlugin("contextMenu").executeCommand("jump_to_source");
        await vi.waitFor(() =>
            expect(invoked).toHaveBeenCalledWith("cardmirror_jump", { source: "cmsrc1.synced" }),
        );
        expect(invoked).toHaveBeenCalledTimes(1);
    });

    it("offers the text after a number where there is one", () => {
        hasNumber.mockReturnValue(true);
        expect(openOver(0, 0)).toContain("Change the text after this number");
        hot.getPlugin("contextMenu").executeCommand("number_mark");
        expect(executeCommand).toHaveBeenCalledWith("number.mark");
    });

    it.each([
        ["where there is none", () => {}],
        [
            "with the integration off",
            () => {
                hasNumber.mockReturnValue(true);
                useFlowStore.setState({ cardmirrorEnabled: false });
            },
        ],
    ])("leaves the text after a number out %s", (_, set) => {
        set();
        expect(openOver(0, 0)).not.toContain("Change the text after this number");
    });

    it.each([
        ["answer", false, "Same number as above"],
        ["answer", true, "Give it a number of its own"],
        ["argument", false, "Part of the argument above"],
        ["argument", true, "Count as its own argument"],
    ] as const)("offers to join an %s (joined: %s) as '%s'", (is, joined, name) => {
        expect(openOver(0, 0)).not.toContain(name);
        joinable.mockReturnValue({ is, joined });
        expect(openOver(0, 0)).toContain(name);
        hot.getPlugin("contextMenu").executeCommand("same_number");
        expect(executeCommand).toHaveBeenCalledWith("number.same");
    });

    it("offers a header where there is none, and to take one off", () => {
        expect(openOver(0, 0)).toContain("Make this a block header");
        isOnHeader.mockReturnValue(true);
        expect(openOver(0, 0)).toContain("Not a block header");
        hot.getPlugin("contextMenu").executeCommand("block_header");
        expect(executeCommand).toHaveBeenCalledWith("format.toggleHeader");
    });

    it("offers Extend for the selected flow cell", () => {
        expect(openOver(1, 1)).toContain("Extend to next speech");
    });

    it("hands Extend the grid that opened the menu", () => {
        hot.selectCell(0, 0);
        hot.getPlugin("contextMenu").executeCommand("extend_to_next_speech");
        expect(runExtend).toHaveBeenCalledWith(hot);
    });

    it("hands the cell's own token to the host", async () => {
        hot.selectCell(0, 0);
        hot.getPlugin("contextMenu").executeCommand("jump_to_source");
        await vi.waitFor(() =>
            expect(invoked).toHaveBeenCalledWith("cardmirror_jump", { source: SRC.token }),
        );
    });
});
