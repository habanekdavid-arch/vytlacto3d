"use client";

import { useState } from "react";

/** Údaj s tlačidlom na skopírovanie jedným klikom (administrácia). */
export default function CopyField({ label, value, multiline = false }: { label: string; value: string | null | undefined; multiline?: boolean }) {
  const [copied, setCopied] = useState(false);
  const v = (value ?? "").trim();
  async function copy() {
    if (!v) return;
    try {
      await navigator.clipboard.writeText(v);
    } catch {
      // Starší prehliadač / bez oprávnenia — záloha cez dočasné pole.
      const ta = document.createElement("textarea");
      ta.value = v;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 flex items-stretch gap-1.5">
        <div
          className={[
            "min-w-0 flex-1 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm",
            v ? "text-neutral-900" : "text-neutral-400",
            multiline ? "whitespace-pre-line" : "truncate",
          ].join(" ")}
          title={v || undefined}
        >
          {v || "—"}
        </div>
        <button
          type="button"
          onClick={copy}
          disabled={!v}
          aria-label={`Kopírovať: ${label}`}
          className={[
            "shrink-0 rounded-xl border px-3 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-30",
            copied ? "border-green-300 bg-green-50 text-green-700" : "border-neutral-200 bg-white text-neutral-700 hover:border-[#FFAE00] hover:bg-[#FFAE00]/10",
          ].join(" ")}
        >
          {copied ? "Skopírované ✓" : "Kopírovať"}
        </button>
      </div>
    </div>
  );
}
