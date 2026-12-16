/**
 * Oznam na vrchu webu: počas sviatkov objednávky prijímame, výroba začne
 * až v novom roku. Zobrazuje sa od nasadenia do konca `until`; potom sa sám
 * vypne. Na ďalšie sviatky stačí zmeniť dátumy (a `id`, aby sa ukázal aj
 * tým, čo minulý zavreli).
 */
export const HOLIDAY_NOTICE = {
  id: "vianoce-2026",
  /** Obdobie, ktoré oznam opisuje (bez výroby). */
  from: "2026-12-21",
  to: "2027-01-04",
  /** Do kedy sa oznam zobrazuje (slovenský čas, zimný = +01:00). */
  until: "2027-01-04T23:59:59+01:00",
};

export function holidayNoticeActive(now: Date = new Date()): boolean {
  return now.getTime() <= Date.parse(HOLIDAY_NOTICE.until);
}
