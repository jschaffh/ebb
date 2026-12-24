"use client";

import { ArrowsClockwise, Check, Pause } from "@phosphor-icons/react";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuGroupLabel,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tip } from "@/components/ui/tooltip";
import { focusActiveHot } from "@/lib/grid/hotInstance";
import {
    setSyncedSpeech,
    showSpeechDoc,
    speechChoices,
    stopSync,
    syncFromHere,
} from "@/lib/speech/speechSession";
import { PAUSE_TEXT, useSpeechSync, type SyncStatus } from "@/lib/store/useSpeechSync";

function statusText(status: SyncStatus): string {
    if (status.state === "synced") return `Synced with ${status.title}`;
    if (status.state === "standby") return `Synced by ${status.by}`;
    return status.state === "paused" ? "Sync paused" : "Connecting";
}

/**
 * Whether the speech doc is being kept the same as the flow, beside whether the
 * flow is saved. Pressing it, or the key for syncing, opens what can be done
 * about it.
 */
export default function SpeechSyncStatus() {
    const status = useSpeechSync((s) => s.status);
    const speech = useSpeechSync((s) => s.speech);
    const question = useSpeechSync((s) => s.question);
    const menuOpen = useSpeechSync((s) => s.menuOpen);
    const setMenuOpen = useSpeechSync((s) => s.setMenuOpen);
    const setAsking = useSpeechSync((s) => s.setAsking);

    if (status.state === "off") return null;
    const paused = status.state === "paused";
    const Icon = paused ? Pause : ArrowsClockwise;

    return (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <Tip label="Speech doc" command="speech.sync">
                <DropdownMenuTrigger
                    data-testid="speech-sync-status"
                    data-state={status.state}
                    className={`hover:text-foreground flex min-w-0 items-center gap-1.5 rounded-sm text-xs focus-visible:outline-2 ${
                        paused ? "text-warn font-medium" : "text-muted-foreground"
                    }`}
                >
                    <Icon aria-hidden="true" className="size-3.5 flex-none" />
                    <span role="status" className="truncate">
                        {statusText(status)}
                    </span>
                </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent
                align="start"
                finalFocus={() => (focusActiveHot() ? false : true)}
                data-testid="speech-sync-menu"
            >
                {paused && (
                    <DropdownMenuGroup>
                        <DropdownMenuGroupLabel>{PAUSE_TEXT[status.why]}</DropdownMenuGroupLabel>
                    </DropdownMenuGroup>
                )}
                {paused && (status.why === "partner" || status.why === "behind") && (
                    <DropdownMenuItem data-testid="speech-sync-here" onSelect={syncFromHere}>
                        Sync from here
                    </DropdownMenuItem>
                )}
                {question && (
                    <DropdownMenuItem
                        data-testid="speech-sync-answer"
                        onSelect={() => setAsking(true)}
                    >
                        Answer
                    </DropdownMenuItem>
                )}
                {(status.state === "synced" || status.state === "standby") && (
                    <DropdownMenuItem
                        data-testid="speech-sync-show"
                        onSelect={() => void showSpeechDoc()}
                    >
                        Show in CardMirror
                    </DropdownMenuItem>
                )}
                {speech !== null && (
                    <DropdownMenuGroup>
                        <DropdownMenuGroupLabel>Speech</DropdownMenuGroupLabel>
                        {speechChoices().map(({ id, name }) => (
                            <DropdownMenuItem
                                key={id}
                                data-testid={`speech-sync-to-${id}`}
                                aria-current={id === speech ? "true" : undefined}
                                onSelect={() => setSyncedSpeech(id)}
                            >
                                {name}
                                {id === speech && (
                                    <Check aria-hidden="true" className="ml-auto size-3.5" />
                                )}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuGroup>
                )}
                <DropdownMenuItem data-testid="speech-sync-stop" onSelect={stopSync}>
                    Stop syncing
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
