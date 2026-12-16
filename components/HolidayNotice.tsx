"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useLocale, useT } from "@/lib/i18n/client";
import { HOLIDAY_NOTICE } from "@/lib/holiday-notice";

const STORAGE_KEY = "vytlacto3d:holiday-notice-closed";

// Vločky: pevné polohy, aby sa server a prehliadač zhodli.
const FLAKES = [
  { left: 4, delay: 0, dur: 9, size: 10 },
  { left: 13, delay: 3.5, dur: 11, size: 7 },
  { left: 24, delay: 1.2, dur: 10, size: 9 },
  { left: 37, delay: 5, dur: 12, size: 6 },
  { left: 49, delay: 2.3, dur: 9.5, size: 8 },
  { left: 61, delay: 6.1, dur: 11.5, size: 10 },
  { left: 72, delay: 0.8, dur: 10.5, size: 7 },
  { left: 83, delay: 4.2, dur: 9, size: 9 },
  { left: 94, delay: 2.9, dur: 12.5, size: 6 },
];

function formatDate(iso: string, locale: string) {
  const [y, m, d] = iso.split("-").map(Number);
  // Angličtina po európsky (21/12/2026), nie americky 12/21/2026.
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
}

/**
 * Vianočný oznam nad navigáciou: úzka lišta, ktorá odroluje s obsahom
 * (nie je prilepená), takže na mobile nezakryje obrazovku. Dá sa zavrieť;
 * v administrácii sa nezobrazuje.
 */
export default function HolidayNotice() {
  const t = useT();
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === HOLIDAY_NOTICE.id) setClosed(true);
    } catch {}
  }, []);

  if (closed || pathname.startsWith("/admin")) return null;

  const close = () => {
    setClosed(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, HOLIDAY_NOTICE.id);
    } catch {}
  };

  return (
    <div
      role="region"
      aria-label={t("Oznam o sviatkoch")}
      className="relative overflow-hidden bg-gradient-to-r from-[#0b3b2b] via-[#14532d] to-[#7f1d1d] text-white"
    >
      {/* Padajúci sneh — len dekorácia, pri obmedzenom pohybe stojí. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {FLAKES.map((f, i) => (
          <span
            key={i}
            className="holiday-flake absolute -top-3 select-none text-white/70"
            style={{ left: `${f.left}%`, fontSize: f.size, animationDelay: `${f.delay}s`, animationDuration: `${f.dur}s` }}
          >
            ❄
          </span>
        ))}
      </div>

      <div className="relative mx-auto flex max-w-6xl items-center gap-3 px-4 py-2 sm:px-6 sm:py-2.5">
        <TreeIcon />
        <p className="min-w-0 flex-1 text-[12px] leading-snug sm:text-sm">
          <span className="font-extrabold text-[#FFD166]">
            {t("Od {from} do {to}", {
              from: formatDate(HOLIDAY_NOTICE.from, locale),
              to: formatDate(HOLIDAY_NOTICE.to, locale),
            })}
          </span>{" "}
          {t("objednávky prijímame, ich výroba však začne až v novom roku.")}{" "}
          <span className="text-white/80">{t("Ďakujeme za pochopenie a prajeme krásne sviatky!")}</span>
        </p>
        <button
          type="button"
          onClick={close}
          aria-label={t("Zavrieť")}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"
        >
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <line x1="1" y1="1" x2="13" y2="13" />
            <line x1="13" y1="1" x2="1" y2="13" />
          </svg>
        </button>
      </div>
    </div>
  );
}

function TreeIcon() {
  return (
    <svg viewBox="0 0 32 36" className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" aria-hidden="true">
      <path d="M16 2l2.1 4.3 4.7.7-3.4 3.3.8 4.7L16 12.8l-4.2 2.2.8-4.7L9.2 7l4.7-.7z" fill="#FFD166" />
      <path d="M16 9 7 21h4l-6 8h22l-6-8h4z" fill="#22c55e" />
      <path d="M16 9 7 21h4l-6 8h22l-6-8h4z" fill="url(#g)" opacity=".35" />
      <rect x="13.5" y="29" width="5" height="5" rx="1" fill="#92400e" />
      <circle cx="12" cy="24" r="1.4" fill="#ef4444" />
      <circle cx="20" cy="22" r="1.4" fill="#FFD166" />
      <circle cx="17" cy="26.5" r="1.4" fill="#60a5fa" />
      <circle cx="14.5" cy="18.5" r="1.2" fill="#fff" />
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
      </defs>
    </svg>
  );
}
