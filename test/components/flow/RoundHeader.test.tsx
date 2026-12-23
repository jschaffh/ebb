/**
 * RoundHeader component tests.
 *
 * Uses the real Zustand store. Resets state between tests for isolation.
 */

import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, it, expect, beforeEach, vi } from "vitest";

import RoundHeader from "@/components/flow/RoundHeader";
import { TooltipProvider } from "@/components/ui/tooltip";
import { executeCommand } from "@/lib/commands/commands";
import { makeFlowRound } from "@/lib/model/flow";
import { resetFilesPanel, useFilesPanel } from "@/lib/store/useFilesPanel";
import { useFlowStore } from "@/lib/store/useFlowStore";

// Mock next/link used by the header's back-to-flows link
vi.mock("next/link", () => ({
    default: ({
        href,
        children,
        ...props
    }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
}));

// Mock the exporter the header reaches for.
vi.mock("@/lib/export/xlsx", () => ({
    saveXlsx: vi.fn().mockResolvedValue(undefined),
}));

function setupRound() {
    useFlowStore.getState().loadRound(makeFlowRound());
}

function renderRoundHeader() {
    return render(
        <TooltipProvider>
            <RoundHeader />
        </TooltipProvider>,
    );
}

describe("RoundHeader", () => {
    beforeEach(() => {
        useFlowStore.setState({
            round: null,
            activeSheetId: null,
            quickSwitcherOpen: false,
            settingsOpen: false,
        });
    });

    it('renders "Aff vs Neg" fallback with empty scouting', () => {
        setupRound();
        renderRoundHeader();
        expect(screen.getByText("Aff vs Neg")).toBeInTheDocument();
    });

    it("shows the file name while neither team is entered", () => {
        useFlowStore.getState().loadRound(makeFlowRound(), { docPath: "/flows/Glenbrooks R3.ebb" });
        renderRoundHeader();
        expect(screen.getByText("Glenbrooks R3")).toBeInTheDocument();
    });

    it("switches from the file name to team codes once a team is entered", () => {
        useFlowStore.getState().loadRound(makeFlowRound(), { docPath: "/flows/Glenbrooks R3.ebb" });
        useFlowStore.getState().setScouting({ affSchool: "Alpha" });
        renderRoundHeader();
        expect(screen.queryByText("Glenbrooks R3")).toBeNull();
        expect(screen.getByText(/vs Neg$/)).toBeInTheDocument();
    });

    it("renders team codes from scouting in aff-vs-neg order", () => {
        setupRound();
        useFlowStore.getState().setScouting({
            affSchool: "Alpha",
            aff: {
                first: { first: "T", last: "A" },
                second: { first: "", last: "" },
            },
            negSchool: "Beta",
            neg: {
                first: { first: "T", last: "B" },
                second: { first: "", last: "" },
            },
        });
        renderRoundHeader();
        expect(screen.getByText("Alpha TA vs Beta TB")).toBeInTheDocument();
    });

    it("renders the back link and export menu, but no import button", () => {
        setupRound();
        renderRoundHeader();
        expect(screen.getByTestId("back-to-flows")).toBeInTheDocument();
        expect(screen.getByTestId("export-btn")).toBeInTheDocument();
        expect(screen.queryByTestId("import-btn")).not.toBeInTheDocument();
        expect(screen.queryByTestId("new-round-btn")).not.toBeInTheDocument();
        expect(screen.queryByTestId("print-btn")).not.toBeInTheDocument();
    });

    it("opens settings when the settings button is clicked", async () => {
        setupRound();
        renderRoundHeader();
        const btn = screen.getByTestId("settings-btn");
        await userEvent.click(btn);
        expect(useFlowStore.getState().settingsOpen).toBe(true);
    });

    it("shows team codes from scouting", () => {
        setupRound();
        useFlowStore.getState().setScouting({
            affSchool: "Westwood",
            aff: {
                first: { first: "Al", last: "Smith" },
                second: { first: "Bo", last: "Jones" },
            },
        });
        renderRoundHeader();
        expect(screen.getByTestId("round-header").textContent).toContain("Westwood JS");
    });

    describe("the Files button", () => {
        const invoke = vi.fn(async () => ({ ok: false, error: "files-disabled" }));
        const desktop = window as unknown as Record<string, unknown>;
        beforeEach(() => {
            invoke.mockClear();
            desktop.__TAURI_INTERNALS__ = { invoke };
            useFlowStore.setState({ cardmirrorEnabled: true, workspaceView: "flow" });
        });
        afterEach(async () => {
            // What a test asked for goes out a moment later, and not into the next.
            await new Promise((done) => setTimeout(done, 20));
            resetFilesPanel();
            delete desktop.__TAURI_INTERNALS__;
            useFlowStore.setState({ cardmirrorEnabled: true, workspaceView: "flow" });
        });

        it("opens the panel, and closes it again", () => {
            setupRound();
            renderRoundHeader();
            const button = screen.getByTestId("files-btn");
            fireEvent.click(button);
            expect(useFilesPanel.getState().open).toBe(true);
            expect(button).toHaveAttribute("aria-pressed", "true");
            fireEvent.click(button);
            expect(useFilesPanel.getState().open).toBe(false);
        });

        it("goes back to the flow from the decision view, where there is no panel", () => {
            setupRound();
            useFlowStore.setState({ workspaceView: "decision" });
            renderRoundHeader();
            fireEvent.click(screen.getByTestId("files-btn"));
            expect(useFlowStore.getState().workspaceView).toBe("flow");
            expect(useFilesPanel.getState().open).toBe(true);
        });

        it("is not there with the integration off, and neither is the command", async () => {
            setupRound();
            useFlowStore.setState({ cardmirrorEnabled: false });
            renderRoundHeader();
            expect(screen.queryByTestId("files-btn")).toBeNull();
            executeCommand("panel.files");
            await new Promise((done) => setTimeout(done, 20));
            expect(useFilesPanel.getState().open).toBe(false);
            expect(invoke.mock.calls).toEqual([]);
        });

        it("is not there outside the desktop app", () => {
            delete desktop.__TAURI_INTERNALS__;
            setupRound();
            renderRoundHeader();
            expect(screen.queryByTestId("files-btn")).toBeNull();
        });
    });

    it("opens the guide when the Guide button is clicked", () => {
        setupRound();
        renderRoundHeader();
        fireEvent.click(screen.getByTestId("guide-btn"));
        expect(useFlowStore.getState().cheatsheetOpen).toBe(true);
    });
});
