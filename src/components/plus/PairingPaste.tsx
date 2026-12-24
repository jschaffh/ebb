"use client";

import { ArrowRight, ArrowsLeftRight, Warning } from "@phosphor-icons/react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { sideLabels } from "@/lib/format/events";
import { isTextEntryFocus } from "@/lib/keymap/intercept";
import { useAiLive } from "@/lib/plus/ai/live";
import {
    applyPairing,
    type Doubt,
    isTrusted,
    MAX_PASTE_CHARS,
    type PairingChange,
    pairingChanges,
    pairingQuestion,
    type PairingRead,
    readPairing,
    seated,
    swapSides,
} from "@/lib/plus/ai/pairing";
import { PROVIDERS } from "@/lib/plus/ai/providers";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { cn } from "@/lib/utils";

import { useAiRequest } from "./useAiRequest";

const DOUBTS: Record<Doubt, string> = {
    unseen: "Not in your paste",
    guess: "Could be either partner",
    name: "Check the name",
    kept: "Check the name",
    team: "Check the team",
};

/** Fills Round Info from a pasted pairing. */
export default function PairingPaste() {
    // A round of its own each, so one round's pairing never lands in another.
    const roundId = useFlowStore((s) => s.round?.id);
    return useAiLive() ? <Paste key={roundId} /> : null;
}

function Paste() {
    const event = useFlowStore((s) => s.round?.event);
    const provider = useFlowStore((s) => s.plus.aiProvider);
    const { busy, problem, setProblem, ask, cancel } = useAiRequest();
    const [pasted, setPasted] = useState("");
    const [read, setRead] = useState<PairingRead | null>(null);
    // Closing the preview takes the focused button with it, so the box gets the focus back.
    const [returned, setReturned] = useState(false);
    const [interrupts, setInterrupts] = useState(false);
    const section = useRef<HTMLElement>(null);

    function fill() {
        if (busy || !pasted.trim()) return;
        if (pasted.length > MAX_PASTE_CHARS) {
            setProblem("That is too long. Paste one round.");
            return;
        }
        void ask(pairingQuestion(pasted, event), (answer) => {
            const found = readPairing(answer);
            if (!found) return "No pairing found in that text.";
            // An answer takes seconds, and a debater who went on to another field
            // is typing: a focus that jumped to Apply would take their next space
            // for a press.
            const at = document.activeElement;
            setInterrupts(isTextEntryFocus(at) && !section.current?.contains(at));
            const { round } = useFlowStore.getState();
            setRead(round ? seated(found, round.scouting, round.event) : found);
        });
    }

    return (
        <section
            ref={section}
            aria-label="Fill from pairing"
            data-testid="pairing-paste"
            className="border-border border-b p-4"
        >
            {read ? (
                <Preview
                    read={read}
                    pasted={pasted}
                    takesFocus={!interrupts}
                    onSwap={() => setRead(swapSides(read))}
                    onClose={(applied) => {
                        setRead(null);
                        setReturned(true);
                        if (applied) setPasted("");
                    }}
                />
            ) : (
                <div className="flex flex-col gap-2">
                    <textarea
                        value={pasted}
                        onChange={(e) => setPasted(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
                            e.preventDefault();
                            fill();
                        }}
                        readOnly={busy}
                        autoFocus={returned}
                        rows={3}
                        aria-label="Pairing"
                        placeholder="Paste a pairing: a Tabroom card, a schematic row, a text blast or a chat message"
                        data-testid="pairing-text"
                        className="border-input placeholder:text-muted-foreground focus-visible:border-ring dark:bg-input/30 w-full resize-y rounded-md border bg-transparent px-3 py-2 text-[13px] shadow-xs outline-none read-only:opacity-60"
                    />
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            size="sm"
                            disabled={busy || !pasted.trim()}
                            onClick={fill}
                            data-testid="pairing-fill"
                        >
                            {busy ? "Reading..." : "Fill in"}
                        </Button>
                        {busy && (
                            <Button type="button" variant="ghost" size="sm" onClick={cancel}>
                                Cancel
                            </Button>
                        )}
                        <span className="text-muted-foreground text-[12px]">
                            Sends this text to {PROVIDERS[provider].name}. You check it before
                            anything changes.
                        </span>
                    </div>
                    {problem && (
                        <p role="alert" className="text-destructive text-[12px]">
                            {problem}
                        </p>
                    )}
                </div>
            )}
        </section>
    );
}

type Choices = Partial<Record<PairingChange["field"], boolean>>;

/**
 * The choices that outlive a swap. One about a team was about what that row said
 * then, and a swap puts another team there.
 */
const withoutTeams = (choices: Choices): Choices =>
    Object.fromEntries(Object.entries(choices).filter(([field]) => !/^(?:aff|neg)/.test(field)));

