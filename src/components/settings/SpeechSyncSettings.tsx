"use client";

import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import type { CommandId } from "@/lib/commands/registry";
import { prettyChord } from "@/lib/keymap/displayChord";
import { effectiveKeymap } from "@/lib/keymap/effective";
import {
    DEFAULT_HEADING,
    headingOver,
    MOST_HEADING,
    numberMark,
    numberTitle,
} from "@/lib/speech/numberWords";
import type { NumberLineStyle } from "@/lib/speech/speechLines";
import type { BlockName } from "@/lib/speech/whichSpeech";
import { useFlowStore, type HeadingChoice, type SpeechSyncStart } from "@/lib/store/useFlowStore";

import SettingRow from "./SettingRow";

interface Option<T extends string> {
    value: T;
    label: string;
}

const HEADINGS: Option<HeadingChoice>[] = [
    { value: "number", label: "The number" },
    { value: "argument", label: "The argument it answers" },
    { value: "custom", label: "My own words" },
    { value: "none", label: "None" },
];

const NUMBER_LINES: Option<NumberLineStyle>[] = [
    { value: "own", label: "What I write there" },
    { value: "argument", label: "The argument it answers" },
    { value: "none", label: "Nothing" },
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
    const headingText = useFlowStore((s) => s.speechHeadingText);
    const setHeadingText = useFlowStore((s) => s.setSpeechHeadingText);
    const argMarker = useFlowStore((s) => s.argMarker);
    const numberLine = useFlowStore((s) => s.speechNumberLine);
    const setNumberLine = useFlowStore((s) => s.setSpeechNumberLine);
    const afterNumber = useFlowStore((s) => s.speechAfterNumber);
    const setAfterNumber = useFlowStore((s) => s.setSpeechAfterNumber);
    const blockName = useFlowStore((s) => s.speechBlockName);
    const setBlockName = useFlowStore((s) => s.setSpeechBlockName);
    const overrides = useFlowStore((s) => s.keymapOverrides);
    const keyOf = (command: CommandId) => {
        const bound = Object.entries(effectiveKeymap(overrides).bindings);
        const chord = bound.find(([, id]) => id === command)?.[0];
        return chord && prettyChord(chord);
    };
    const key = keyOf("speech.sync");
    const headerKey = keyOf("format.toggleHeader");
    const starts: Option<SpeechSyncStart>[] = [
        { value: "key", label: key ? `When I press ${key}` : "When I ask for it" },
        { value: "automatic", label: "Automatically" },
    ];

    // The 2NC's answer to the 2AC's first argument, since Settings has no round to ask.
    const argument = "No link";
    const block = { doc: "2NC", "2nc": "2NC", "1nr": "1NR", none: "" }[blockName];
    const isOwn = headings === "custom";
    const heading = headingOver(
        isOwn ? { headings: "number", headingText } : { headings },
        numberTitle(argMarker, "2AC", "1"),
        { speech: "2AC", number: "1", argument, block },
    );
    const words = { own: "Signal, not intent", argument, none: "" }[numberLine];
    const line = [numberMark(argMarker, "2AC", "1"), afterNumber.trim(), words];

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
                description={`What the heading over an answer you typed says in the speech doc. A block header you make on the flow goes there in its place${headerKey ? `, with ${headerKey}` : ""} or a right-click.`}
                control={
                    <Choice
                        label="Headings for typed answers"
                        testId="speech-headings"
                        value={headings}
                        options={HEADINGS}
                        onChange={setHeadings}
                    />
                }
            >
                {headings === "custom" && (
                    <div className="flex flex-col gap-1.5">
                        <Input
                            value={headingText}
                            maxLength={MOST_HEADING}
                            onChange={(e) => setHeadingText(e.target.value)}
                            placeholder={DEFAULT_HEADING}
                            aria-label="My own heading"
                            data-testid="speech-heading-text"
                            className="h-8"
                        />
                        <div className="text-muted-foreground text-[12px]">
                            %Speech% is the speech you answer, %Number% the number, %Argument% what
                            you answer, and %Block% the name of your speech.
                        </div>
                    </div>
                )}
                {heading && (
                    <div
                        className="text-muted-foreground text-[12px]"
                        data-testid="speech-heading-preview"
                    >
                        {heading}
                    </div>
                )}
            </SettingRow>
            <SettingRow
                title="On the same line as a number"
                description="What follows an answer's number in the speech doc. What you write there is the first cell of that number on the flow. Over a card, the number has a line of its own."
                control={
                    <Choice
                        label="On the same line as a number"
                        testId="speech-number-line"
                        value={numberLine}
                        options={NUMBER_LINES}
                        onChange={setNumberLine}
                    />
                }
            >
                <div
                    className="text-muted-foreground text-[12px]"
                    data-testid="speech-number-preview"
                >
                    {line.filter(Boolean).join(" ")}
                </div>
            </SettingRow>
            <SettingRow
                title="After the number"
                description="Goes between an answer's number and what follows it. Can be empty. To change it for one answer, right-click that answer."
                control={
                    <Input
                        value={afterNumber}
                        onChange={(e) => setAfterNumber(e.target.value)}
                        aria-label="After the number"
                        data-testid="speech-after-number"
                        className="h-8 w-52"
                    />
                }
            />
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
