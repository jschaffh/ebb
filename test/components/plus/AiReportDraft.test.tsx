import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AiReportDraft from "@/components/plus/AiReportDraft";
import { makeFlowRound } from "@/lib/model/flow";
import { MAX_FLOW_CHARS } from "@/lib/plus/ai/report";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { heldAnswer, offDesktop, onDesktop } from "./aiDesktop";

const onDraft = vi.fn();
const ANSWER = {
    speeches: [
        { speech: "1NC", arguments: ["Conditions CP", "Case"] },
        { speech: "1AC", arguments: ["Taiwan"] },
    ],
};

/** A round with one sheet, holding these rows. */
function load(rows: (string | null)[][]) {
    const round = makeFlowRound();
    round.sheets = round.sheets.map((s) => (s.kind === "cx" ? s : { ...s, data: rows }));
    useFlowStore.getState().loadRound(round);
}

const press = () => userEvent.click(screen.getByTestId("ai-report-draft"));

beforeEach(() => {
    onDraft.mockReset();
    load([["taiwan", "conditions"]]);
});

afterEach(offDesktop);

describe("the draft button", () => {
    it("shows on the desktop with AI on, and nowhere else", () => {
        onDesktop();
        const { unmount } = render(<AiReportDraft onDraft={onDraft} />);
        expect(screen.getByTestId("ai-report")).toHaveTextContent("Experimental");
        expect(screen.getByTestId("ai-report")).toHaveTextContent(
            "Sends this whole flow to Anthropic, including anything a partner typed.",
        );
        unmount();

        useFlowStore.getState().setPlus({ aiEnabled: false });
        expect(render(<AiReportDraft onDraft={onDraft} />).container.firstChild).toBeNull();
        offDesktop();
        useFlowStore.getState().setPlus({ aiEnabled: true });
        expect(render(<AiReportDraft onDraft={onDraft} />).container.firstChild).toBeNull();
    });

    it("hands over a draft in the debater's format", async () => {
        const port = onDesktop(ANSWER);
        render(<AiReportDraft onDraft={onDraft} />);
        await press();
        await waitFor(() => expect(onDraft).toHaveBeenCalledTimes(1));
        expect(onDraft).toHaveBeenCalledWith(
            "1AC - Taiwan\n1NC - Conditions CP, Case\n2NR - \n2AR - ",
        );
        expect(port.calls[0].question).not.toHaveProperty("cut");
        expect(screen.queryByTestId("ai-report-cut")).toBeNull();
    });

    it("sends nothing about an empty flow", async () => {
        const port = onDesktop(ANSWER);
        load([]);
        render(<AiReportDraft onDraft={onDraft} />);
        await press();
        expect(screen.getByRole("alert")).toHaveTextContent(
            "There is no text in the 1AC, 1NC, 2NR or 2AR yet.",
        );
        expect(port.calls).toEqual([]);
    });

    it("says when the flow was too long to send whole", async () => {
        onDesktop(ANSWER);
        const long = "x".repeat(MAX_FLOW_CHARS);
        load([["taiwan", "conditions"], [long]]);
        render(<AiReportDraft onDraft={onDraft} />);
        await press();
        expect(await screen.findByTestId("ai-report-cut")).toHaveTextContent("shortened");
        expect(onDraft).toHaveBeenCalled();
    });

    it("explains a failure and hands over nothing", async () => {
        const port = onDesktop();
        port.answer = { ok: false, code: "refused" };
        render(<AiReportDraft onDraft={onDraft} />);
        await press();
        expect(await screen.findByRole("alert")).toHaveTextContent("declined to answer");
        // An answer about no speech in the round is no draft either.
        port.answer = { ok: true, value: { speeches: [{ speech: "9AR", arguments: ["x"] }] } };
        await press();
        await waitFor(() =>
            expect(screen.getByRole("alert")).toHaveTextContent("could not be read"),
        );
        expect(onDraft).not.toHaveBeenCalled();
    });

    it("drops a draft of the round that was open before", async () => {
        const release = heldAnswer(onDesktop(), ANSWER);
        render(<AiReportDraft onDraft={onDraft} />);
        await press();
        load([["another", "round"]]);
        await waitFor(() => expect(screen.getByTestId("ai-report-draft")).toBeEnabled());
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(onDraft).not.toHaveBeenCalled();
    });

    it("drops a draft that comes back to a box that is gone", async () => {
        const release = heldAnswer(onDesktop(), ANSWER);
        const { unmount } = render(<AiReportDraft onDraft={onDraft} />);
        await press();
        expect(screen.getByTestId("ai-report-draft")).toBeDisabled();
        unmount();
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(onDraft).not.toHaveBeenCalled();
    });
});
