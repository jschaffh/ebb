"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useNumberMark, type NumberMarkRequest } from "@/lib/store/useNumberMark";

/** One field for what goes after one answer's number in the speech doc. */
export default function NumberMarkDialog() {
    const request = useNumberMark((s) => s.request);
    const submit = useNumberMark((s) => s.submit);

    // A command waiting on a dialog that goes away with the tree would wait
    // forever, so leaving settles it as a cancel.
    useEffect(() => () => submit(null), [submit]);

    return (
        <Dialog open={request !== null} onOpenChange={(next) => !next && submit(null)}>
            <DialogContent className="max-w-sm" data-testid="number-mark">
                <DialogHeader>
                    <DialogTitle>Text after the number</DialogTitle>
                    <DialogDescription>
                        {`Only for ${request?.number ?? "this answer"}, and only in the speech doc.`}
                    </DialogDescription>
                </DialogHeader>
                {request && <MarkField request={request} onSubmit={submit} />}
            </DialogContent>
        </Dialog>
    );
}

function MarkField({
    request: { number, text },
    onSubmit,
}: {
    request: NumberMarkRequest;
    onSubmit: (text: string) => void;
}) {
    const [typed, setTyped] = useState(text);
    return (
        <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
                e.preventDefault();
                onSubmit(typed.trim());
            }}
        >
            <Input
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                data-testid="number-mark-field"
                aria-label={`Text after ${number}`}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
            />
            <Button type="submit" size="sm" data-testid="number-mark-submit">
                Save
            </Button>
        </form>
    );
}
