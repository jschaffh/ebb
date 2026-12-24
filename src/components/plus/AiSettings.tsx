"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { Check } from "@phosphor-icons/react";
import { useEffect, useState } from "react";

import SettingRow from "@/components/settings/SettingRow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { listModels, removeKey, savedKeys, saveKey, testAi } from "@/lib/plus/ai/client";
import { aiMessage } from "@/lib/plus/ai/messages";
import type { AiModel } from "@/lib/plus/ai/port";
import { PROVIDERS } from "@/lib/plus/ai/providers";
import {
    AI_PROVIDERS,
    type AiProvider,
    DEFAULT_AI_MODELS,
    holdsKey,
    resolveAiModels,
} from "@/lib/plus/ai/settings";
import { useFlowStore } from "@/lib/store/useFlowStore";

const PROVIDER_OPTIONS = AI_PROVIDERS.map((value) => ({ value, label: PROVIDERS[value].name }));

/** The AI page in Settings. */
export default function AiSettings() {
    const { aiEnabled, aiProvider, aiModels } = useFlowStore((s) => s.plus);
    const setPlus = useFlowStore((s) => s.setPlus);
    // Counts key changes, so a test of the last key does not speak for this one.
    const [keyEdits, setKeyEdits] = useState(0);

    return (
        <div className="flex flex-col" data-testid="ai-section">
            <SettingRow
                title="AI features"
                description="Fill in Round Info from a pasted pairing, and draft round reports. Off by default, and off sends nothing."
                control={
                    <Switch
                        checked={aiEnabled}
                        onCheckedChange={(on) => setPlus({ aiEnabled: on })}
                        data-testid="ai-enabled-toggle"
                        aria-label="AI features"
                    />
                }
            >
                <Terms provider={aiProvider} />
            </SettingRow>
            {aiEnabled && (
                <>
                    <SettingRow
                        title="Provider"
                        control={
                            <Select
                                value={aiProvider}
                                items={PROVIDER_OPTIONS}
                                onValueChange={(value) =>
                                    setPlus({ aiProvider: value as AiProvider })
                                }
                            >
                                <SelectTrigger
                                    aria-label="Provider"
                                    data-testid="ai-provider"
                                    className="w-44"
                                >
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {PROVIDER_OPTIONS.map((o) => (
                                        <SelectItem
                                            key={o.value}
                                            value={o.value}
                                            data-testid={`ai-provider-${o.value}`}
                                        >
                                            {o.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        }
                    />
                    <KeyRow
                        key={`key-${aiProvider}`}
                        provider={aiProvider}
                        onChange={() => setKeyEdits((n) => n + 1)}
                    />
                    <ModelRow key={`model-${aiProvider}`} provider={aiProvider} />
                    {/* Not keyed by the model: leaving the model box saves it, and a
                        button that is replaced under the pointer never hears the click. */}
                    <TestRow
                        key={`test-${aiProvider}-${keyEdits}`}
                        provider={aiProvider}
                        model={aiModels[aiProvider]}
                    />
                </>
            )}
        </div>
    );
}

/** What switching this on agrees to, shown before the switch as well as after. */
function Terms({ provider }: { provider: AiProvider }) {
    const { name } = PROVIDERS[provider];
    return (
        <ul
            className="text-muted-foreground m-0 flex list-disc flex-col gap-1 pl-4 text-[12px] leading-snug"
            data-testid="ai-terms"
        >
            <li>
                Requests go straight from this computer to {name} with your own key, and {name}{" "}
                bills you for them.
            </li>
            <li>Nothing is sent until you press a button.</li>
            <li>A report draft sends the whole flow, including what a partner typed.</li>
            <li>
                Many tournaments restrict AI during rounds. Check the rules before you use it at
                one.
            </li>
        </ul>
    );
}

function Problem({ children }: { children: string }) {
    return (
        <p role="alert" className="text-destructive text-[12px]">
            {children}
        </p>
    );
}

/** The key goes one way. Once saved it can be replaced or removed, and never shown. */
function KeyRow({ provider, onChange }: { provider: AiProvider; onChange: () => void }) {
    const { name, keySteps, keyHint } = PROVIDERS[provider];
    // Null until the shell has said, so the field does not flash over a saved key.
    const [saved, setSaved] = useState<boolean | null>(null);
    const [replacing, setReplacing] = useState(false);
    const [draft, setDraft] = useState("");
    const [problem, setProblem] = useState<string | null>(null);

    useEffect(() => {
        let gone = false;
        void savedKeys().then((answer) => {
            if (!gone) setSaved(answer.ok && answer.value.includes(provider));
        });
        return () => {
            gone = true;
        };
    }, [provider]);

    async function save() {
        if (!draft.trim()) return;
        const answer = await saveKey(provider, draft);
        if (!answer.ok) {
            setProblem(
                answer.code === "bad-key"
                    ? "That does not look like a key. Copy the whole key and paste it again."
                    : aiMessage(answer.code, provider, true),
            );
            return;
        }
        setDraft("");
        setProblem(null);
        setReplacing(false);
        setSaved(true);
        onChange();
    }

    async function remove() {
        const answer = await removeKey(provider);
        setProblem(answer.ok ? null : aiMessage(answer.code, provider, true));
        if (!answer.ok) return;
        setSaved(false);
        onChange();
    }

    const asking = saved !== null && (!saved || replacing);

    return (
        <SettingRow
            title="API key"
            description={`${keySteps} The account needs credit. The key is kept in a file of its own under your account on this computer, apart from your settings, until you remove it.`}
            control={
                saved && !replacing ? (
                    <>
                        <span
                            className="text-muted-foreground flex items-center gap-1 text-[13px]"
                            data-testid="ai-key-saved"
                        >
                            <Check className="size-3.5" />
                            Key saved
                        </span>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setReplacing(true)}
                            data-testid="ai-key-replace"
                        >
                            Replace
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void remove()}
                            data-testid="ai-key-remove"
                        >
                            Remove
                        </Button>
                    </>
                ) : null
            }
        >
            {(asking || problem) && (
                <div className="flex flex-col gap-1.5">
                    {asking && (
                        <form
                            className="flex items-center gap-2"
                            onSubmit={(e) => {
                                e.preventDefault();
                                void save();
                            }}
                        >
                            <Input
                                type="password"
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                placeholder={keyHint}
                                autoComplete="off"
                                spellCheck={false}
                                autoFocus={replacing}
                                aria-label={`${name} API key`}
                                data-testid="ai-key"
                                className="h-8 min-w-0 flex-1 font-mono text-[12px]"
                            />
                            <Button
                                type="submit"
                                size="sm"
                                disabled={!draft.trim()}
                                data-testid="ai-key-save"
                            >
                                Save
                            </Button>
                            {replacing && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                        setReplacing(false);
                                        setDraft("");
                                        setProblem(null);
                                    }}
                                >
                                    Cancel
                                </Button>
                            )}
                        </form>
                    )}
                    {problem && <Problem>{problem}</Problem>}
                </div>
            )}
        </SettingRow>
    );
}

