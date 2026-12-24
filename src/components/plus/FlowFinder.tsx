"use client";

import { MagnifyingGlass } from "@phosphor-icons/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Kbd } from "@/components/ui/kbd";
import { segmentedTabClass } from "@/components/ui/segmented-tab";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/errorMessage";
import { getFlowFs } from "@/lib/persistence/flowFs";
import { basename, displayPath } from "@/lib/persistence/flowPaths";
import { resolveFlowsDir } from "@/lib/persistence/flowsDir";
import { APP_NAME } from "@/lib/plus/brand";
import type { FlowListing } from "@/lib/plus/flowListing";
import {
    parseQuery,
    prepareFlows,
    searchFlows,
    snippetFor,
    type DecisionFilter,
    type SearchableFlow,
    type Snippet,
} from "@/lib/plus/flowSearch";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { cn } from "@/lib/utils";

/** Rows drawn at once. Past this a debater narrows the list, not reads it. */
const ROWS = 50;

/** The folder holds rounds of every event, so the sides go by aff and neg here. */
const DECISIONS: { value: DecisionFilter; label: string }[] = [
    { value: "any", label: "Any" },
    { value: "aff", label: "Aff" },
    { value: "neg", label: "Neg" },
    { value: "undecided", label: "Undecided" },
];

const PREFIXES = [
    ["t:", "tournament"],
    ["r:", "round"],
    ["aff: neg:", "team"],
    ["j:", "judge"],
    ["won:", "side"],
    ["sheet:", "title"],
    ["rfd: report:", "words"],
];

type Folder =
    | { state: "loading" }
    | { state: "failed"; reason: string }
    | {
          state: "ready";
          shownDir: string;
          flows: SearchableFlow[];
          notes: string[];
          /** The folder chosen in Settings is not there, unlike one not made yet. */
          lost: boolean;
      };

async function readFolder(): Promise<Folder> {
    try {
        const fs = await getFlowFs();
        const dir = await resolveFlowsDir(fs);
        const [{ home }, listing] = await Promise.all([fs.locations(), fs.listFlows(dir)]);
        return {
            state: "ready",
            shownDir: displayPath(dir, home),
            flows: prepareFlows(dir, listing.flows),
            notes: notesOn(listing),
            lost: listing.missing && useFlowStore.getState().flowsDir !== null,
        };
    } catch (err) {
        return { state: "failed", reason: errorMessage(err, "Could not read your flows folder") };
    }
}

/** What the list leaves out, said rather than left for a debater to discover. */
function notesOn({ overCount, overDepth, unreadFolders }: FlowListing): string[] {
    const notes = [];
    if (overCount) {
        notes.push(
            `This folder holds more than ${APP_NAME} can search, so some flows are missing.`,
        );
    }
    if (overDepth) notes.push("Some folders are nested too deep to search.");
    if (unreadFolders > 0) {
        const folders = unreadFolders === 1 ? "1 folder was" : `${unreadFolders} folders were`;
        notes.push(`${folders} not searched: locked, or only in the cloud.`);
    }
    return notes;
}

export interface FinderProps {
    /** What was typed before this was on screen. */
    start?: string;
    onOpen: (path: string) => void;
    onClose: () => void;
}

/**
 * Finds a flow by what Round Info says about it, in place of the start screen's
 * own column. The folder is read when this mounts and at no other time.
 */
