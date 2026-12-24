"use client";

import { PencilSimple, Plus } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import SettingRow from "@/components/settings/SettingRow";
import { Button } from "@/components/ui/button";
import {
    allThemes,
    type CustomTheme,
    EBB_LOOKS,
    findTheme,
    freeName,
    MAX_THEMES,
    type ThemeColors,
    withoutTheme,
    withTheme,
} from "@/lib/plus/themes";
import { useFlowStore } from "@/lib/store/useFlowStore";
import type { ThemeMode } from "@/lib/theme/mode";
import { cn } from "@/lib/utils";

import ThemeEditor from "./ThemeEditor";
import ThemeSwatch, { SystemSwatch } from "./ThemeSwatch";

/** A theme open in the editor. No id means it has never been saved. */
interface Editing {
    id: string | null;
    name: string;
    colors: ThemeColors;
}

/**
 * The theme picker, and the editor for a theme of the debater's own. System,
 * Light and Dark/White are ebb's looks, which choosing also leaves any ebb+
 * theme; the rest are ebb+'s.
 */
export default function ThemeSettings() {
    const mode = useFlowStore((s) => s.theme);
    const setMode = useFlowStore((s) => s.setTheme);
    const { theme: chosen, themes } = useFlowStore((s) => s.plus);
    const setPlus = useFlowStore((s) => s.setPlus);
    const [editing, setEditing] = useState<Editing | null>(null);
    const checked = useRef<HTMLInputElement>(null);
    const wasEditing = useRef(false);

    // The editor takes the picker's place, so closing it would leave the
    // keyboard on nothing.
    useEffect(() => {
        if (wasEditing.current && !editing) checked.current?.focus();
        wasEditing.current = editing !== null;
    }, [editing]);

    const shown = findTheme(chosen, themes);
    const own = chosen !== null && Object.hasOwn(themes, chosen) ? themes[chosen] : null;
    const full = Object.keys(themes).length >= MAX_THEMES;

    function startNew() {
        const dark = document.documentElement.classList.contains("dark");
        const { colors } = shown ?? EBB_LOOKS[dark ? "dark" : "light"];
        setEditing({ id: null, name: freeName("My theme", themes), colors });
    }

    function remove(id: string, theme: CustomTheme) {
        const before = useFlowStore.getState().plus;
        setPlus(withoutTheme(before, id));
        setEditing(null);
        toast(`Deleted ${theme.name}`, {
            action: {
                label: "Undo",
                onClick: () => {
                    const now = useFlowStore.getState().plus;
                    // A theme made since may have the id, and one chosen since stays on.
                    const back = withTheme(now, Object.hasOwn(now.themes, id) ? null : id, theme);
                    const untouched = now.theme === null && useFlowStore.getState().theme === mode;
                    const wasOn = before.theme === id && untouched;
                    setPlus(wasOn ? back : { ...back, theme: now.theme });
                },
            },
        });
    }

    if (editing) {
        const { id } = editing;
        // Gone if another window deleted it while it was open here.
        const saved = id === null ? undefined : themes[id];
        return (
            <SettingRow title={id === null ? "New theme" : "Edit theme"}>
                <ThemeEditor
                    // A duplicate opens over the theme it copies, as a form of its own.
                    key={`${id}-${editing.name}`}
                    id={id}
                    name={editing.name}
                    colors={editing.colors}
                    onSave={(draft) => {
                        setPlus(withTheme(useFlowStore.getState().plus, id, draft));
                        setEditing(null);
                    }}
                    onCancel={() => setEditing(null)}
                    onDuplicate={
                        id === null || full
                            ? undefined
                            : ({ name, colors }) =>
                                  setEditing({
                                      id: null,
                                      name: freeName(`${name.trim() || editing.name} copy`, themes),
                                      colors,
                                  })
                    }
                    onDelete={id !== null && saved ? () => remove(id, saved) : undefined}
                />
            </SettingRow>
        );
    }

    const option = (
        id: string,
        label: string,
        isOn: boolean,
        choose: () => void,
        art: ReactNode,
    ) => (
        <label key={id} className="group relative flex min-w-0 cursor-pointer flex-col gap-1">
            <input
                ref={isOn ? checked : undefined}
                type="radio"
                name="theme"
                value={id}
                checked={isOn}
                onChange={choose}
                data-testid={`theme-${id}`}
                className="peer absolute inset-0 z-10 cursor-pointer opacity-0"
            />
            <span
                className={cn(
                    "peer-focus-visible:outline-sel rounded-md peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2",
                    isOn ? "ring-sel ring-2" : "group-hover:ring-border group-hover:ring-2",
                )}
            >
                {art}
            </span>
            <span
                className={cn(
                    "truncate text-center text-[12px]",
                    isOn ? "text-foreground font-medium" : "text-muted-foreground",
                )}
            >
                {label}
            </span>
        </label>
    );
    const ebbLook = (id: ThemeMode, label: string, art: ReactNode) =>
        option(id, label, shown === null && mode === id, () => setMode(id), art);
    const themeOption = ({ id, theme }: { id: string; theme: CustomTheme }) =>
        option(
            id,
            theme.name,
            shown !== null && chosen === id,
            () => setPlus({ theme: id }),
            <ThemeSwatch colors={theme.colors} />,
        );

    const every = allThemes(themes);
    const isOwn = ({ id }: { id: string }) => Object.hasOwn(themes, id);

    return (
        <SettingRow
            title="Theme"
            control={
                own && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                            setEditing({ id: chosen, name: own.name, colors: own.colors })
                        }
                        data-testid="theme-edit"
                    >
                        <PencilSimple />
                        Edit {own.name}
                    </Button>
                )
            }
        >
            <div
                role="radiogroup"
                aria-label="Theme"
                className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-x-2.5 gap-y-3"
            >
                {ebbLook("system", "System", <SystemSwatch />)}
                {ebbLook("light", "Light", <ThemeSwatch ebb colors={EBB_LOOKS.light.colors} />)}
                {every.filter((t) => !isOwn(t)).map(themeOption)}
                {ebbLook("dark", "Dark/White", <ThemeSwatch ebb colors={EBB_LOOKS.dark.colors} />)}
                {every.filter(isOwn).map(themeOption)}
                <button
                    type="button"
                    onClick={startNew}
                    disabled={full}
                    title={full ? `${MAX_THEMES} themes is the most ebb+ keeps` : undefined}
                    data-testid="theme-new"
                    className="text-muted-foreground hover:text-foreground flex min-w-0 flex-col gap-1 rounded-md text-[12px] transition-colors disabled:opacity-50"
                >
                    <span className="border-border flex h-12 items-center justify-center rounded-md border border-dashed">
                        <Plus className="size-4" />
                    </span>
                    New theme
                </button>
            </div>
        </SettingRow>
    );
}
