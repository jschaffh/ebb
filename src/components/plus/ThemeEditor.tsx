"use client";

import { Info, Warning } from "@phosphor-icons/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseHexColor, settledHexColor } from "@/lib/plus/color";
import { baseOf, isNameTaken, MAX_THEME_NAME, type ThemeColors } from "@/lib/plus/themes";
import { HIGHLIGHT, themeWarnings } from "@/lib/plus/themeTokens";
import { useThemePreview } from "@/lib/plus/usePlusTheme";
import { useFlowStore } from "@/lib/store/useFlowStore";
import { cn } from "@/lib/utils";

/** The app's own colors down the first column, and the sheet's down the second. */
const FIELDS: { key: keyof ThemeColors; label: string }[] = [
    { key: "background", label: "Background" },
    { key: "panel", label: "Panels" },
    { key: "text", label: "Text" },
    { key: "accent", label: "Selection" },
    { key: "sheet", label: "Sheet" },
    { key: "sheetText", label: "Sheet text" },
    { key: "aff", label: "Aff" },
    { key: "neg", label: "Neg" },
];

/** What a theme is before it has an id. */
interface Draft {
    name: string;
    colors: ThemeColors;
}

/**
 * One theme's name and colors. The whole app wears the draft while this is on
 * screen and goes back to what it had when it leaves, however it leaves.
 */
export default function ThemeEditor({
    id,
    onSave,
    onCancel,
    onDuplicate,
    onDelete,
    ...start
}: Draft & {
    id: string | null;
    onSave: (draft: Draft) => void;
    onCancel: () => void;
    /** Absent when there is nothing saved to copy or to delete. */
    onDuplicate?: (draft: Draft) => void;
    onDelete?: () => void;
}) {
    const [name, setName] = useState(start.name);
    const [colors, setColors] = useState(start.colors);
    /** Enter was pressed in a color that was still being typed, and has it been left since. */
    const [unfinished, setUnfinished] = useState<"here" | "left" | null>(null);
    const taken = useFlowStore((s) => isNameTaken(name, s.plus.themes, id));
    const aff = useFlowStore((s) => s.affColor);
    const neg = useFlowStore((s) => s.negColor);
    const nameField = useRef<HTMLInputElement>(null);

    useEffect(() => {
        useThemePreview.setState({ preview: { name: "", base: baseOf(colors), colors } });
    }, [colors]);
    useEffect(() => () => useThemePreview.setState({ preview: null }), []);
    useEffect(() => {
        nameField.current?.focus();
        nameField.current?.select();
    }, []);

    const warnings = themeWarnings(colors, { aff, neg });
    const problem = !name.trim()
        ? "Give the theme a name."
        : taken
          ? "There is already a theme with that name."
          : null;

    function onKeyDown(e: KeyboardEvent) {
        // Settings closes on Escape too, and would take the picker with it.
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
    }

    return (
        <form
            data-testid="theme-editor"
            className="flex flex-col gap-3"
            onKeyDown={onKeyDown}
            onSubmit={(e) => {
                e.preventDefault();
                if (problem) return;
                // The color saved would be the one from before, not the one in the field.
                if (e.currentTarget.querySelector("[aria-invalid='true']")) setUnfinished("here");
                else onSave({ name, colors });
            }}
            onChange={() => setUnfinished(null)}
            // Only unseen: a button being pressed is what took the focus, and it
            // would slide out from under the pointer before the release.
            onBlur={() => setUnfinished((where) => where && "left")}
        >
            <label className="flex items-center gap-3 text-[13px]">
                <span className="text-muted-foreground w-20 shrink-0">Name</span>
                <Input
                    ref={nameField}
                    value={name}
                    maxLength={MAX_THEME_NAME}
                    onChange={(e) => setName(e.target.value)}
                    aria-invalid={problem !== null}
                    aria-describedby={problem ? "theme-name-problem" : undefined}
                    data-testid="theme-name"
                    className="h-8 max-w-64"
                />
            </label>
            {problem && (
                <p id="theme-name-problem" className="text-destructive text-[12px]" role="alert">
                    {problem}
                </p>
            )}
            <div className="grid grid-flow-col grid-cols-2 grid-rows-4 gap-x-6 gap-y-2">
                {FIELDS.map(({ key, label }) => (
                    <ColorField
                        key={key}
                        id={key}
                        label={label}
                        value={colors[key]}
                        onChange={(value) => setColors((c) => ({ ...c, [key]: value }))}
                    />
                ))}
            </div>
            {unfinished && (
                <p
                    className={cn(
                        "text-destructive text-[12px]",
                        unfinished === "left" && "invisible",
                    )}
                    role="alert"
                >
                    That is not a color yet. It takes 3 or 6 digits, like #1d4ed8.
                </p>
            )}
            <SheetSample />
            {/* Mounted while empty, since a reader only announces what changes
                inside a region it already knows about. */}
            <ul
                role="status"
                data-testid="theme-warnings"
                className="text-muted-foreground flex flex-col gap-1 text-[12px] empty:hidden"
            >
                {warnings.map(({ color, text, note }) => (
                    <li key={color} className="flex items-start gap-1.5">
                        {note ? (
                            <Info className="mt-0.5 size-3.5 shrink-0" weight="bold" />
                        ) : (
                            <Warning className="text-warn mt-0.5 size-3.5 shrink-0" weight="bold" />
                        )}
                        {text}
                    </li>
                ))}
            </ul>
            <div className="flex items-center gap-2">
                <Button
                    type="submit"
                    size="sm"
                    disabled={problem !== null}
                    data-testid="theme-save"
                >
                    Save
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onCancel}
                    data-testid="theme-cancel"
                >
                    Cancel
                </Button>
                <span className="flex-1" />
                {onDuplicate && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onDuplicate({ name, colors })}
                        data-testid="theme-duplicate"
                    >
                        Duplicate
                    </Button>
                )}
                {onDelete && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={onDelete}
                        data-testid="theme-delete"
                    >
                        Delete
                    </Button>
                )}
            </div>
        </form>
    );
}