export default function FlowFinder({ start = "", onOpen, onClose }: FinderProps) {
    const [folder, setFolder] = useState<Folder>({ state: "loading" });
    const [text, setText] = useState(start);
    const [decision, setDecision] = useState<DecisionFilter>("any");
    const [cursor, setCursor] = useState(0);
    const sectionRef = useRef<HTMLElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);

    // Before the browser can deliver another key, which would land nowhere.
    useLayoutEffect(() => {
        const input = inputRef.current;
        input?.focus();
        input?.setSelectionRange(input.value.length, input.value.length);
    }, []);

    useEffect(() => {
        let mounted = true;
        void readFolder().then((read) => {
            if (mounted) setFolder(read);
        });
        return () => {
            mounted = false;
        };
    }, []);

    const flows = folder.state === "ready" ? folder.flows : null;
    const query = useMemo(() => parseQuery(text), [text]);
    const found = useMemo(
        () => (flows ? searchFlows(flows, query, decision) : []),
        [flows, query, decision],
    );
    const rows = useMemo(
        () => found.slice(0, ROWS).map((flow) => ({ flow, snippet: snippetFor(flow, query) })),
        [found, query],
    );

    /** A new list starts at its best match, wherever the last one was left. */
    function restart() {
        setCursor(0);
        listRef.current?.scrollTo?.(0, 0);
    }

    function search(next: string) {
        setText(next);
        restart();
    }

    function filter(next: DecisionFilter) {
        setDecision(next);
        restart();
    }

    function choose(flow: SearchableFlow) {
        if (flow.placeholder) {
            const name = basename(flow.path);
            toast.error(`${name} is only in iCloud. Download it in Finder first.`);
        } else {
            onOpen(flow.path);
        }
    }

    useEffect(() => {
        document.getElementById(`flow-hit-${cursor}`)?.scrollIntoView?.({ block: "nearest" });
    }, [cursor]);

    useEffect(() => {
        // On the window, as the start screen listens, so a click on empty space
        // does not leave the finder deaf.
        function onKeyDown(e: KeyboardEvent) {
            if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
            // Settings, a dropdown in it, or a toast can be over this, and a
            // key pressed in one of those is for that.
            const target = e.target as HTMLElement;
            if (target !== document.body && !sectionRef.current?.contains(target)) return;

            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const by = e.key === "ArrowDown" ? 1 : -1;
                setCursor((c) => (rows.length ? (c + by + rows.length) % rows.length : 0));
            } else if (e.key === "Enter") {
                e.preventDefault();
                if (rows[cursor]) choose(rows[cursor].flow);
            } else if (e.key === "Escape") {
                e.preventDefault();
                if (text) search("");
                else onClose();
            } else if (e.key.length === 1 && e.key !== " ") {
                // Typing is always the query, even from the filter or after a
                // click: the character lands in the box it moves focus to.
                inputRef.current?.focus();
            }
        }

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
        // Re-subscribed every render for the reason the start screen does it:
        // the handler closes over the rows and the cursor.
    });

    function stepFilter(e: React.KeyboardEvent) {
        const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!by) return;
        e.preventDefault();
        const at = DECISIONS.findIndex((d) => d.value === decision);
        const to = (at + by + DECISIONS.length) % DECISIONS.length;
        filter(DECISIONS[to].value);
        (e.currentTarget.children[to] as HTMLElement).focus();
    }

    return (
        <section
            ref={sectionRef}
            aria-label="Find a flow"
            data-testid="flow-finder"
            className="flex h-[calc(100vh-8rem)] w-full max-w-[34rem] flex-col self-start font-mono text-sm"
        >
            <div className="flex items-center gap-3 px-2">
                <MagnifyingGlass
                    className="text-muted-foreground size-4 shrink-0"
                    aria-hidden="true"
                />
                <input
                    ref={inputRef}
                    type="text"
                    value={text}
                    onChange={(e) => search(e.target.value)}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="Team, tournament, judge, argument"
                    aria-label="Find a flow"
                    aria-describedby="flow-finder-prefixes"
                    role="combobox"
                    aria-expanded
                    aria-autocomplete="list"
                    aria-controls="flow-finder-list"
                    aria-activedescendant={rows[cursor] ? `flow-hit-${cursor}` : undefined}
                    data-editing-field
                    data-testid="flow-finder-input"
                    className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent py-1"
                />
                <button
                    type="button"
                    // The key it names does this from anywhere, so Tab goes
                    // from the query straight to the filter.
                    tabIndex={-1}
                    onClick={onClose}
                    aria-label="Back to the start screen"
                    data-testid="flow-finder-back"
                >
                    <Kbd>Esc</Kbd>
                </button>
            </div>
            <p
                id="flow-finder-prefixes"
                className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-0.5 px-2 text-xs"
            >
                {PREFIXES.map(([prefix, names]) => (
                    <span key={prefix} className="whitespace-nowrap">
                        <span className="text-foreground">{prefix}</span> {names}
                    </span>
                ))}
            </p>

            <div className="bg-border/60 mt-4 mb-3 h-px w-full shrink-0" />

            <div className="text-muted-foreground mb-2 flex items-center gap-3 px-2 text-xs">
                <span id="flow-finder-decision">Decision</span>
                <div
                    role="radiogroup"
                    aria-labelledby="flow-finder-decision"
                    onKeyDown={stepFilter}
                    className="border-border flex overflow-hidden rounded-md border"
                >
                    {DECISIONS.map(({ value, label }) => (
                        <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={decision === value}
                            // Spelled out on the checked one too: without it a
                            // Mac webview leaves buttons out of the Tab order.
                            tabIndex={decision === value ? 0 : -1}
                            // A click filters and leaves the caret in the query.
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => filter(value)}
                            data-testid={`flow-finder-decision-${value}`}
                            // Inside the switch, whose edge would clip it.
                            className={cn(
                                segmentedTabClass(decision === value),
                                "-outline-offset-2",
                            )}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <span role="status" className="ml-auto" data-testid="flow-finder-count">
                    {flows && countText(found.length, flows.length)}
                </span>
            </div>

            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
                <div
                    id="flow-finder-list"
                    role="listbox"
                    aria-label="Flows"
                    aria-busy={folder.state === "loading"}
                >
                    {rows.map(({ flow, snippet }, i) => (
                        <FlowRow
                            key={flow.path}
                            id={`flow-hit-${i}`}
                            flow={flow}
                            snippet={snippet}
                            active={cursor === i}
                            onHover={() => setCursor(i)}
                            onSelect={() => choose(flow)}
                        />
                    ))}
                </div>
                {folder.state === "loading" ? (
                    <div className="space-y-2 px-2 py-1.5" data-testid="flow-finder-loading">
                        <Skeleton className="h-4 w-2/3" />
                        <Skeleton className="h-4 w-1/2" />
                    </div>
                ) : (
                    <div className="text-muted-foreground space-y-2 px-2 py-1.5 text-xs">
                        {said(folder, found.length).map((line) => (
                            <p key={line} data-testid="flow-finder-note">
                                {line}
                            </p>
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
}

function countText(found: number, total: number): string {
    if (found > ROWS) return `First ${ROWS} of ${found}`;
    if (found !== total) return `${found} of ${total}`;
    return total === 1 ? "1 flow" : `${total} flows`;
}

/** What goes under the rows, or in place of them when there are none. */
function said(folder: Exclude<Folder, { state: "loading" }>, found: number): string[] {
    if (folder.state === "failed") return [folder.reason];
    const lines = [...folder.notes];
    if (folder.lost) lines.unshift(`${folder.shownDir} was not found. Is the drive connected?`);
    else if (folder.flows.length === 0) lines.unshift(`No flows in ${folder.shownDir} yet.`);
    else if (found === 0) lines.unshift("No flows match.");
    else if (found > ROWS) {
        lines.unshift(`${found - ROWS} more. Keep typing to narrow the list.`);
    }
    return lines;
}

interface FlowRowProps {
    id: string;
    flow: SearchableFlow;
    snippet: Snippet | null;
    active: boolean;
    onHover: () => void;
    onSelect: () => void;
}

function FlowRow({ id, flow, snippet, active, onHover, onSelect }: FlowRowProps) {
    const where = [flow.tournament, flow.round].filter(Boolean).join(" ");
    const about = flow.cloudOnly
        ? "Only in the cloud, so just its name is searched"
        : flow.unread
          ? "Could not be read as a flow"
          : [where, flow.judge].filter(Boolean).join(", ");
    return (
        <button
            type="button"
            id={id}
            role="option"
            aria-selected={active}
            // The query keeps the caret, and Tab goes from it to the filter
            // rather than through every row.
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            // Not mouseenter, which also fires when the arrows scroll a row
            // under a pointer nobody moved.
            onMouseMove={onHover}
            onClick={onSelect}
            data-testid={id}
            className={cn(
                "block w-full rounded px-2 py-1.5 text-left",
                active ? "bg-accent text-accent-foreground" : "",
            )}
        >
            <span className="flex items-baseline gap-2">
                <span className="truncate">{flow.label}</span>
                <span className="text-muted-foreground ml-auto shrink-0 pl-2 text-xs">
                    {flow.date}
                </span>
            </span>
            <span className="text-muted-foreground flex items-baseline gap-2 text-xs">
                <span className="truncate">{about || flow.folder}</span>
                {!flow.unread && (
                    <span
                        className={cn(
                            "ml-auto shrink-0 pl-2",
                            flow.winner && (flow.winner.side === "aff" ? "text-aff" : "text-neg"),
                        )}
                    >
                        {flow.winner ? `${flow.winner.label} won` : "Undecided"}
                    </span>
                )}
            </span>
            {about && flow.folder && (
                <span className="text-muted-foreground block truncate text-xs">{flow.folder}</span>
            )}
            {snippet && (
                <span className="text-muted-foreground block truncate text-xs">
                    {snippet.source}: {snippet.before}
                    <mark className="text-foreground bg-transparent font-semibold">
                        {snippet.hit}
                    </mark>
                    {snippet.after}
                </span>
            )}
        </button>
    );
}
