import { cellLabels, kindTag, type FindCell, type NumberLabel } from "@/lib/grid/labels";
import type { CellMeta } from "@/lib/model/flow";
import { useFlowStore } from "@/lib/store/useFlowStore";

/**
 * What a cell wears besides its text, for the tables that are drawn from sheet
 * data and never through the grid. It goes ahead of the text in the cell. The
 * grid's own renderer builds the same nodes under the same class names.
 */
export default function CellLabels({
    marks = {},
    at,
    find,
    number,
}: {
    marks: CellMeta | undefined;
    at: { sheetId: string; row: number };
    find: FindCell;
    number: NumberLabel | null | undefined;
}) {
    const showTypeTags = useFlowStore((s) => s.showTypeTags);
    const tag = showTypeTags ? kindTag(marks) : null;
    const labels = cellLabels(marks, at, find, number ?? null);
    return (
        <>
            {tag && <span className={`flow-kind flow-kind-${tag.kind}`}>{tag.text}</span>}
            {labels.length > 0 && (
                <span className="flow-labels">
                    {labels.map(({ mark, text }) => (
                        <span key={mark} className={`flow-label-${mark}`}>{`${text} `}</span>
                    ))}
                </span>
            )}
        </>
    );
}
