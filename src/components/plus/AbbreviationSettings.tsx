"use client";

import { ArrowRight, Plus, X } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState } from "react";

import SettingRow from "@/components/settings/SettingRow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tip } from "@/components/ui/tooltip";
import {
    addRow,
    editRow,
    followTable,
    isBlank,
    missingDefaults,
    type Problem,
    problemsIn,
    removeRow,
    type Row,
    rowsFrom,
    sameTable,
    settleRow,
    tableOf,
} from "@/lib/plus/abbreviationRows";
import { MAX_ABBREVIATIONS, MAX_EXPANSION, MAX_TRIGGER } from "@/lib/plus/abbreviations";
import { useFlowStore } from "@/lib/store/useFlowStore";

type Field = "trigger" | "words";

/**
 * Leaves the cursor in its field until a button's click has run. Leaving a row
 * can put a note under it, which would slide the button out from under the
 * pointer between the press and the release.
 */
const keepCursor = (e: React.MouseEvent) => e.preventDefault();

/** The shorthand list in Settings. */
export default function AbbreviationSettings() {
    const enabled = useFlowStore((s) => s.plus.abbreviationsEnabled);
    const table = useFlowStore((s) => s.plus.abbreviations);
    const setPlus = useFlowStore((s) => s.setPlus);

    const [rows, setRows] = useState(() => rowsFrom(table));
    /** The row the cursor is in. */
    const [typing, setTyping] = useState<number | null>(null);
    const [followed, setFollowed] = useState(table);
    if (table !== followed) {
        setFollowed(table);
        setRows(followTable(rows, table, typing));
    }

    const page = useId();
    const fieldId = (row: Row, field: Field) => `${page}-${row.id}-${field}`;
    // A row just added has no field to focus until it is on the page.
    const focusNext = useRef<string | null>(null);
    useEffect(() => {
        if (focusNext.current) document.getElementById(focusNext.current)?.focus();
        focusNext.current = null;
    }, [rows]);

    const problems = problemsIn(rows);
    const missing = missingDefaults(rows);
    const current = rows.find((row) => row.id === typing);
    const full = rows.length >= MAX_ABBREVIATIONS;

    function change(next: Row[]) {
        setRows(next);
        const abbreviations = tableOf(next);
        if (!sameTable(abbreviations, table)) setPlus({ abbreviations });
    }

    function leave(row: Row) {
        setTyping(null);
        setRows((now) =>
            followTable(settleRow(now, row.id), useFlowStore.getState().plus.abbreviations, null),
        );
    }

    function add() {
        const last = rows.at(-1);
        if (last && isBlank(last)) {
            document.getElementById(fieldId(last, "trigger"))?.focus();
            return;
        }
        if (full) return;
        const next = addRow(rows);
        focusNext.current = fieldId(next[next.length - 1], "trigger");
        change(next);
    }

    function remove(at: number) {
        const next = removeRow(rows, rows[at].id);
        // A field and not the next remove button, so holding Enter takes one row.
        const beside = next[at] ?? next[at - 1];
        focusNext.current = beside ? fieldId(beside, "trigger") : `${page}-add`;
        setTyping(null);
        change(next);
    }

    function restore() {
        const next = missing.reduce((all, [trigger, words]) => addRow(all, trigger, words), rows);
        focusNext.current = fieldId(next[rows.length], "trigger");
        change(next);
    }

    /** Enter goes on to the next field, and past the last one to a new row. */
    function onEnter(at: number, field: Field) {
        const to = field === "trigger" ? rows[at] : rows[at + 1];
        if (!to) return add();
        const next = field === "trigger" ? "words" : "trigger";
        document.getElementById(fieldId(to, next))?.focus();
    }

    function input(row: Row, at: number, field: Field) {
        const problem = shown(row);
        return {
            id: fieldId(row, field),
            value: row[field],
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                change(editRow(rows, row.id, { [field]: e.target.value })),
            onKeyDown: (e: React.KeyboardEvent) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                onEnter(at, field);
            },
            "aria-invalid": problem?.field === field,
            "aria-describedby": problem?.field === field ? `${page}-${row.id}-problem` : undefined,
            autoComplete: "off",
            autoCorrect: "off",
            autoCapitalize: "off",
            spellCheck: false,
        };
    }

    /** What is wrong with a row, less what the cursor is still there to finish. */
    function shown(row: Row): Problem | null {
        const problem = problems.get(row.id);
        if (!problem) return null;
        if (problem.unfinished && row.id === typing) return null;
        // A row nobody has put anything in has nothing to lose.
        if (isBlank(row) && !row.kept) return null;
        return problem;
    }

    return (
        <div className="flex flex-col">
            <SettingRow
                title="Expand abbreviations"
                description="Type a trigger and then a space in a cell to write it out. Undo brings the trigger back. Enter and Tab save the cell as typed."
                control={
                    <Switch
                        checked={enabled}
                        onCheckedChange={(on) => setPlus({ abbreviationsEnabled: on })}
                        data-testid="abbreviations-toggle"
                        aria-label="Expand abbreviations"
                    />
                }
            />
            <div className="py-3">
                {/* Heard as it happens, where the note under a row is only read
                    with its field. */}
                <p role="status" className="sr-only">
                    {current && shown(current)?.message}
                </p>
                {rows.length === 0 ? (
                    <p
                        className="text-muted-foreground text-[12px]"
                        data-testid="abbreviations-empty"
                    >
                        No abbreviations yet.
                    </p>
                ) : (
                    <>
                        <div
                            aria-hidden
                            className="text-muted-foreground flex gap-2 pb-1.5 text-[12px]"
                        >
                            <span className="w-32 shrink-0">Trigger</span>
                            <span className="w-4 shrink-0" />
                            <span>Turns into</span>
                        </div>
                        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                            {rows.map((row, at) => {
                                const problem = shown(row);
                                const name = row.trigger || `row ${at + 1}`;
                                return (
                                    <li
                                        key={row.id}
                                        data-testid="abbreviation-row"
                                        onFocus={() => setTyping(row.id)}
                                        onBlur={(e) => {
                                            if (!e.currentTarget.contains(e.relatedTarget)) {
                                                leave(row);
                                            }
                                        }}
                                    >
                                        <div className="flex items-center gap-2">
                                            <Input
                                                {...input(row, at, "trigger")}
                                                maxLength={MAX_TRIGGER}
                                                aria-label={`Trigger ${at + 1}`}
                                                data-testid="abbreviation-trigger"
                                                className="h-8 w-32 shrink-0"
                                            />
                                            <ArrowRight
                                                aria-hidden
                                                className="text-muted-foreground size-4 shrink-0"
                                            />
                                            <Input
                                                {...input(row, at, "words")}
                                                maxLength={MAX_EXPANSION}
                                                aria-label={`What ${name} turns into`}
                                                data-testid="abbreviation-words"
                                                className="h-8 min-w-0 flex-1"
                                            />
                                            <Tip label="Remove" hoverOnly>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    onMouseDown={keepCursor}
                                                    onClick={() => remove(at)}
                                                    aria-label={`Remove ${name}`}
                                                    data-testid="abbreviation-remove"
                                                    className="text-muted-foreground"
                                                >
                                                    <X />
                                                </Button>
                                            </Tip>
                                        </div>
                                        {problem && (
                                            <p
                                                id={`${page}-${row.id}-problem`}
                                                className="text-destructive pt-1 text-[12px]"
                                                data-testid="abbreviation-problem"
                                            >
                                                {problem.message}
                                            </p>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                )}
                <div className="mt-3 flex items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        id={`${page}-add`}
                        onMouseDown={keepCursor}
                        onClick={add}
                        disabled={full}
                        data-testid="abbreviation-add"
                    >
                        <Plus />
                        Add
                    </Button>
                    {missing.length > 0 && (
                        <>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onMouseDown={keepCursor}
                                onClick={restore}
                                aria-describedby={`${page}-restore`}
                                data-testid="abbreviations-restore"
                            >
                                Restore defaults
                            </Button>
                            <span
                                id={`${page}-restore`}
                                className="text-muted-foreground text-[12px]"
                            >
                                Adds back {missing.length} and leaves yours alone.
                            </span>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
