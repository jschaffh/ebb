import { formatOf, runClassName } from "@/lib/grid/cellFormat";
import { textPieces } from "@/lib/grid/textRuns";
import type { CellMeta } from "@/lib/model/flow";

/**
 * A cell's text with its formatted words, for the tables that are drawn from
 * sheet data and never through the grid. The grid's own renderer builds the
 * same nodes under the same class names.
 */
export default function CellText({ text, marks }: { text: string; marks: CellMeta | undefined }) {
    const { runs } = formatOf(marks ?? {}, text);
    if (runs.length === 0) return text;
    return textPieces(text, runs).map((piece, i) =>
        piece.marks.length > 0 ? (
            <span key={i} className={runClassName(piece.marks)}>
                {piece.text}
            </span>
        ) : (
            piece.text
        ),
    );
}
