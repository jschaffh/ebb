"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/clipboard";
import { isTextEntryFocus } from "@/lib/keymap/intercept";
import type { FlowRound } from "@/lib/model/flow";
import { isMacPlatform } from "@/lib/platform";
import { draftReport, reportPlaceholder, reportSpeechList } from "@/lib/plus/roundReport";
import { useFlowStore } from "@/lib/store/useFlowStore";

import AiReportDraft from "./AiReportDraft";
import { useHeldCaret } from "./useHeldCaret";

/** The round report box at the bottom of Round Info. */
export default function RoundReport() {
    const round = useFlowStore((s) => s.round);
    if (!round) return null;
    // Keyed, so a draft of one round is never offered over another's report.
    return <ReportBox key={round.id} round={round} />;
}

const reportIn = (state: ReturnType<typeof useFlowStore.getState>) =>
    state.round?.scouting.report ?? "";

interface Offer {
    /** What to say beside the draft. */
    about?: string | null;
    byAi?: boolean;
}

function ReportBox({ round }: { round: FlowRound }) {
    const setScouting = useFlowStore((s) => s.setScouting);
    const box = useRef<HTMLTextAreaElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    /**
     * A draft waiting on a yes, because the box already holds a report or
     * because AI wrote it. An object, so asking for the same draft again brings
     * it back into view.
     */
    const [draft, setDraft] = useState<{ text: string } | null>(null);
    const [note, setNote] = useState<string | null>(null);
    useHeldCaret(box, reportIn);

    const roundId = round.id;
    const report = round.scouting.report ?? "";
    const written = report.trim() !== "";

    // Escape and Tab should answer the draft, but one that lands while the
    // debater is typing does not take the caret.
    useEffect(() => {
        if (draft !== null && !isTextEntryFocus(document.activeElement)) panel.current?.focus();
    }, [draft]);

    /**
     * Emptied, the box stores "" rather than dropping the field: a shared round
     * sends nothing for a field with no value, and the partner's copy would
     * keep the old report.
     */
    function write(text: string) {
        setScouting({ report: text });
    }

    /**
     * Takes a draft into the box, or holds it when that would replace a report.
     * Reads the store because a draft can come back long after it was asked for.
     *
     * What AI wrote is always held. It is a proposal, a partner may have typed
     * what it was made from, and the box goes to them and into the file.
     */
    function offer(text: string, { about = null, byAi = false }: Offer = {}) {
        const current = useFlowStore.getState().round;
        if (current?.id !== roundId || !text.trim()) return;
        const already = current.scouting.report?.trim();
        if (already === text.trim()) {
            setDraft(null);
            setNote("The report already says this.");
            return;
        }
        setNote(about);
        if (already || byAi) {
            setDraft({ text });
        } else {
            write(text);
            setDraft(null);
        }
    }

    function draftFromFlow() {
        const result = draftReport(round);
        if (result.ok) {
            const { unnamed } = result;
            offer(result.text, {
                about:
                    unnamed > 0
                        ? `Left out ${unnamed} ${unnamed === 1 ? "sheet" : "sheets"} with no title.`
                        : null,
            });
            return;
        }
        setDraft(null);
        setNote(
            result.reason === "blank"
                ? `There is no text in the ${reportSpeechList(round)} yet.`
                : "The sheets with text have no titles. Name them, then draft again.",
        );
    }

    /** Closes a held draft, and leaves the caret in the report. */
    function settle(replacement: string | null) {
        if (replacement !== null) write(replacement);
        else setNote(null);
        setDraft(null);
        box.current?.focus();
    }

    async function copy() {
        if (await copyText(report)) {
            toast.success("The round report is copied.");
            return;
        }
        box.current?.focus();
        box.current?.select();
        const mod = isMacPlatform() ? "Cmd" : "Ctrl";
        toast.error(`Could not reach the clipboard. Press ${mod}+C to copy the report.`);
    }

    return (
        <div className="flex flex-col gap-2 px-4 pb-4">
            <div className="text-muted-foreground font-mono text-[9px] font-bold tracking-widest uppercase">
                Round report
            </div>
            <textarea
                ref={box}
                rows={4}
                aria-label="Round report"
                data-testid="scout-report"
                placeholder={reportPlaceholder(round)}
                value={report}
                onChange={(e) => {
                    write(e.target.value);
                    setNote(null);
                }}
                className="border-input placeholder:text-muted-foreground focus-visible:border-ring dark:bg-input/30 field-sizing-content max-h-64 min-h-[98px] w-full resize-y rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none md:text-sm"
            />
            <div className="flex flex-wrap items-center gap-2">
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="report-draft"
                    onClick={draftFromFlow}
                >
                    Draft from flow
                </Button>
                <AiReportDraft onDraft={(text) => offer(text, { byAi: true })} />
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!written}
                    data-testid="report-copy"
                    onClick={copy}
                >
                    Copy
                </Button>
            </div>
            {note && (
                <p role="status" className="text-muted-foreground text-xs">
                    {note}
                </p>
            )}
            {draft !== null && (
                <div
                    ref={panel}
                    role="group"
                    aria-label="Draft report"
                    tabIndex={-1}
                    data-testid="report-draft-panel"
                    onKeyDown={(e) => {
                        // Escape answers the draft, and Round Info stays open.
                        if (e.key !== "Escape") return;
                        e.stopPropagation();
                        settle(null);
                    }}
                    className="border-border bg-muted/40 flex scroll-my-4 flex-col gap-3 rounded-md border p-3 outline-none"
                >
                    <p className="text-muted-foreground text-xs">
                        {written
                            ? "Replace your report with this draft?"
                            : "Use this draft as your report?"}
                    </p>
                    <p className="text-sm break-words whitespace-pre-wrap">{draft.text}</p>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            data-testid="report-draft-replace"
                            onClick={() => settle(draft.text)}
                        >
                            {written ? "Replace" : "Use"}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid="report-draft-cancel"
                            onClick={() => settle(null)}
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
