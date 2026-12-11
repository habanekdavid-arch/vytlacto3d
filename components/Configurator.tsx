"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ColorPalette, { COLOR_LABELS } from "@/components/ColorPalette";
import { formatEur, addVat, vatAmount } from "@/lib/vat";
import { allowedColors, scaledGeometry } from "@/lib/pricing";
import { getColor } from "@/components/StlViewer";
import {
  COLOR_NOTE_MAX_CHARS,
  COLOR_NOTE_MIN_CHARS,
  MULTICOLOR_COLORS,
  MULTICOLOR_FEE_EUR,
  MULTICOLOR_MAX_COLORS,
  distinctColors,
  isMulticolor,
  multicolorAllowedFor,
} from "@/lib/multicolor";
import { useT } from "@/lib/i18n/client";
import type { TFunction } from "@/lib/i18n/config";


type Analysis = {
  volumeCm3: number;
  dimsXmm?: number;
  dimsYmm?: number;
  dimsZmm?: number;
  surfaceAreaCm2?: number;
  supportCm3?: number;
  printHeightMm?: number;
};

type Quote = {
  gramsPerPart: number;
  printTimeMinPerPart: number;
  materialCostPerPart: number;
  machineCostPerPart: number;
  subtotalPerPart: number;
  setupFee: number;
  productionSubtotal: number;
  quantityDiscountPct: number;
  quantityDiscountAmount: number;
  flexibleDiscountEur: number;
  multicolorFee?: number;
  modelFee?: number;
  drawingFee?: number;
  total: number;
  /** Len počas akcie (lib/promo). */
  promoPercent?: number;
  promoDiscountEur?: number;
  totalBeforePromo?: number;
};

export type ConfigState = {
  material: "PLA" | "PETG" | "ABS" | "PA6-CF";
  quality: "DRAFT" | "STANDARD" | "FINE";
  infillPct: number;
  color: string;
  quantity: number;
  scalePct: number;
  materialFlexible?: boolean;
  colorFlexible?: boolean;
  partColors?: string[];
  /** Farby podľa popisu (lib/multicolor): farby a popis, čo má byť akej farby. */
  manualColors?: string[];
  colorNote?: string;
};

