/**
 * Effective keymap = flat preset bindings merged with the user's per-command
 * overrides.
 *
 * An override maps a CommandId to a custom chord. Applying it removes any
 * preset chord(s) that currently fire that command and binds the override
 * chord to it instead.
 */

import { cardmirrorLive } from "@/lib/bridge/enabled";
import { NUMBER_COMMANDS, type CommandId } from "@/lib/commands/registry";
import type { ArgNumbering } from "@/lib/grid/numberRules";

import { getPresetKeymap } from "./presets";
import type { Keymap } from "./types";

export function effectiveKeymap(
    overrides: Record<string, string>, // commandId → chord
): Keymap {
    const preset = getPresetKeymap();
    const bindings = { ...preset.bindings };

    for (const [commandId, overrideChord] of Object.entries(overrides)) {
        if (!overrideChord) continue;
        // Remove existing preset chord(s) bound to this command.
        for (const [chord, cmd] of Object.entries(bindings)) {
            if (cmd === commandId) delete bindings[chord];
        }
        // Bind the override chord.
        bindings[overrideChord] = commandId as CommandId;
    }

    return {
        name: `${preset.name}+overrides`,
        bindings,
    };
}

/**
 * The keymap a keystroke is resolved against. While argument numbers are typed
 * the keys that change a drawn one are nobody's, so on a Mac Option and a digit
 * still type the characters they always have. The file panel's key is nobody's
 * either while there is no panel, which leaves a browser its own find.
 */
export function liveKeymap(settings: {
    keymapOverrides: Record<string, string>;
    argNumbering: ArgNumbering;
}): Keymap {
    const keymap = effectiveKeymap(settings.keymapOverrides);
    const dead: readonly CommandId[] = [
        ...(settings.argNumbering === "automatic" ? [] : NUMBER_COMMANDS),
        ...(cardmirrorLive() ? [] : ["panel.files" as const]),
    ];
    for (const [chord, id] of Object.entries(keymap.bindings)) {
        if (dead.includes(id)) delete keymap.bindings[chord];
    }
    return keymap;
}
