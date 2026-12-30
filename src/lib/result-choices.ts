/**
 * Results picked from a dropdown: how a typed list is split, which choice opens
 * a box to type in, and which answers print bold. Pure: shared by the test
 * form, result entry, the save and the report.
 */
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "Positive, Negative" is two results. A comma inside a number (1,50,000) stays. */
export function splitResultNames(text: string): string[] {
  return text
    .split(/\n|(?<!\d),|,(?!\d)/)
    .map((n) => n.trim())
    .filter(Boolean);
}

/** The choice that lets the technician type the result ("Other", "Others"). */
export const isOtherOption = (option: string) => /^others?$/i.test(option.trim());

/** What the dropdown offers, or null when the result is typed. */
export function choicesOf(resultType: string, options: string[] | null | undefined): string[] | null {
  if (resultType === "pos_neg") return ["Negative", "Positive"];
  return resultType === "select" ? options ?? [] : null;
}

interface ChoiceSource {
  resultType: string;
  selectOptions?: string[] | null;
  defaultValue?: string | null;
  boldOptions?: string[] | null;
}

/** The result a new entry starts with. "Others" can't be one: it has no text yet. */
export function keptDefault(src: ChoiceSource): string | null {
  const value = src.defaultValue;
  return value && !isOtherOption(value) && choicesOf(src.resultType, src.selectOptions)?.includes(value) ? value : null;
}

/** The choices ticked to print bold that are still offered; null when none. */
export function keptBold(src: ChoiceSource): string[] | null {
  const bold = (choicesOf(src.resultType, src.selectOptions) ?? []).filter((o) => src.boldOptions?.includes(o));
  return bold.length ? bold : null;
}

/** A saved result prints bold when its choice is ticked, or when it was typed under a ticked "Others". */
export function printsBold(value: string | null, src: ChoiceSource | null | undefined): boolean {
  const bold = src && value?.trim() ? keptBold(src) : null;
  if (!src || !bold || !value) return false;
  if (choicesOf(src.resultType, src.selectOptions)!.some((o) => same(o, value))) return bold.some((b) => same(b, value));
  return bold.some(isOtherOption);
}
