/**
 * Viacfarebná tlač: zákazník v 3D náhľade zafarbí jednotlivé časti modelu
 * (samostatné telesá v STL) farbami z palety. Pravidlá platia v prehliadači
 * aj na serveri pri objednávke.
 */
// Bez importov z lib/pricing a lib/print-options — pricing odtiaľto berie
// poplatok a kruhový import by pri štarte rozbil konštanty.

/** Najviac toľko rôznych farieb na jeden model (sloty AMS). */
export const MULTICOLOR_MAX_COLORS = 4;
/** Poplatok za viacfarebnú tlač — € bez DPH, raz za model (položku). */
export const MULTICOLOR_FEE_EUR = 10;
/** Viacfarebne tlačíme len PLA. */
export const MULTICOLOR_MATERIALS: readonly string[] = ["PLA"];
/** Viac častí by sa v náhľade nedalo rozumne klikať ani vyrobiť. */
export const MULTICOLOR_MAX_PARTS = 64;
/** Farby, ktorými sa dá farbiť (PLA na sklade v AMS). */
export const MULTICOLOR_COLORS: readonly string[] = ["black", "white", "gray", "red", "blue", "green", "purple", "orange", "yellow"];

export function multicolorAllowedFor(material: string): boolean {
  return MULTICOLOR_MATERIALS.includes(material);
}

/** Rôzne farby použité na modeli. */
export function distinctColors(partColors: readonly string[] | null | undefined): string[] {
  return Array.from(new Set((partColors ?? []).filter(Boolean)));
}

/** Je položka naozaj viacfarebná (aspoň dve rôzne farby)? */
export function isMulticolor(partColors: readonly string[] | null | undefined): boolean {
  return distinctColors(partColors).length >= 2;
}

/**
 * Kontrola na serveri. Vráti chybovú hlášku alebo null. Neplatné farby,
 * viac ako 4 farby, iný materiál ako PLA alebo podozrivo veľa častí
 * objednávku zastavia — nedalo by sa ju vyrobiť tak, ako ju zákazník videl.
 */
export function validatePartColors(
  material: string,
  partColors: unknown,
  knownColors: Record<string, unknown>
): string | null {
  if (partColors === undefined || partColors === null) return null;
  if (!Array.isArray(partColors)) return "Neplatné farby častí modelu.";
  if (partColors.length > MULTICOLOR_MAX_PARTS) return "Model má priveľa častí na viacfarebnú tlač.";
  if (partColors.some((c) => typeof c !== "string" || !(c in knownColors))) return "Neplatná farba časti modelu.";
  if (!isMulticolor(partColors as string[])) return null;
  if (!multicolorAllowedFor(material)) return "Viacfarebnú tlač robíme len z PLA.";
  if (distinctColors(partColors as string[]).length > MULTICOLOR_MAX_COLORS) {
    return `Na jednom modeli môžu byť najviac ${MULTICOLOR_MAX_COLORS} farby.`;
  }
  return null;
}

// ── Jedno teleso: farby podľa popisu zákazníka ─────────────────────────────
// Model, ktorý sa nedá rozdeliť na časti (alebo zákazník chce farby aj v rámci
// jednej časti): zákazník vyberie 2–4 farby a popíše, čo má byť akej farby.
// Farby priradíme plochám pri príprave tlače (viacfarebná tlačiareň).

export const COLOR_NOTE_MIN_CHARS = 5;
export const COLOR_NOTE_MAX_CHARS = 500;

type MulticolorConfig = { partColors?: unknown; manualColors?: unknown } | null | undefined;

function stringList(v: unknown): string[] | null {
  return Array.isArray(v) && v.every((c) => typeof c === "string") ? (v as string[]) : null;
}

/** Viacfarebná položka — farby častí z 3D náhľadu alebo farby podľa popisu. */
export function itemIsMulticolor(config: MulticolorConfig): boolean {
  return isMulticolor(stringList(config?.partColors)) || isMulticolor(stringList(config?.manualColors));
}

/** Farby podľa popisu (nie farby častí), inak null. */
export function manualColorsOf(config: MulticolorConfig): string[] | null {
  if (isMulticolor(stringList(config?.partColors))) return null;
  const list = stringList(config?.manualColors);
  return list && isMulticolor(list) ? distinctColors(list) : null;
}

/** Kontrola farieb podľa popisu na serveri. Vráti chybovú hlášku alebo null. */
export function validateManualColors(
  material: string,
  manualColors: unknown,
  colorNote: unknown,
  knownColors: Record<string, unknown>
): string | null {
  if (manualColors === undefined || manualColors === null) return null;
  const list = stringList(manualColors);
  if (!list || list.length > MULTICOLOR_MAX_COLORS * 2) return "Neplatné farby modelu.";
  if (list.some((c) => !(c in knownColors))) return "Neplatná farba modelu.";
  if (!isMulticolor(list)) return null;
  if (!multicolorAllowedFor(material)) return "Viacfarebnú tlač robíme len z PLA.";
  if (distinctColors(list).length > MULTICOLOR_MAX_COLORS) {
    return `Na jednom modeli môžu byť najviac ${MULTICOLOR_MAX_COLORS} farby.`;
  }
  const note = typeof colorNote === "string" ? colorNote.trim() : "";
  if (note.length < COLOR_NOTE_MIN_CHARS) return "Popíšte, ktorá časť modelu má byť akej farby.";
  if (note.length > COLOR_NOTE_MAX_CHARS) return `Popis farieb môže mať najviac ${COLOR_NOTE_MAX_CHARS} znakov.`;
  return null;
}
