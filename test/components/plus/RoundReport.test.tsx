import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

/** The hand-off an AI draft takes, held here so a test can make one arrive. */
const ai = vi.hoisted(() => ({ onDraft: (_text: string): void => {} }));
vi.mock("@/components/plus/AiReportDraft", () => ({
    default: ({ onDraft }: { onDraft: (text: string) => void }) => {
        ai.onDraft = onDraft;
        return null;
    },
}));

import InfoPanel from "@/components/flow/InfoPanel";
import RoundReport from "@/components/plus/RoundReport";
import { TooltipProvider } from "@/components/ui/tooltip";
import { projectDoc } from "@/lib/collab/doc";
import { getReplica } from "@/lib/collab/replica";
import { makeFlowRound, makeFlowSheet, type FlowRound } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

const DRAFT = "1AC - Taiwan\n1NC - Case, Cap K\n2NR - Cap K\n2AR - ";

/** A policy round with an aff case and a kritik the 2NR goes for. */
function flowed(): FlowRound {
    const round = makeFlowRound();
    const aff = makeFlowSheet({ title: "1. Taiwan", group: "aff", order: 0 });
    aff.data = [["war", "no war", null, null, null, null, null]];
    const neg = makeFlowSheet({ title: "1. Cap K", group: "neg", order: 1 });
    neg.data = [["cap bad", "perm", "no perm", null, "cap bad", null]];
    return { ...round, sheets: [round.sheets[0], aff, neg] };
}

const box = () => screen.getByTestId("scout-report") as HTMLTextAreaElement;
const stored = () => useFlowStore.getState().round!.scouting.report;
const panel = () => screen.queryByTestId("report-draft-panel");
const click = (id: string) => userEvent.click(screen.getByTestId(id));

function open(round: FlowRound, report?: string) {
    useFlowStore.getState().loadRound(round);
    if (report !== undefined) useFlowStore.getState().setScouting({ report });
    return render(<RoundReport />);
}

beforeEach(() => {
    toast.success.mockClear();
    toast.error.mockClear();
});

afterEach(() => {
    vi.unstubAllGlobals();
    act(() => useFlowStore.getState().closeRound());
});

