import type { SignaturePlacement } from "@/lib/report-signatories";

/** The admin's own text on a report, and where the signatures go. */
export interface ReportLayout {
  /** Every page, under the letterhead. */
  textTop?: string | null;
  /** Every page, above the footer. */
  textBottom?: string | null;
  /** Once, the last thing after the results. */
  textEnd?: string | null;
  /** Under the signatures, wherever those print. */
  textAfterSignature?: string | null;
  signaturePlacement: SignaturePlacement;
}

/**
 * Longest text allowed in each place. The every-page texts share the page's
 * footer with the signatures, and a browser stops repeating a footer that takes
 * up more than a quarter of the page.
 */
export const REPORT_TEXT_LIMITS = { textTop: 300, textBottom: 300, textEnd: 2000, textAfterSignature: 300 } as const;

export function reportLayout(
  s:
    | {
        reportTextTop: string | null;
        reportTextBottom: string | null;
        reportTextEnd: string | null;
        reportTextAfterSignature: string | null;
        signaturePlacement: SignaturePlacement;
      }
    | undefined,
): ReportLayout {
  return {
    textTop: s?.reportTextTop,
    textBottom: s?.reportTextBottom,
    textEnd: s?.reportTextEnd,
    textAfterSignature: s?.reportTextAfterSignature,
    signaturePlacement: s?.signaturePlacement ?? "every_page",
  };
}