/**
 * What the paste would change, each with a box to leave it out. A value the
 * paste does not say starts left out, since a model can make one up, and so does
 * a team that cannot be told from the one already there.
 */
function Preview({
    read,
    pasted,
    takesFocus,
    onSwap,
    onClose,
}: {
    read: PairingRead;
    pasted: string;
    /** Whether Apply is focused as the preview opens, so Enter takes it. */
    takesFocus: boolean;
    onSwap: () => void;
    onClose: (applied: boolean) => void;
}) {
    const round = useFlowStore((s) => s.round);
    const setScouting = useFlowStore((s) => s.setScouting);
    // By field, and only the boxes a debater has touched.
    const [choices, setChoices] = useState<Choices>({});
    // The day the paste was read on, so a preview left open past midnight keeps its dates.
    const [today] = useState(() => new Date());
    if (!round) return null;

    const { scouting, event } = round;
    const sides = sideLabels(event);
    const changes = pairingChanges(read, scouting, event, pasted, today);
    const isKept = (change: PairingChange) => choices[change.field] ?? isTrusted(change);
    const kept = changes.filter(isKept);

    return (
        <form
            className="flex flex-col gap-3"
            data-testid="pairing-preview"
            onSubmit={(e) => {
                e.preventDefault();
                if (kept.length > 0) setScouting(applyPairing(scouting, kept));
                // With nothing ticked nothing was taken, so the paste is still wanted.
                onClose(kept.length > 0 || changes.length === 0);
            }}
        >
            <div className="flex items-center justify-between gap-4">
                <p className="text-muted-foreground text-[12px] leading-snug">
                    {read.sidesKnown
                        ? "Check these against the pairing."
                        : `The pairing does not say who is ${sides.aff.label} and who is ${sides.neg.label}.`}
                </p>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                        setChoices(withoutTeams(choices));
                        onSwap();
                    }}
                    data-testid="pairing-swap"
                >
                    <ArrowsLeftRight />
                    Swap sides
                </Button>
            </div>

            <p
                className="bg-muted/50 text-muted-foreground max-h-24 overflow-y-auto rounded-md px-3 py-2 text-[12px] break-words whitespace-pre-wrap"
                data-testid="pairing-source"
                // Reachable from the keyboard, or a long paste could not be scrolled from it.
                tabIndex={0}
                aria-label="Your paste"
                role="group"
            >
                {pasted.trim()}
            </p>

            {changes.length === 0 ? (
                <p className="text-[13px]">Round Info already has everything in this pairing.</p>
            ) : (
                <ul className="m-0 flex list-none flex-col p-0">
                    {changes.map((change) => (
                        <li key={change.field}>
                            <label
                                data-testid={`pairing-${change.field}`}
                                className="hover:bg-accent/50 -mx-2 flex items-start gap-2.5 rounded-md px-2 py-1 text-[13px]"
                            >
                                <input
                                    type="checkbox"
                                    checked={isKept(change)}
                                    onChange={(e) =>
                                        setChoices({ ...choices, [change.field]: e.target.checked })
                                    }
                                    className="accent-primary mt-0.5 size-3.5 shrink-0"
                                />
                                <span
                                    className={cn(
                                        "w-24 shrink-0",
                                        change.side === "aff" && "text-aff",
                                        change.side === "neg" && "text-neg",
                                        !change.side && "text-muted-foreground",
                                    )}
                                >
                                    {change.label}
                                </span>
                                <span
                                    className={cn(
                                        "flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5",
                                        !isKept(change) && "opacity-60",
                                    )}
                                >
                                    {change.before && (
                                        <>
                                            <s className="text-muted-foreground">{change.before}</s>
                                            <ArrowRight className="text-muted-foreground size-3 shrink-0" />
                                        </>
                                    )}
                                    {change.after ? (
                                        <span className="font-medium break-words">
                                            {change.after}
                                        </span>
                                    ) : (
                                        <span className="text-muted-foreground">
                                            {/School$/.test(change.field) ? "No school" : "No name"}
                                        </span>
                                    )}
                                </span>
                                {change.doubt && (
                                    <span className="text-muted-foreground flex shrink-0 items-center gap-1 text-[12px]">
                                        <Warning
                                            className={cn(
                                                "size-3.5",
                                                !isTrusted(change) && "text-destructive",
                                            )}
                                            weight="fill"
                                        />
                                        {DOUBTS[change.doubt]}
                                    </span>
                                )}
                            </label>
                        </li>
                    ))}
                </ul>
            )}

            <div className="flex items-center gap-2">
                <Button type="submit" size="sm" autoFocus={takesFocus} data-testid="pairing-apply">
                    {changes.length === 0 ? "Done" : "Apply"}
                </Button>
                {changes.length > 0 && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onClose(false)}
                        data-testid="pairing-cancel"
                    >
                        Cancel
                    </Button>
                )}
            </div>
        </form>
    );
}