describe("writing a report", () => {
    it("stores what is typed, line breaks included", async () => {
        open(makeFlowRound());
        await userEvent.type(box(), "1AC - Taiwan{Enter}1NC - Cap K");
        expect(stored()).toBe("1AC - Taiwan\n1NC - Cap K");
        expect(box()).toHaveValue("1AC - Taiwan\n1NC - Cap K");
    });

    it("shows the format under the event's own speech names", () => {
        open(makeFlowRound({ event: "parli" }));
        expect(box().placeholder).toMatch(/^PM - Taiwan\nLOC - /);
    });

    it("hands a partner the report, and hands them an emptied one too", async () => {
        const round = makeFlowRound();
        open(round);
        const shared = () => projectDoc(getReplica()!, round).scouting.report;
        await userEvent.type(box(), "1AC");
        expect(shared()).toBe("1AC");
        await userEvent.clear(box());
        expect(stored()).toBe("");
        expect(shared()).toBe("");
    });

    it("sits at the bottom of Round Info", () => {
        useFlowStore.getState().loadRound(flowed());
        useFlowStore.getState().setInfoOpen(true);
        render(
            <TooltipProvider>
                <InfoPanel />
            </TooltipProvider>,
        );
        const vote = screen.getByTestId("scout-vote-aff");
        expect(vote.compareDocumentPosition(box())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        act(() => useFlowStore.getState().setInfoOpen(false));
    });
});

describe("a partner writing in the same report", () => {
    const LINES = "1AC - \n1NC - \n2NR - \n2AR - ";

    /** Lands a partner's report the way a session does. */
    const partner = (change: (report: string) => string) =>
        act(() => {
            const { round, applyRemoteRound } = useFlowStore.getState();
            const report = change(round!.scouting.report ?? "");
            applyRemoteRound({ ...round!, scouting: { ...round!.scouting, report } });
        });

    function openAt(offset: number, end = offset) {
        open(makeFlowRound(), LINES);
        act(() => box().focus());
        box().setSelectionRange(offset, end);
    }

    it("does not move the caret from the line it is on", async () => {
        openAt("1AC - ".length);
        for (let i = 0; i < "Taiwan".length; i++) {
            await userEvent.keyboard("Taiwan"[i]);
            partner((report) => report + ("Condo"[i] ?? ""));
        }
        expect(box()).toHaveValue("1AC - Taiwan\n1NC - \n2NR - \n2AR - Condo");
        expect(stored()).toBe(box().value);
    });

    it("moves the caret along with what is written above it", async () => {
        openAt(LINES.length);
        for (let i = 0; i < "Taiwan".length; i++) {
            await userEvent.keyboard("Condos"[i]);
            partner((report) => report.replace(/^1AC - \w*/, (line) => line + "Taiwan"[i]));
        }
        expect(box()).toHaveValue("1AC - Taiwan\n1NC - \n2NR - \n2AR - Condos");
    });

    it("keeps a selection, and the end of it that moves", () => {
        openAt(0);
        box().setSelectionRange(7, 12, "backward");
        partner((report) => `Round 5\n${report}`);
        expect(box().selectionStart).toBe(15);
        expect(box().selectionEnd).toBe(20);
        expect(box().selectionDirection).toBe("backward");
    });

    it("takes two edits that land together", () => {
        openAt("1AC - \n1NC - ".length);
        act(() => {
            for (const report of ["1AC - Taiwan", "1AC - Taiwan\n1NC - ", LINES]) {
                const { round, applyRemoteRound } = useFlowStore.getState();
                applyRemoteRound({ ...round!, scouting: { ...round!.scouting, report } });
            }
            const { round, applyRemoteRound } = useFlowStore.getState();
            const report = LINES.replace("1AC - ", "1AC - Taiwan");
            applyRemoteRound({ ...round!, scouting: { ...round!.scouting, report } });
        });
        expect(box().selectionStart).toBe("1AC - Taiwan\n1NC - ".length);
    });

    it("leaves the caret where the debater is typing alone", async () => {
        openAt(LINES.length);
        await userEvent.type(box(), "Condo", { initialSelectionStart: 6, initialSelectionEnd: 6 });
        expect(box().selectionStart).toBe("1AC - Condo".length);
        expect(stored()).toBe(LINES.replace("1AC - ", "1AC - Condo"));
    });

    it("does not take the focus from another field", () => {
        open(makeFlowRound(), LINES);
        partner((report) => `${report}Condo`);
        expect(box()).toHaveValue(`${LINES}Condo`);
        expect(box()).not.toHaveFocus();
    });
});

describe("copying a report", () => {
    it("copies the report as written", async () => {
        const writeText = vi.fn(async () => {});
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
        open(makeFlowRound(), "1AC - Taiwan\n1NC - Cap K");
        await click("report-copy");
        expect(writeText).toHaveBeenCalledWith("1AC - Taiwan\n1NC - Cap K");
        expect(toast.success).toHaveBeenCalled();
    });

    it("selects the report when the clipboard refuses", async () => {
        const writeText = vi.fn(async () => {
            throw new Error("not allowed");
        });
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
        open(makeFlowRound(), "1AC - Taiwan");
        await click("report-copy");
        expect(toast.error.mock.calls[0]?.[0]).toMatch(/\+C to copy the report/);
        expect(box()).toHaveFocus();
        expect(box().selectionEnd! - box().selectionStart!).toBe("1AC - Taiwan".length);
    });

    it("has nothing to copy while the box is blank", () => {
        open(makeFlowRound(), "  ");
        expect(screen.getByTestId("report-copy")).toBeDisabled();
    });
});

describe("drafting from the flow", () => {
    it("fills an empty box", async () => {
        open(flowed());
        await click("report-draft");
        expect(stored()).toBe(DRAFT);
        expect(panel()).toBeNull();
    });

    it("offers the draft beside a report already written, and leaves the report alone", async () => {
        open(flowed(), "mine");
        await click("report-draft");
        expect(panel()).toHaveTextContent("1NC - Case, Cap K");
        expect(panel()).toHaveFocus();
        expect(stored()).toBe("mine");
    });

    it("replaces the report when told to", async () => {
        open(flowed(), "mine");
        await click("report-draft");
        await click("report-draft-replace");
        expect(stored()).toBe(DRAFT);
        expect(panel()).toBeNull();
        expect(box()).toHaveFocus();
    });

    it("keeps the report when told not to", async () => {
        open(flowed(), "mine");
        await click("report-draft");
        await click("report-draft-cancel");
        expect(stored()).toBe("mine");
        expect(panel()).toBeNull();
        expect(box()).toHaveFocus();
    });

    it("answers the draft with Escape, and not Round Info", async () => {
        useFlowStore.getState().loadRound(flowed());
        useFlowStore.getState().setScouting({ report: "mine" });
        useFlowStore.getState().setInfoOpen(true);
        render(
            <TooltipProvider>
                <InfoPanel />
            </TooltipProvider>,
        );
        await click("report-draft");
        await userEvent.keyboard("{Escape}");
        expect(panel()).toBeNull();
        expect(useFlowStore.getState().infoOpen).toBe(true);
        await userEvent.keyboard("{Escape}");
        expect(useFlowStore.getState().infoOpen).toBe(false);
    });

    it("says so when the report already matches", async () => {
        open(flowed(), DRAFT);
        await click("report-draft");
        expect(panel()).toBeNull();
        expect(screen.getByRole("status")).toHaveTextContent("already says this");
    });

    it("says so when the flow is empty, and writes nothing", async () => {
        open(makeFlowRound({ event: "pf", firstSide: "neg" }));
        await click("report-draft");
        expect(screen.getByRole("status")).toHaveTextContent(
            "There is no text in the NC, AC, NF or AF yet.",
        );
        expect(stored()).toBeUndefined();
    });

    it("says so when the sheets have no titles", async () => {
        const round = flowed();
        round.sheets[2].data = [];
        round.sheets[1] = { ...round.sheets[1], title: "1.", data: [["war"]] };
        open(round, "mine");
        await click("report-draft");
        expect(screen.getByRole("status")).toHaveTextContent("no titles");
        expect(stored()).toBe("mine");
    });

    it("says how many sheets it left out, until the report is edited", async () => {
        const round = flowed();
        round.sheets[2] = { ...round.sheets[2], title: "1." };
        open(round);
        await click("report-draft");
        expect(screen.getByRole("status")).toHaveTextContent("Left out 1 sheet with no title.");
        await userEvent.type(box(), "x");
        expect(screen.queryByRole("status")).toBeNull();
    });
});

describe("a draft from AI", () => {
    it("waits to be taken, over an empty box as well", async () => {
        open(flowed());
        act(() => ai.onDraft("1AC - Taiwan"));
        expect(stored()).toBeUndefined();
        expect(panel()).toHaveTextContent("Use this draft as your report?");
        expect(panel()).toHaveTextContent("1AC - Taiwan");
        expect(screen.getByTestId("report-draft-replace")).toHaveTextContent(/^Use$/);
        await click("report-draft-replace");
        expect(stored()).toBe("1AC - Taiwan");
        expect(box()).toHaveFocus();

        act(() => ai.onDraft("1AC - Semiconductors"));
        expect(stored()).toBe("1AC - Taiwan");
        expect(panel()).toHaveTextContent("Replace your report with this draft?");
        expect(screen.getByTestId("report-draft-replace")).toHaveTextContent(/^Replace$/);
    });

    it("leaves the box empty when it is turned down", async () => {
        open(flowed());
        act(() => ai.onDraft("1AC - Taiwan"));
        await click("report-draft-cancel");
        expect(panel()).toBeNull();
        expect(stored()).toBeUndefined();
    });

    it("asks about replacing once there is a report to replace", async () => {
        open(flowed());
        act(() => ai.onDraft("1AC - Taiwan"));
        await userEvent.type(box(), "mine");
        expect(panel()).toHaveTextContent("Replace your report with this draft?");
        expect(stored()).toBe("mine");
    });

    it("ignores an empty draft", () => {
        open(flowed());
        act(() => ai.onDraft("  \n"));
        expect(stored()).toBeUndefined();
    });

    it("reads the report as it is when the draft arrives, and leaves the caret there", async () => {
        open(flowed());
        const { onDraft } = ai;
        await userEvent.type(box(), "mine");
        act(() => onDraft("1AC - Taiwan"));
        expect(stored()).toBe("mine");
        expect(panel()).toHaveTextContent("1AC - Taiwan");
        expect(box()).toHaveFocus();
    });

    it("never lands in a round opened since", () => {
        open(flowed());
        const { onDraft } = ai;
        act(() => useFlowStore.getState().loadRound(makeFlowRound()));
        act(() => onDraft("1AC - Taiwan"));
        expect(stored()).toBeUndefined();
    });
});