/** A model as the list shows it. `note` is set on the ones worth pointing out. */
type Listed = AiModel & { note?: string };

const NOT_AN_ID = "That is not a model id.";
const A_KEY = "That is an API key, not a model id. Put it in API key, above.";

/** Matches on the name as well as the id, one word at a time. */
function matches({ id, name }: Listed, typed: string): boolean {
    const text = `${name} ${id}`.toLowerCase();
    return typed
        .toLowerCase()
        .split(/\s+/)
        .every((word) => text.includes(word));
}

/** Any model by id, with suggestions: a few to start with, or all of the provider's. */
function ModelRow({ provider }: { provider: AiProvider }) {
    const chosen = useFlowStore((s) => s.plus.aiModels[provider]);
    const setPlus = useFlowStore((s) => s.setPlus);
    const { name, suggested } = PROVIDERS[provider];
    const [draft, setDraft] = useState(chosen);
    const [all, setAll] = useState<AiModel[] | null>(null);
    const [loading, setLoading] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);

    const others = (all ?? []).filter(({ id }) => !suggested.some((s) => s.id === id));
    const models: Listed[] = [...suggested, ...others];
    const standard = suggested.find(({ id }) => id === DEFAULT_AI_MODELS[provider]);

    /**
     * An emptied field goes back to the default. Reads the store, since a second
     * commit can come before this renders again.
     */
    function commit(typed: string) {
        const id = typed.trim();
        const saved = useFlowStore.getState().plus.aiModels;
        if (holdsKey(id)) {
            // A key is never left on the screen.
            setDraft(saved[provider]);
            setProblem(A_KEY);
            return;
        }
        const next = resolveAiModels({ ...saved, [provider]: id });
        if (id && next[provider] !== id) {
            setProblem(NOT_AN_ID);
            return;
        }
        setProblem(null);
        setDraft(next[provider]);
        if (next[provider] !== saved[provider]) setPlus({ aiModels: next });
    }

    async function load() {
        setLoading(true);
        const answer = await listModels(provider);
        setLoading(false);
        setProblem(answer.ok ? null : aiMessage(answer.code, provider, true));
        if (answer.ok) setAll(answer.value);
    }

    return (
        <SettingRow
            title="Model"
            description={
                standard
                    ? `${standard.name} is the default. Claude Sonnet 5.6 and Claude Haiku 5.5 cost less. You can type any ${name} model id.`
                    : `Show all models to pick one, or type an id from openrouter.ai/models.`
            }
            control={
                <Autocomplete.Root
                    items={models}
                    value={draft}
                    // Typing filters. Opening shows everything, not only what is already picked.
                    filter={draft === chosen ? null : matches}
                    itemToStringValue={(model: Listed) => model.id}
                    onValueChange={(value, { reason }) => {
                        setDraft(value);
                        if (reason === "item-press") commit(value);
                    }}
                    openOnInputClick
                >
                    <Autocomplete.Input
                        render={<Input />}
                        onBlur={() => commit(draft)}
                        onKeyDown={(e) => {
                            // With an item picked out in the list, Enter is for that item and
                            // what is typed was only the search for it.
                            const picking = e.currentTarget.hasAttribute("aria-activedescendant");
                            if (e.key === "Enter" && !picking) commit(e.currentTarget.value);
                        }}
                        placeholder="Model id"
                        spellCheck={false}
                        aria-label="Model"
                        aria-invalid={problem === NOT_AN_ID || undefined}
                        data-testid="ai-model"
                        className="h-8 w-64 text-[13px]"
                    />
                    <Autocomplete.Portal>
                        <Autocomplete.Positioner sideOffset={4} align="end" className="z-50">
                            <Autocomplete.Popup className="bg-popover text-popover-foreground w-80 rounded-md border shadow-md data-empty:hidden">
                                <Autocomplete.List
                                    className="max-h-[min(18rem,var(--available-height))] overflow-y-auto p-1"
                                    data-testid="ai-model-list"
                                >
                                    {(model: Listed) => (
                                        <Autocomplete.Item
                                            key={model.id}
                                            value={model}
                                            className="data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground flex cursor-default items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-[13px] select-none"
                                        >
                                            <span className="flex min-w-0 flex-col">
                                                <span className="truncate">{model.name}</span>
                                                <span className="text-muted-foreground truncate text-[11px]">
                                                    {model.id}
                                                </span>
                                            </span>
                                            {model.note && (
                                                <span className="text-muted-foreground shrink-0 text-[11px]">
                                                    {model.note}
                                                </span>
                                            )}
                                        </Autocomplete.Item>
                                    )}
                                </Autocomplete.List>
                            </Autocomplete.Popup>
                        </Autocomplete.Positioner>
                    </Autocomplete.Portal>
                </Autocomplete.Root>
            }
        >
            <div className="flex items-center gap-2">
                {all ? (
                    <span className="text-muted-foreground text-[12px]" role="status">
                        {all.length} models from {name}. Click the box or type to find one.
                    </span>
                ) : (
                    <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={loading}
                        onClick={() => void load()}
                        data-testid="ai-models-load"
                    >
                        {loading ? "Loading..." : "Show all models"}
                    </Button>
                )}
                {problem && <Problem>{problem}</Problem>}
            </div>
        </SettingRow>
    );
}

