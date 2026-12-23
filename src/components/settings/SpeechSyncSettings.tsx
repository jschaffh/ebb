"use client";

import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { prettyChord } from "@/lib/keymap/displayChord";
import { effectiveKeymap } from "@/lib/keymap/effective";
import type { HeadingStyle } from "@/lib/speech/speechLines";
import type { BlockName } from "@/lib/speech/whichSpeech";
import { useFlowStore, type SpeechSyncStart } from "@/lib/store/useFlowStore";

import SettingRow from "./SettingRow";

interface Option<T extends string> {
    value: T;
    label: string;
}

const HEADINGS: Option<HeadingStyle>[] = [
    { value: "number", label: "The number" },
    { value: "argument", label: "The argument it answers" },
    { value: "none", label: "None" },
];

const BLOCK_NAMES: Option<BlockName>[] = [
    { value: "doc", label: "From the doc's name" },
    { value: "2nc", label: "2NC" },
    { value: "1nr", label: "1NR" },
    { value: "none", label: "None" },
];

function Choice<T extends string>({
    label,
    testId,
    value,
    options,
    onChange,
}: {
    label: string;
    testId: string;
    value: T;
    options: Option<T>[];
    onChange: (value: T) => void;
}) {
    return (
        <Select value={value} items={options} onValueChange={(next) => onChange(next as T)}>
            <SelectTrigger aria-label={label} data-testid={`${testId}-select`} className="w-52">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {options.map((o) => (
                    <SelectItem key={o.value} value={o.value} data-testid={`${testId}-${o.value}`}>
                        {o.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** How the speech doc is synced and what ebb puts in it, in the CardMirror section. */
export default function SpeechSyncSettings() {
    const speechSync = useFlowStore((s) => s.speechSync);
    const setSpeechSync = useFlowStore((s) => s.setSpeechSync);
    const headings = useFlowStore((s) => s.speechHeadings);
    const setHeadings = useFlowStore((s) => s.setSpeechHeadings);
    const afterNumber = useFlowStore((s) => s.speechAfterNumber);
    const setAfterNumber = useFlowStore((s) => s.setSpeechAfterNumber);
    const blockName = useFlowStore((s) => s.speechBlockName);
    const setBlockName = useFlowStore((s) => s.setSpeechBlockName);
    const overrides = useFlowStore((s) => s.keymapOverrides);
    const chord = Object.entries(effectiveKeymap(overrides).bindings).find(
        ([, id]) => id === "speech.sync",
    )?.[0];
    const key = chord && prettyChord(chord);
    const starts: Option<SpeechSyncStart>[] = [
        { value: "key", label: key ? `When I press ${key}` : "When I ask for it" },
        { value: "automatic", label: "Automatically" },
    ];

    return (
        <>
            <SettingRow
                title="Sync with the speech doc"
                description="Keeps your speech on the flow and the doc CardMirror marks as the speech doc the same. Needs a CardMirror that can sync."
                control={
                    <Choice
                        label="Sync with the speech doc"
                        testId="speech-sync"
                        value={speechSync}
                        options={starts}
                        onChange={setSpeechSync}
                    />
                }
            />
            <SettingRow
                title="Headings for typed answers"
                description="What the heading over an answer you typed says in the speech doc."
                control={
                    <Choice
                        label="Headings for typed answers"
                        testId="speech-headings"
                        value={headings}
                        options={HEADINGS}
                        onChange={setHeadings}
                    />
                }
            />
            <SettingRow
                title="After the number"
                description="Goes between an answer's number and the argument it answers. Can be empty."
                control={
                    <Input
                        value={afterNumber}
                        onChange={(e) => setAfterNumber(e.target.value)}
                        aria-label="After the number"
                        data-testid="speech-after-number"
                        className="h-8 w-52"
                    />
                }
            >
                <div className="text-muted-foreground text-[12px]">
                    {["2AC 1", afterNumber.trim(), "No link"].filter(Boolean).join(" ")}
                </div>
            </SettingRow>
            <SettingRow
                title="Name for the neg block"
                description="What headings call the block, which is two speeches in one column."
                control={
                    <Choice
                        label="Name for the neg block"
                        testId="speech-block-name"
                        value={blockName}
                        options={BLOCK_NAMES}
                        onChange={setBlockName}
                    />
                }
            />
        </>
    );
}
