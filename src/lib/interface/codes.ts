/**
 * Usual channel codes on chemistry, haematology and immunoassay analyzers
 * (Mindray, Sysmex, Erba, Roche, Beckman…). Used only to pre-fill the mapping;
 * the lab checks them against the instrument's own test list.
 */
const KNOWN: [RegExp, string][] = [
  [/^(glucose|blood sugar).*(fasting|\bf\b)|^fbs/i, "GLU"],
  [/glucose|blood sugar|\bfbs\b|\brbs\b|\bppbs\b/i, "GLU"],
  [/^urea|blood urea|\bbun\b/i, "UREA"],
  [/creatinine/i, "CREA"],
  [/uric acid/i, "UA"],
  [/total cholesterol|^cholesterol/i, "CHOL"],
  [/triglyceride/i, "TG"],
  [/hdl/i, "HDL"],
  [/ldl/i, "LDL"],
  [/vldl/i, "VLDL"],
  [/total bilirubin|bilirubin.*total/i, "TBIL"],
  [/direct bilirubin|bilirubin.*direct|conjugated/i, "DBIL"],
  [/indirect bilirubin/i, "IBIL"],
  [/\b(sgpt|alt)\b|alanine/i, "ALT"],
  [/\b(sgot|ast)\b|aspartate/i, "AST"],
  [/alkaline phosphatase|\balp\b/i, "ALP"],
  [/gamma|\bggt\b/i, "GGT"],
  [/total protein/i, "TP"],
  [/albumin/i, "ALB"],
  [/globulin/i, "GLOB"],
  [/sodium|\bna\b/i, "NA"],
  [/potassium|\bk\b/i, "K"],
  [/chloride|\bcl\b/i, "CL"],
  [/calcium/i, "CA"],
  [/phosph/i, "PHOS"],
  [/magnesium/i, "MG"],
  [/amylase/i, "AMY"],
  [/lipase/i, "LIP"],
  [/\bldh\b|lactate dehydrogenase/i, "LDH"],
  [/ck-?mb/i, "CKMB"],
  [/\bcpk\b|creatine kinase/i, "CK"],
  [/crp/i, "CRP"],
  [/hba1c|glycated/i, "HBA1C"],
  [/\btsh\b/i, "TSH"],
  [/free t3|\bft3\b/i, "FT3"],
  [/free t4|\bft4\b/i, "FT4"],
  [/\bt3\b/i, "T3"],
  [/\bt4\b/i, "T4"],
  [/vitamin d/i, "VITD"],
  [/vitamin b12|\bb12\b/i, "B12"],
  [/ferritin/i, "FERR"],
  [/\biron\b|serum iron/i, "FE"],
  [/haemoglobin|hemoglobin|\bhb\b/i, "HGB"],
  [/total (wbc|leu)|\bwbc\b|tlc/i, "WBC"],
  [/\brbc\b|red (blood )?cell count/i, "RBC"],
  [/haematocrit|hematocrit|\bpcv\b|\bhct\b/i, "HCT"],
  [/\bmcv\b/i, "MCV"],
  [/\bmchc\b/i, "MCHC"],
  [/\bmch\b/i, "MCH"],
  [/rdw/i, "RDW-CV"],
  [/platelet|\bplt\b/i, "PLT"],
  [/\bmpv\b/i, "MPV"],
  [/neutrophil/i, "NEU%"],
  [/lymphocyte/i, "LYM%"],
  [/monocyte/i, "MON%"],
  [/eosinophil/i, "EOS%"],
  [/basophil/i, "BAS%"],
  [/esr/i, "ESR"],
  [/\bpt\b|prothrombin/i, "PT"],
  [/\binr\b/i, "INR"],
  [/aptt/i, "APTT"],
];

export function suggestChannelCode(name: string, shortCode?: string | null): string {
  for (const [re, code] of KNOWN) if (re.test(name)) return code;
  const sc = (shortCode ?? "").replace(/[^A-Za-z0-9%#-]/g, "").toUpperCase();
  if (sc) return sc.slice(0, 12);
  const words = name.replace(/\(.*?\)/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  return (words.length > 1 ? words.map((w) => w[0]).join("") : words[0]?.slice(0, 5) ?? "CH").toUpperCase().slice(0, 8);
}
