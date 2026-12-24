import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import KeybindingsCheatsheet from "@/components/palette/KeybindingsCheatsheet";
import { useFlowStore } from "@/lib/store/useFlowStore";

afterEach(() => useFlowStore.setState({ cheatsheetOpen: false, argNumbering: "typed" }));

describe("KeybindingsCheatsheet", () => {
    it("lists the number keys only while numbers are drawn", () => {
        useFlowStore.setState({ cheatsheetOpen: true });
        const { unmount } = render(<KeybindingsCheatsheet />);
        expect(screen.getByText("Insert argument number")).toBeInTheDocument();
        expect(screen.queryByText("Set argument number 1-9")).not.toBeInTheDocument();
        unmount();

        useFlowStore.setState({ argNumbering: "automatic" });
        render(<KeybindingsCheatsheet />);
        const row = screen.getByText("Set argument number 1-9").parentElement!;
        expect(row).toHaveTextContent("Alt-1-9");
        expect(screen.getByText("Raise argument number").parentElement).toHaveTextContent("Alt-.");
        expect(screen.getByText("Next line of this answer")).toBeInTheDocument();
    });

    it("lists the file panel and its keys only in the desktop app", () => {
        const desktop = window as unknown as Record<string, unknown>;
        useFlowStore.setState({ cheatsheetOpen: true });
        const { unmount } = render(<KeybindingsCheatsheet />);
        expect(screen.queryByText("Show files")).not.toBeInTheDocument();
        expect(screen.queryByText("File panel (fixed)")).not.toBeInTheDocument();
        unmount();

        desktop.__TAURI_INTERNALS__ = {};
        render(<KeybindingsCheatsheet />);
        expect(screen.getByText("Show files").parentElement).toHaveTextContent(/(Cmd|Ctrl)-f/);
        expect(screen.getByText("File panel (fixed)")).toBeInTheDocument();
        delete desktop.__TAURI_INTERNALS__;
    });
});
