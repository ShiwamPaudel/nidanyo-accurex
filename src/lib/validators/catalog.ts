import { z } from "zod";
import { splitResultNames } from "@/lib/result-choices";
import { isMatchedGroup, rangeRowsProblem } from "@/lib/ref-ranges";

const numOpt = z.coerce.number().optional().nullable();

/**
 * Dropdown choices for a `select` result type (e.g. Colour → Pale yellow /
 * Yellow / Amber). Blank entries are dropped and an empty list becomes null, so
 * a parameter can never be left as a dropdown with nothing to pick.
 */
const selectOptionsOpt = z
  .array(z.string())
  .optional()
  .nullable()
  .transform((v) => {
    if (!v) return null;
    const cleaned = [...new Set(v.flatMap(splitResultNames))];
    return cleaned.length ? cleaned : null;
  });

/**
 * Ranges by gender and age. Rows left empty are dropped, except a "Female"
 * standing as the heading of the lab's own rows under it (cycle phases).
 */
const rangeRowsOpt = z
  .array(z.object({ group: z.string().trim().max(60), age: z.string().trim().max(30), range: z.string().trim().max(60) }))
  .max(30)
  .optional()
  .nullable()
  .transform((v) => {
    const own = (r?: { group: string }) => !!r?.group && !isMatchedGroup(r.group);
    const rows = (v ?? []).filter((r, i, all) => r.age || r.range || own(r) || own(all[i + 1]));
    return rows.length ? rows : null;
  });

type Ranged = { resultType: string; refOverrides: { group: string; age: string; range: string }[] | null };
const checkRanges = (d: Ranged, ctx: z.RefinementCtx, name?: string) => {
  const problem = rangeRowsProblem(d.refOverrides ?? [], d.resultType === "numeric");
  if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["refOverrides"], message: name ? `${name}: ${problem}` : problem });
};

export const testParameterSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1, "Parameter name required"),
  unit: z.string().trim().optional().nullable(),
  resultType: z.enum(["numeric", "text", "select", "pos_neg"]).default("numeric"),
  selectOptions: selectOptionsOpt,
  defaultValue: z.string().optional().nullable(),
  boldOptions: z.array(z.string()).optional().nullable(),
  refLow: numOpt,
  refHigh: numOpt,
  refRangeText: z.string().trim().optional().nullable(),
  criticalLow: numOpt,
  criticalHigh: numOpt,
  refOverrides: rangeRowsOpt,
  refShowTable: z.boolean().default(false),
}).superRefine((d, ctx) => checkRanges(d, ctx, d.name));

export const testSchema = z.object({
  name: z.string().trim().min(2, "Test name is required").max(160),
  shortCode: z.string().trim().max(40).default(""),
  departmentId: z.string().optional().nullable(),
  sampleTypeId: z.string().optional().nullable(),
  price: z.coerce.number().min(0, "Price cannot be negative"),
  method: z.string().trim().optional().nullable(),
  unit: z.string().trim().optional().nullable(),
  description: z.string().trim().max(5000).optional().nullable(),
  resultType: z.enum(["numeric", "text", "select", "pos_neg", "multi", "culture", "histopathology"]).default("numeric"),
  selectOptions: selectOptionsOpt,
  defaultValue: z.string().optional().nullable(),
  boldOptions: z.array(z.string()).optional().nullable(),
  refLow: numOpt,
  refHigh: numOpt,
  refRangeText: z.string().trim().optional().nullable(),
  criticalLow: numOpt,
  criticalHigh: numOpt,
  refOverrides: rangeRowsOpt,
  refShowTable: z.boolean().default(false),
  tatHours: z.coerce.number().int().min(0).optional().nullable(),
  parameters: z.array(testParameterSchema).default([]),
}).superRefine((d, ctx) => {
  if (d.parameters.length === 0) checkRanges(d, ctx);
});
export type TestInput = z.infer<typeof testSchema>;

export const groupSchema = z.object({
  name: z.string().trim().min(2, "Group name is required").max(160),
  shortCode: z.string().trim().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  pricingMode: z.enum(["fixed", "sum"]).default("fixed"),
  groupPrice: z.coerce.number().min(0).default(0),
  description: z.string().trim().max(5000).optional().nullable(),
  /** profile = panel of tests; package = health checkup of profiles + tests. */
  kind: z.enum(["profile", "package"]).default("profile"),
  /** Package only: the profiles it includes. */
  childGroupIds: z.array(z.string()).default([]),
  testIds: z.array(z.string()).default([]),
}).refine((g) => g.testIds.length > 0 || (g.kind === "package" && g.childGroupIds.length > 0), { message: "Select at least one test", path: ["testIds"] });
export type GroupInput = z.infer<typeof groupSchema>;