export default function Configurator({
  analysis,
  initialConfig,
  onQuote,
  partColors,
  onPartColorsChange,
  fileKey,
}: {
  analysis: Analysis;
  initialConfig?: ConfigState;
  onQuote: (q: Quote, config: ConfigState) => void;
  /** Farby častí z 3D náhľadu (viacfarebná tlač) — vlastní ich stránka. */
  partColors?: string[];
  onPartColorsChange?: (colors: string[] | undefined) => void;
  /** Súbor položky — hotový model z katalógu má poplatok za model (počíta server). */
  fileKey?: string;
}) {
  const t = useT();
  const [config, setConfig] = useState<ConfigState>(
    initialConfig ?? {
      material: "PLA",
      quality: "STANDARD",
      infillPct: 20,
      color: "black",
      quantity: 1,
      scalePct: 100,
      materialFlexible: false,
      colorFlexible: false,
    }
  );

  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(false);

  // Viacfarebná tlač len z PLA; farby častí berieme vždy najnovšie, aby
  // neskoršia odpoveď na starší výpočet ceny neprepísala práve zafarbené časti.
  const partsMulticolor = isMulticolor(partColors) && multicolorAllowedFor(config.material);
  // Farby podľa popisu: len keď model nemá farby častí (napr. jedno teleso).
  const manualMode = !partsMulticolor && config.manualColors !== undefined && multicolorAllowedFor(config.material);
  const manualColors = manualMode ? distinctColors(config.manualColors) : [];
  const multicolor = partsMulticolor || (manualMode && manualColors.length >= 2);
  const [noteDraft, setNoteDraft] = useState(config.colorNote ?? "");
  // Popis sa do položky zapíše až po chvíli bez písania — inak by sa cena
  // prepočítavala pri každom písmene.
  useEffect(() => {
    if (noteDraft === (config.colorNote ?? "")) return;
    const id = setTimeout(() => setConfig((c) => ({ ...c, colorNote: noteDraft })), 500);
    return () => clearTimeout(id);
  }, [noteDraft, config.colorNote]);
  // Zafarbenie častí v 3D má prednosť pred farbami podľa popisu.
  useEffect(() => {
    if (partsMulticolor && config.manualColors !== undefined) {
      setConfig((c) => ({ ...c, manualColors: undefined, colorNote: undefined }));
    }
  }, [partsMulticolor, config.manualColors]);
  const toggleManualColor = (id: string) =>
    setConfig((c) => {
      const list = distinctColors(c.manualColors);
      const next = list.includes(id)
        ? list.filter((x) => x !== id)
        : list.length < MULTICOLOR_MAX_COLORS
          ? [...list, id]
          : list;
      return next.length ? { ...c, manualColors: next, color: next[0] } : c;
    });
  const partColorsRef = useRef(partColors);
  useEffect(() => {
    partColorsRef.current = partColors;
  }, [partColors]);
  const usedColors = distinctColors(partColors);

  // Všetky časti v jednej farbe = obyčajná jednofarebná tlač v tej farbe.
  const singleColor = partColors && usedColors.length === 1 ? usedColors[0] : null;
  useEffect(() => {
    if (!singleColor) return;
    if (singleColor === config.color) onPartColorsChange?.(undefined);
    else setConfig((c) => ({ ...c, color: singleColor }));
  }, [singleColor, config.color, onPartColorsChange]);

  const scaleFactor = config.scalePct / 100;

  // Závislosti sú čísla, nie objekt `analysis` — ten rodič pri každom
  // vykreslení vytvára nanovo a prepočet ceny by sa točil dookola.
  const { volumeCm3, surfaceAreaCm2, supportCm3, dimsZmm, printHeightMm } = analysis;
  const geometry = useMemo(
    () => scaledGeometry({ volumeCm3, surfaceAreaCm2, supportCm3, dimsZmm, printHeightMm }, config.scalePct),
    [volumeCm3, surfaceAreaCm2, supportCm3, dimsZmm, printHeightMm, config.scalePct]
  );

  const scaledDims = useMemo(() => ({
    x: (analysis.dimsXmm ?? 0) * scaleFactor,
    y: (analysis.dimsYmm ?? 0) * scaleFactor,
    z: (analysis.dimsZmm ?? 0) * scaleFactor,
  }), [analysis.dimsXmm, analysis.dimsYmm, analysis.dimsZmm, scaleFactor]);

  const payload = useMemo(
    () => ({
      volumeCm3: geometry.volumeCm3,
      surfaceAreaCm2: geometry.surfaceAreaCm2,
      supportCm3: geometry.supportCm3,
      heightMm: geometry.heightMm,
      material: config.material,
      quality: config.quality,
      infillPct: config.infillPct,
      color: config.color,
      quantity: config.quantity,
      scalePct: config.scalePct,
      materialFlexible: config.materialFlexible,
      colorFlexible: config.colorFlexible,
      multicolor,
      fileKey,
    }),
    [geometry, config, multicolor, fileKey]
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);

    fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then((r) => r.text().then((t) => ({ ok: r.ok, t })))
      .then(({ ok, t }) => {
        if (!alive) return;

        let j: any = null;

        try {
          j = JSON.parse(t);
        } catch {
          j = { error: t };
        }

        if (!ok) throw new Error(j.error || "Quote error");

        setQuote(j);
        const latest = partColorsRef.current;
        const latestParts = isMulticolor(latest) && multicolorAllowedFor(config.material) ? latest : undefined;
        const manual = !latestParts && config.manualColors !== undefined && multicolorAllowedFor(config.material);
        onQuote(j, {
          ...config,
          partColors: latestParts,
          manualColors: manual ? config.manualColors : undefined,
          colorNote: manual ? config.colorNote : undefined,
        });
      })
      .catch(() => {
        if (!alive) return;
        setQuote(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [payload, onQuote, config]);

  const infillChips = [10, 20, 35, 50];
  const scaleChips = [50, 75, 100, 125, 150, 200];

  return (
    <div className="mt-4 rounded-[32px] bg-white sm:mt-6 sm:p-6 sm:shadow-[0_18px_60px_rgba(0,0,0,0.06)]">
      {/* Na mobile ten istý nadpis už má „Krok 3“ nad konfigurátorom. */}
      <div className="hidden flex-wrap items-start justify-between gap-4 sm:flex">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-[#FFAE00]/15 px-3 py-1 text-xs font-bold text-neutral-800">
            <span className="h-2 w-2 rounded-full bg-[#FFAE00]" />
            {t("Online výpočet ceny")}
          </div>

          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-neutral-900">
            {t("Nastav parametre tlače")}
          </h2>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-neutral-600">
            {t("Vyber materiál, kvalitu, veľkosť modelu, výplň, farbu a počet kusov. Cena sa automaticky prepočíta vrátane DPH.")}
          </p>
        </div>

        <div className="rounded-full border border-neutral-200 bg-neutral-50 px-4 py-2 text-xs font-semibold text-neutral-600">
          {loading ? t("počítam cenu…") : t("cena aktuálna")}
        </div>
      </div>

      <div className="grid gap-4 sm:mt-6 md:grid-cols-3">
        <Field label={t("Materiál")} hint={t("Výber materiálu pre konkrétne použitie.")}>
          <select
            className="w-full rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-semibold text-neutral-900 outline-none transition focus:border-[#FFAE00]"
            value={config.material}
            onChange={(e) => {
              setConfig((c) => {
                const material = e.target.value as ConfigState["material"];
                // PA6-CF len v čiernej — inú farbu prepneme na prvú povolenú.
                const allowed = allowedColors(material);
                const color = allowed && !allowed.includes(c.color) ? allowed[0] : c.color;
                const manual = multicolorAllowedFor(material) ? {} : { manualColors: undefined, colorNote: undefined };
                return { ...c, material, color, ...manual };
              });
              if (!multicolorAllowedFor(e.target.value) && partColors) onPartColorsChange?.(undefined);
            }}
          >
            <option value="PLA">PLA</option>
            <option value="PETG">PETG</option>
            <option value="ABS">ABS</option>
            <option value="PA6-CF">PA6-CF</option>
          </select>
          {config.material === "PA6-CF" && (
            <p className="mt-2 text-xs leading-relaxed text-neutral-500">
              {t("Nylon s uhlíkovými vláknami — veľmi pevný, tuhý a tepelne odolný. Tlačíme ho len v čiernej farbe.")}
            </p>
          )}

          <FlexibleCheckbox
            label={t("Nezáleží mi na materiáli")}
            checked={!!config.materialFlexible}
            onChange={(checked) =>
              setConfig((c) => ({ ...c, materialFlexible: checked }))
            }
          />
        </Field>

        <Field label={t("Kvalita tlače")} hint={t("Vyššia kvalita = krajší povrch.")}>
          <div className="grid grid-cols-3 gap-2">
            <Seg
              active={config.quality === "DRAFT"}
              onClick={() => setConfig((c) => ({ ...c, quality: "DRAFT" }))}
            >
              {t("Rýchla")}
            </Seg>
            <Seg
              active={config.quality === "STANDARD"}
              onClick={() => setConfig((c) => ({ ...c, quality: "STANDARD" }))}
            >
              {t("Štandard")}
            </Seg>
            <Seg
              active={config.quality === "FINE"}
              onClick={() => setConfig((c) => ({ ...c, quality: "FINE" }))}
            >
              {t("Detailná")}
            </Seg>
          </div>
        </Field>

        <Field label={t("Počet kusov")} hint={t("Pri väčšom množstve sa ráta zľava.")}>
          <input
            className="w-full rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-semibold outline-none transition focus:border-[#FFAE00]"
            type="number"
            min={1}
            max={999}
            step={1}
            value={config.quantity}
            onChange={(e) =>
              setConfig((c) => ({
                ...c,
                quantity: Math.max(1, Math.floor(Number(e.target.value || 1))),
              }))
            }
            onKeyDown={(e) => {
              if (e.key === "." || e.key === ",") e.preventDefault();
            }}
          />
        </Field>

        <Field label={t("Veľkosť modelu")} hint={t("100 % = pôvodná veľkosť modelu.")}>
          <SliderBox
            value={config.scalePct}
            min={10}
            max={200}
            suffix="%"
            chips={scaleChips}
            onChange={(value) =>
              setConfig((c) => ({ ...c, scalePct: value }))
            }
          />
        </Field>

        <Field label={t("Výplň modelu")} hint={t("Maximum je 50 %. Vyššia výplň = vyššia pevnosť.")}>
          <SliderBox
            value={config.infillPct}
            min={5}
            max={50}
            suffix="%"
            chips={infillChips}
            onChange={(value) =>
              setConfig((c) => ({ ...c, infillPct: value }))
            }
          />
        </Field>

        <Field label={t("Farba")} hint={t("Reálna dostupnosť závisí od skladových zásob.")}>
          {partsMulticolor ? (
            <div className="rounded-2xl border border-[#FFAE00] bg-[#FFAE00]/10 px-4 py-3 text-xs text-neutral-700">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-neutral-900">{t("Viacfarebná tlač")}</span>
                <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold text-neutral-700">
                  +{formatEur(addVat(MULTICOLOR_FEE_EUR))}
                </span>
              </div>
              {/* Zmena celej farby naraz — na mobile sa časti v 3D ťažko trafia. */}
              <div className="mt-2 space-y-1.5">
                {usedColors.map((id) => (
                  <label key={id} className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-1.5">
                    <span
                      className={["h-4 w-4 shrink-0 rounded-full", id === "white" ? "border border-neutral-300" : ""].join(" ")}
                      style={{ background: getColor(id) }}
                    />
                    <span className="min-w-0 flex-1 text-[11px] text-neutral-500">
                      {t("Častí: {n}", { n: (partColors ?? []).filter((c) => c === id).length })}
                    </span>
                    <select
                      value={id}
                      onChange={(e) => {
                        const to = e.target.value;
                        if (to !== id) onPartColorsChange?.((partColors ?? []).map((c) => (c === id ? to : c)));
                      }}
                      aria-label={t("Farba tlače")}
                      className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-xs font-bold text-neutral-900 outline-none focus:border-[#FFAE00]"
                    >
                      {MULTICOLOR_COLORS.map((c) => (
                        <option key={c} value={c}>
                          {t(COLOR_LABELS[c] ?? c)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <p className="mt-2 leading-relaxed">
                {t("Tu zmeníte celú farbu naraz. Jednotlivé časti prefarbíte v 3D náhľade cez „Viac farieb“.")}
              </p>
              <button
                type="button"
                onClick={() => onPartColorsChange?.(undefined)}
                className="mt-2 font-bold text-neutral-900 underline decoration-[#FFAE00] decoration-2 underline-offset-4"
              >
                {t("Zrušiť viacfarebnú tlač")}
              </button>
            </div>
          ) : manualMode ? (
            <div className="rounded-2xl border border-[#FFAE00] bg-[#FFAE00]/10 px-4 py-3 text-xs text-neutral-700">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-neutral-900">{t("Viacfarebná tlač podľa popisu")}</span>
                <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold text-neutral-700">
                  +{formatEur(addVat(MULTICOLOR_FEE_EUR))}
                </span>
              </div>
              <p className="mt-1 leading-relaxed">
                {t("Vyberte 2 až {n} farby a popíšte, ktorá časť modelu má byť akej farby. Model vytlačíme na viacfarebnej tlačiarni.", { n: MULTICOLOR_MAX_COLORS })}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {MULTICOLOR_COLORS.map((id) => {
                  const idx = manualColors.indexOf(id);
                  const on = idx >= 0;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleManualColor(id)}
                      aria-pressed={on}
                      aria-label={t(COLOR_LABELS[id] ?? id)}
                      title={t(COLOR_LABELS[id] ?? id)}
                      className={[
                        "relative h-9 w-9 rounded-lg border transition",
                        id === "white" ? "border-neutral-300" : "border-black/10",
                        on ? "outline outline-2 outline-offset-1 outline-[#7C3AED]" : "opacity-80 hover:opacity-100",
                      ].join(" ")}
                      style={{ background: getColor(id) }}
                    >
                      {on && (
                        <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#7C3AED] text-[9px] font-bold text-white">
                          {idx + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 text-[11px] text-neutral-500">
                {t("Vybrané")}: {manualColors.map((id) => t(COLOR_LABELS[id] ?? id)).join(", ") || "—"} ({manualColors.length}/{MULTICOLOR_MAX_COLORS})
              </div>
              <textarea
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value.slice(0, COLOR_NOTE_MAX_CHARS))}
                rows={3}
                aria-label={t("Čo má byť akej farby?")}
                placeholder={t("Napr. telo oranžové, oči a ústa čierne, stopka zelená.")}
                className="mt-2 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#FFAE00]"
              />
              {manualColors.length < 2 ? (
                <p className="mt-1 font-semibold text-amber-700">{t("Vyberte aspoň 2 farby.")}</p>
              ) : noteDraft.trim().length < COLOR_NOTE_MIN_CHARS ? (
                <p className="mt-1 font-semibold text-amber-700">{t("Doplňte, ktorá časť má byť akej farby — bez popisu objednávku neodošleme.")}</p>
              ) : null}
              <p className="mt-2 leading-relaxed text-neutral-500">
                {t("3D náhľad ukazuje model v prvej farbe. Ak sa model dá rozdeliť na časti, môžete ich zafarbiť aj priamo v 3D náhľade cez „Viac farieb“.")}
              </p>
              <button
                type="button"
                onClick={() => {
                  setConfig((c) => ({ ...c, manualColors: undefined, colorNote: undefined }));
                  setNoteDraft("");
                }}
                className="mt-2 font-bold text-neutral-900 underline decoration-[#FFAE00] decoration-2 underline-offset-4"
              >
                {t("Zrušiť — jedna farba")}
              </button>
            </div>
          ) : (
            <>
            <ColorPalette
              value={config.color}
              onChange={(id) => setConfig((c) => ({ ...c, color: id }))}
              disabled={!!config.colorFlexible}
              allowed={allowedColors(config.material)}
            />

            {config.colorFlexible ? (
              <div className="mt-3 rounded-2xl bg-neutral-50 px-4 py-3 text-xs text-neutral-600">
                {t("Farbu vyberieme podľa aktuálnej dostupnosti.")}{" "}
                <span className="font-bold text-neutral-900">
                  {t("Farba modelu v 3D náhľade je len ilustračná.")}
                </span>
              </div>
            ) : (
              <div className="mt-3 rounded-2xl bg-neutral-50 px-4 py-3 text-xs text-neutral-600">
                {t("Vybraná farba:")}{" "}
                <span className="font-bold text-neutral-900">
                  {t(COLOR_LABELS[config.color] ?? config.color)}
                </span>
              </div>
            )}

            <FlexibleCheckbox
              label={t("Nezáleží mi na farbe")}
              checked={!!config.colorFlexible}
              onChange={(checked) =>
                setConfig((c) => ({ ...c, colorFlexible: checked }))
              }
            />

            {!config.colorFlexible && multicolorAllowedFor(config.material) && (
              <button
                type="button"
                onClick={() => setConfig((c) => ({ ...c, manualColors: [c.color] }))}
                className="mt-3 w-full rounded-2xl border border-dashed border-neutral-300 px-3 py-2.5 text-left text-xs font-semibold text-neutral-700 transition hover:border-[#FFAE00] hover:bg-[#FFAE00]/5"
              >
                {t("+ Chcem viac farieb na jednom diele")}
                <span className="mt-0.5 block font-normal text-neutral-500">
                  {t("Vyberiete farby a popíšete, čo má byť akej farby — vytlačíme na viacfarebnej tlačiarni.")}
                </span>
              </button>
            )}
            </>
          )}
        </Field>
      </div>

      {/* Cenový blok */}
      <div className="mt-6 rounded-[28px] bg-white p-5 shadow-[0_18px_50px_rgba(0,0,0,0.08)] border border-neutral-100 transition duration-300 hover:-translate-y-1 hover:shadow-[0_24px_60px_rgba(255,174,0,0.15)] hover:border-[#FFAE00]/40">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-neutral-500">
              {t("Cena výroby s DPH")}
            </div>
            {quote?.totalBeforePromo !== undefined && (
              <div className="mt-1 flex items-center gap-2 text-sm">
                <span className="text-neutral-400 line-through">{formatEur(addVat(quote.totalBeforePromo))}</span>
                <span className="rounded-full bg-[#FFAE00] px-2 py-0.5 text-xs font-extrabold text-black">
                  {t("Akcia")} −{quote.promoPercent} %
                </span>
              </div>
            )}
            <div className="mt-1 text-4xl font-extrabold tracking-tight text-neutral-900">
              {quote ? formatEur(addVat(quote.total)) : "—"}
            </div>
            <div className="mt-1 text-xs text-neutral-400">
              {t("Všetky ceny sú uvedené s DPH 23 %")}
            </div>
          </div>
          <div className="rounded-2xl bg-[#FFAE00] px-4 py-3 text-sm font-extrabold text-black">
            {loading ? t("Prepočítavam…") : t("Aktuálna cena")}
          </div>
        </div>

        {quote ? (
          <>
            {/* Rozpis DPH */}
            <div className="mt-5 rounded-[20px] bg-neutral-50 border border-neutral-100 p-4">
              <div className="text-xs font-bold uppercase tracking-wide text-neutral-400 mb-3">
                {t("Rozpis ceny")}
              </div>
              <div className="space-y-2">
                {(quote.modelFee ?? 0) > 0 && (
                  <>
                    <PriceLine
                      label={t("Poplatok za model")}
                      hint={t("hotový model z našej ponuky, raz za položku")}
                      value={`+${formatEur(addVat(quote.modelFee ?? 0))}`}
                    />
                    <div className="my-1 border-t border-neutral-200" />
                  </>
                )}
                {(quote.drawingFee ?? 0) > 0 && (
                  <>
                    <PriceLine
                      label={t("Model z výkresu")}
                      hint={t("vygenerovanie 3D modelu z technického výkresu, raz za položku")}
                      value={`+${formatEur(addVat(quote.drawingFee ?? 0))}`}
                    />
                    <div className="my-1 border-t border-neutral-200" />
                  </>
                )}
                {(quote.multicolorFee ?? 0) > 0 && (
                  <>
                    <PriceLine
                      label={t("Viacfarebná tlač")}
                      hint={t("{n} farby na modeli", { n: partsMulticolor ? usedColors.length : manualColors.length })}
                      value={`+${formatEur(addVat(quote.multicolorFee ?? 0))}`}
                    />
                    <div className="my-1 border-t border-neutral-200" />
                  </>
                )}
                {quote.flexibleDiscountEur > 0 && (
                  <>
                    <PriceLine
                      label={t("Zľava za flexibilitu materiálu/farby")}
                      value={`−${formatEur(addVat(quote.flexibleDiscountEur))}`}
                    />
                    <div className="my-1 border-t border-neutral-200" />
                  </>
                )}
                {quote.promoDiscountEur !== undefined && quote.promoDiscountEur > 0 && (
                  <>
                    <PriceLine
                      label={`${t("Akciová zľava")} −${quote.promoPercent} %`}
                      value={`−${formatEur(addVat(quote.totalBeforePromo ?? 0) - addVat(quote.total))}`}
                    />
                    <div className="my-1 border-t border-neutral-200" />
                  </>
                )}
                <PriceLine label={t("Základ bez DPH")} value={formatEur(quote.total)} />
                <PriceLine label={t("DPH 23 %")} value={formatEur(vatAmount(quote.total))} />
                <div className="my-1 border-t border-neutral-200" />
                <PriceLine label={t("Cena s DPH")} value={formatEur(addVat(quote.total))} bold />
              </div>
              <a
                href="/blog/co-ovplyvnuje-cenu-3d-tlace"
                target="_blank"
                className="mt-3 inline-block text-xs font-semibold text-neutral-500 underline decoration-[#FFAE00] decoration-2 underline-offset-4 hover:text-neutral-900"
              >
                {t("Z čoho sa skladá cena?")}
              </a>
            </div>

            {/* Technické detaily */}
            <div className="mt-3 rounded-[20px] bg-neutral-50 border border-neutral-100 p-4">
              <div className="text-xs font-bold uppercase tracking-wide text-neutral-400 mb-3">
                {t("Technické detaily")}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <TechLine
                  label={t("Cena za 1 model")}
                  value={formatEur(addVat(quote.subtotalPerPart))}
                />
                <TechLine
                  label={t("Hmotnosť / ks")}
                  value={formatWeight(quote.gramsPerPart)}
                />
                <TechLine
                  label={t("Hmotnosť celkom")}
                  value={formatWeight(quote.gramsPerPart * config.quantity)}
                />
                <TechLine
                  label={t("Čas tlače / ks")}
                  value={formatPrintTime(quote.printTimeMinPerPart, t)}
                />
                <TechLine
                  label={t("Čas tlače celkom")}
                  value={formatPrintTime(quote.printTimeMinPerPart * config.quantity, t)}
                />
                <TechLine label={t("Mierka")} value={`${config.scalePct} %`} />
                <TechLine
                  label={t("Množstevná zľava")}
                  value={quote.quantityDiscountPct > 0 ? `−${quote.quantityDiscountPct} %` : t("bez zľavy")}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="mt-5 text-sm text-neutral-400">
            {t("Nepodarilo sa vypočítať cenu.")}
          </div>
        )}
      </div>
    </div>
  );
}

function FlexibleCheckbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={[
        "mt-3 flex cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition",
        checked
          ? "border-[#FFAE00] bg-[#FFAE00]/10 text-neutral-900"
          : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300",
      ].join(" ")}
    >
      <div
        className={[
          "flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 transition-colors",
          checked ? "border-[#FFAE00] bg-[#FFAE00]" : "border-neutral-300 bg-white",
        ].join(" ")}
      >
        {checked && (
          <svg width="8" height="8" viewBox="0 0 12 12" fill="none">
            <path d="M2 6l3 3 5-5" stroke="black" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span>{label}</span>
      <span className="ml-auto rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold text-neutral-700">
        −1&nbsp;€
      </span>
    </label>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="group rounded-[26px] border border-neutral-200 bg-white p-4 shadow-sm transition duration-300 hover:-translate-y-1 hover:border-[#FFAE00]/50 hover:shadow-xl hover:shadow-[#FFAE00]/10">
      <div className="text-sm font-extrabold text-neutral-900">{label}</div>
      {hint ? (
        <div className="mt-1 min-h-[36px] text-xs leading-5 text-neutral-500">
          {hint}
        </div>
      ) : null}
      <div className="mt-3">{children}</div>
    </div>
  );
}

function Seg({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-2xl border px-3 py-3 text-xs font-bold transition duration-300",
        active
          ? "border-[#FFAE00] bg-[#FFAE00] text-black shadow-md shadow-[#FFAE00]/20"
          : "border-neutral-200 bg-white text-neutral-700 hover:-translate-y-0.5 hover:bg-neutral-50",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

function SliderBox({
  value,
  
  min,
  max,
  suffix,
  chips,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  suffix: string;
  chips: number[];
  onChange: (value: number) => void;
}) {
  return (
    <div className="rounded-2xl bg-neutral-50 p-4">
      <div className="flex items-center justify-between text-xs text-neutral-600">
        <span className="text-lg font-extrabold text-neutral-900">
          {value}
          {suffix}
        </span>
        <span>
          {min}
          {suffix} – {max}
          {suffix}
        </span>
      </div>

      <input
        className="mt-4 w-full accent-[#FFAE00]"
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />

      <div className="mt-4 flex flex-wrap gap-2">
        {chips.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => onChange(chip)}
            className={[
              "rounded-full border px-3 py-1.5 text-xs font-bold transition",
              value === chip
                ? "border-[#FFAE00] bg-[#FFAE00] text-black"
                : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-100",
            ].join(" ")}
          >
            {chip}
            {suffix}
          </button>
        ))}
      </div>
    </div>
  );
}

function formatWeight(grams: number): string {
  if (grams >= 1000) {
    return `${(grams / 1000).toFixed(2).replace(".", ",")} kg`;
  }
  return `${Math.round(grams)} g`;
}

function formatPrintTime(minutes: number, t: TFunction): string {
  const totalMin = Math.round(minutes);
  if (totalMin < 60) return `${totalMin} min`;
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${t("d")}`);
  if (hours > 0) parts.push(`${hours} ${t("hod")}`);
  if (mins > 0 && days === 0) parts.push(`${mins} min`);
  return parts.join(" ");
}

function PriceLine({ label, value, bold, hint }: { label: string; value: string; bold?: boolean; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={bold ? "text-sm font-extrabold text-black" : "text-sm text-black/70"}>
        {label}
        {hint && <span className="block text-[11px] leading-tight text-black/40">{hint}</span>}
      </span>
      <span className={bold ? "text-sm font-extrabold text-black" : "text-sm font-semibold text-black"}>{value}</span>
    </div>
  );
}

function TechLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-xl bg-white/30 px-3 py-2 dark:bg-white/5">
      <span className="text-xs text-black/60">{label}</span>
      <span className="text-xs font-bold text-black">{value}</span>
    </div>
  );
}