/** Proves the key, the model and the connection in one press. */
function TestRow({ provider, model }: { provider: AiProvider; model: string }) {
    const [testing, setTesting] = useState(false);
    const [last, setLast] = useState<{ model: string; ok: boolean; text: string } | null>(null);
    // A result is about the model that was asked, and says nothing for the next one.
    const result = last?.model === model ? last : null;

    async function test() {
        setTesting(true);
        setLast(null);
        const answer = await testAi();
        setTesting(false);
        setLast(
            answer.ok
                ? { model, ok: true, text: `It works. ${model} answered.` }
                : { model, ok: false, text: aiMessage(answer.code, provider, true) },
        );
    }

    return (
        <SettingRow
            title="Test"
            description="Asks the model one short question. It costs a fraction of a cent."
            control={
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={testing}
                    onClick={() => void test()}
                    data-testid="ai-test"
                >
                    {testing ? "Testing..." : "Test"}
                </Button>
            }
        >
            {result &&
                (result.ok ? (
                    <p
                        role="status"
                        data-testid="ai-test-ok"
                        className="flex items-center gap-1.5 text-[13px]"
                    >
                        <Check className="size-3.5" />
                        {result.text}
                    </p>
                ) : (
                    <Problem>{result.text}</Problem>
                ))}
        </SettingRow>
    );
}
