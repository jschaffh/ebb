"use client";

import { Sparkle } from "@phosphor-icons/react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useAiLive } from "@/lib/plus/ai/live";
import { aiMessage } from "@/lib/plus/ai/messages";
import { PROVIDERS } from "@/lib/plus/ai/providers";
import { reportQuestion, reportText } from "@/lib/plus/ai/report";
import { reportSpeechList } from "@/lib/plus/roundReport";
import { useFlowStore } from "@/lib/store/useFlowStore";

import { useAiRequest } from "./useAiRequest";

/**
 * Offers a round report drafted by AI. The box it sits in decides what happens
 * to a draft, so a text the debater already wrote is never replaced from here.
 */
export default function AiReportDraft({ onDraft }: { onDraft: (text: string) => void }) {
    // A round of its own each, so one round's draft never lands in another's report.
    const roundId = useFlowStore((s) => s.round?.id);
    return useAiLive() ? <Draft key={roundId} onDraft={onDraft} /> : null;
}

function Draft({ onDraft }: { onDraft: (text: string) => void }) {
    const provider = useFlowStore((s) => s.plus.aiProvider);
    const { busy, problem, setProblem, ask, cancel } = useAiRequest();
    const [cut, setCut] = useState(false);

    function draft() {
        const { round } = useFlowStore.getState();
        const question = round && reportQuestion(round);
        setCut(false);
        if (!round || !question) {
            if (round) setProblem(`There is no text in the ${reportSpeechList(round)} yet.`);
            return;
        }
        const { cut: shortened, ...asked } = question;
        void ask(asked, (answer) => {
            const text = reportText(answer, round);
            if (!text) return aiMessage("bad-answer", provider);
            setCut(shortened);
            onDraft(text);
        });
    }

    return (
        <div className="flex flex-col gap-1.5" data-testid="ai-report">
            <div className="flex items-center gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={draft}
                    data-testid="ai-report-draft"
                >
                    <Sparkle />
                    {busy ? "Drafting..." : "Draft with AI"}
                </Button>
                {busy ? (
                    <Button type="button" variant="ghost" size="sm" onClick={cancel}>
                        Cancel
                    </Button>
                ) : (
                    <span className="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-[11px]">
                        Experimental
                    </span>
                )}
            </div>
            <p className="text-muted-foreground text-[12px] leading-snug">
                Sends this whole flow to {PROVIDERS[provider].name}, including anything a partner
                typed.
            </p>
            {cut && (
                <p className="text-muted-foreground text-[12px]" data-testid="ai-report-cut">
                    This flow was too long to send whole, so some of its text was shortened.
                </p>
            )}
            {problem && (
                <p role="alert" className="text-destructive text-[12px]">
                    {problem}
                </p>
            )}
        </div>
    );
}