/**
 * A color, picked or typed. A value that is not a color yet is held but not
 * used, and the last one that was typed in full stands: on the way to six digits
 * it passes through three, which are a color of their own that nobody chose.
 */
function ColorField({
    id,
    label,
    value,
    onChange,
}: {
    id: string;
    label: string;
    value: string;
    onChange: (value: string) => void;
}) {
    const [typed, setTyped] = useState<{ text: string; last: string } | null>(null);
    const problem = typed !== null && parseHexColor(typed.text) === null;
    return (
        <div className="flex items-center gap-3 text-[13px]">
            <span className="text-muted-foreground w-20 shrink-0">{label}</span>
            <input
                type="color"
                value={value}
                onChange={(e) => {
                    setTyped(null);
                    onChange(e.target.value);
                }}
                aria-label={`${label} color`}
                data-testid={`theme-color-${id}`}
                className="border-border h-6 w-9 shrink-0 cursor-pointer rounded border bg-transparent p-0"
            />
            <Input
                value={typed?.text ?? value}
                onChange={(e) => {
                    const text = e.target.value;
                    const last = settledHexColor(text) ?? typed?.last ?? value;
                    setTyped({ text, last });
                    onChange(parseHexColor(text) ?? last);
                }}
                onBlur={() => setTyped(null)}
                spellCheck={false}
                autoComplete="off"
                aria-label={`${label} hex`}
                aria-invalid={problem}
                data-testid={`theme-hex-${id}`}
                className="h-7 w-24 font-mono text-[12px] md:text-[12px]"
            />
        </div>
    );
}

/** A few cells of the sheet, since the real one is behind this dialog or not open at all. */
function SheetSample() {
    const cell = "border-r border-b border-(--sheet-line) px-2 py-1 last:border-r-0";
    return (
        <div
            aria-hidden="true"
            data-testid="theme-sample"
            className="font-flow grid grid-cols-3 overflow-hidden rounded-md border border-(--sheet-line) bg-(--sheet) text-[13px] text-(--sheet-ink)"
        >
            <span className={`${cell} text-center font-bold text-(--sheet-aff)`}>1AC</span>
            <span className={`${cell} text-center font-bold text-(--sheet-neg)`}>1NC</span>
            <span className={`${cell} text-center font-bold text-(--sheet-aff)`}>2AC</span>
            <span className={`${cell} text-(--sheet-aff)`}>Solvency is certain</span>
            <span className={`${cell} text-(--sheet-neg)`}>
                <span className="text-(--sheet-muted)">-&gt; </span>
                No solvency
            </span>
            <span className={`${cell} text-(--marked-aff)`} style={{ background: HIGHLIGHT }}>
                Turn: they link more
            </span>
        </div>
    );
}
