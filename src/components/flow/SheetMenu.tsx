"use client";

import { useState, type ComponentProps, type MouseEvent } from "react";

import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { focusActiveHot } from "@/lib/grid/hotInstance";
import { toggleSpeechPage } from "@/lib/speech/speechSession";
import { useSpeechSync } from "@/lib/store/useSpeechSync";

/**
 * The right-click menu of a sheet list, around the whole of it. It is about the
 * sheet under the pointer, and all it does is put that sheet in the speech being
 * synced or take it out, so with no sync there is no menu.
 */
export default function SheetMenu(props: ComponentProps<"div">) {
    const syncing = useSpeechSync((s) => s.speech !== null);
    const pages = useSpeechSync((s) => s.pages);
    const [sheetId, setSheetId] = useState<string | null>(null);

    function aim(event: MouseEvent<HTMLElement> & { preventBaseUIHandler?: () => void }) {
        const row = (event.target as HTMLElement).closest<HTMLElement>("[data-sheet-id]");
        // Cross-ex is in no speech, so it has nothing to offer either.
        const id = row?.dataset.sheetKind === "cx" ? null : (row?.dataset.sheetId ?? null);
        if (id) setSheetId(id);
        else event.preventBaseUIHandler?.();
    }

    return (
        <ContextMenu disabled={!syncing}>
            <ContextMenuTrigger {...props} onContextMenu={aim} />
            <ContextMenuContent finalFocus={() => (focusActiveHot() ? false : true)}>
                <ContextMenuItem
                    data-testid="sheet-menu-speech"
                    onClick={() => sheetId && toggleSpeechPage(sheetId)}
                >
                    {sheetId && pages.includes(sheetId)
                        ? "Take out of the speech doc"
                        : "Add to the speech doc"}
                </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    );
}
