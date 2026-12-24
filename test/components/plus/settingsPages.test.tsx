import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/update/adapter", async (importActual) => ({
    ...(await importActual<typeof import("@/lib/update/adapter")>()),
    isDesktop: () => true,
}));

/** Settings as the desktop builds it, with the update channel open or shut. */
async function openSettings(updates: "on" | "off") {
    vi.stubEnv("NEXT_PUBLIC_EBB_PLUS_UPDATES", updates);
    // The pages on offer are settled when the module loads.
    vi.resetModules();
    const { TooltipProvider } = await import("@/components/ui/tooltip");
    const { default: SettingsPanel } = await import("@/components/settings/SettingsPanel");
    const { useFlowStore } = await import("@/lib/store/useFlowStore");
    useFlowStore.setState({ settingsOpen: true });
    render(
        <TooltipProvider>
            <SettingsPanel />
        </TooltipProvider>,
    );
}

describe("the pages ebb+ adds to Settings", () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => vi.unstubAllEnvs());

    it("opens the shorthand list and the AI page", async () => {
        await openSettings("off");
        await userEvent.click(screen.getByTestId("settings-nav-abbreviations"));
        expect(screen.getByDisplayValue("Turn:")).toBeInTheDocument();
        await userEvent.click(screen.getByTestId("settings-nav-ai"));
        expect(screen.getByText("AI features")).toBeInTheDocument();
    });

    it("offers updates only once there is a channel to take them from", async () => {
        await openSettings("off");
        expect(screen.queryByTestId("settings-nav-updates")).not.toBeInTheDocument();
        await openSettings("on");
        expect(screen.getByTestId("settings-nav-updates")).toBeInTheDocument();
    });
});
