"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { APP_NAME } from "@/lib/plus/brand";
import { answerSync } from "@/lib/speech/speechSession";
import { useSpeechSync, type SyncQuestion } from "@/lib/store/useSpeechSync";

/** The question in full, what else there is to say of it, and the answers. */
function parts(question: SyncQuestion): { title: string; about: string; answers: ReactNode } {
    const { title } = question;
    if (question.ask === "speech") {
        return {
            title: `Which speech is "${title}" for?`,
            about: `${APP_NAME} remembers the answer for this doc.`,
            answers: question.speeches.map(({ id, name }, i) => (
                <Button
                    key={id}
                    autoFocus={i === 0}
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid={`sync-speech-${id}`}
                    onClick={() => answerSync({ ask: "speech", speech: id })}
                >
                    {name}
                </Button>
            )),
        };
    }
    const { count } = question;
    const one = count === 1;
    if (question.ask === "lines") {
        return {
            title: one
                ? "This doc has 1 line that isn't on your flow."
                : `This doc has ${count} lines that aren't on your flow.`,
            about: `Lines you leave out stay in "${title}".`,
            answers: (
                <>
                    <Button
                        autoFocus
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid="sync-lines-leave"
                        onClick={() => answerSync({ ask: "lines", add: false })}
                    >
                        {one ? "Leave it out" : "Leave them out"}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        data-testid="sync-lines-add"
                        onClick={() => answerSync({ ask: "lines", add: true })}
                    >
                        {one ? "Add it" : "Add them"}
                    </Button>
                </>
            ),
        };
    }
    return {
        title: `Most of the speech is gone from "${title}".`,
        about: one
            ? "Its 1 line is still on your flow."
            : `Its ${count} lines are still on your flow.`,
        answers: (
            <>
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="sync-gone-remove"
                    onClick={() => answerSync({ ask: "gone", remove: true })}
                >
                    {one ? "Take it off the flow" : "Take them off the flow"}
                </Button>
                <Button
                    autoFocus
                    type="button"
                    size="sm"
                    data-testid="sync-gone-restore"
                    onClick={() => answerSync({ ask: "gone", remove: false })}
                >
                    {one ? "Put it back in the doc" : "Put them back in the doc"}
                </Button>
            </>
        ),
    };
}

/**
 * What a sync has to ask before it goes on. The answer that changes nothing has
 * the focus. Escape answers nothing: the sync stays paused, and the key for
 * syncing brings the question back.
 */
export default function SpeechSyncDialog() {
    const question = useSpeechSync((s) => s.question);
    const asking = useSpeechSync((s) => s.asking);
    const setAsking = useSpeechSync((s) => s.setAsking);
    if (!question) return null;
    const { title, about, answers } = parts(question);

    return (
        <Dialog open={asking} onOpenChange={setAsking}>
            <DialogContent className="max-w-md" data-testid="speech-sync-question">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>{about}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-wrap justify-end gap-2">{answers}</div>
            </DialogContent>
        </Dialog>
    );
}
