import { Fragment } from "react";
import { isRangeTable } from "@/lib/ref-ranges";
import { cn } from "@/lib/utils";

/**
 * A reference range, on screen and on the printed report. Ranges by gender and
 * age are stored as tab-separated lines (see `tableText`) and drawn in evenly
 * spaced columns; anything else prints as it was typed.
 */
export function RangeText({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text || !isRangeTable(text)) return <span className={cn("whitespace-pre-line", className)}>{text ?? ""}</span>;
  const lines = text.split("\n").map((l) => l.split("\t"));
  const cols = lines[0].length;
  return (
    <div
      className={cn("inline-grid gap-x-[1.1em] text-left leading-snug", className)}
      // A floor under each column keeps short entries evenly spaced.
      style={{ gridTemplateColumns: `repeat(${cols - 1}, minmax(3.6em, auto)) auto` }}
    >
      {lines.map((cells, i) => (
        <Fragment key={i}>
          {Array.from({ length: cols }, (_, j) => (
            <span key={j} className={cn(i === 0 && "font-semibold", j > 0 && "whitespace-nowrap")}>{cells[j] ?? ""}</span>
          ))}
        </Fragment>
      ))}
    </div>
  );
}
