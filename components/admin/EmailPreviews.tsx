"use client";

import { useEffect, useState } from "react";

type Preview = { label: string; to: string; subject: string; html: string; replyTo?: string; attachments: string[]; error?: string; internal?: boolean };

/** Zoznam mailov vľavo, náhľad vpravo (počítač / mobil). */
export default function EmailPreviews() {
  const [items, setItems] = useState<Preview[] | null>(null);
  const [error, setError] = useState("");
  const [sel, setSel] = useState(0);
  const [mobile, setMobile] = useState(false);

  useEffect(() => {
    fetch("/api/admin/email-previews", { cache: "no-store" })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error || `Chyba ${r.status}`);
        setItems(j.previews);
      })
      .catch((e) => setError(String(e?.message ?? e)));
  }, []);

  if (error) return <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>;
  if (!items) return <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-sm text-neutral-500">Načítavam náhľady…</div>;

  const cur = items[sel];

  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      <nav className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible" aria-label="Zoznam e-mailov">
        {items.map((p, i) => (
          <button
            key={`${p.label}-${i}`}
            type="button"
            onClick={() => setSel(i)}
            className={[
              "shrink-0 rounded-xl border px-3 py-2 text-left text-sm transition lg:shrink",
              i === sel ? "border-[#FFAE00] bg-[#FFAE00]/10 font-bold text-neutral-900" : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50",
            ].join(" ")}
          >
            <div className="whitespace-nowrap lg:whitespace-normal">{p.label}</div>
            <div className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
              {p.error ? "chyba šablóny" : p.internal ? "pre vás (interný)" : "pre zákazníka"}
            </div>
          </button>
        ))}
      </nav>

      <section className="min-w-0 rounded-2xl border border-neutral-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-neutral-100 p-4">
          <dl className="grid min-w-0 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-neutral-500">Predmet</dt>
            <dd className="font-bold text-neutral-900">{cur.subject || "—"}</dd>
            <dt className="text-neutral-500">Komu</dt>
            <dd className="text-neutral-700">{cur.to || "—"}</dd>
            {cur.replyTo && (
              <>
                <dt className="text-neutral-500">Odpoveď na</dt>
                <dd className="text-neutral-700">{cur.replyTo}</dd>
              </>
            )}
            {cur.attachments.length > 0 && (
              <>
                <dt className="text-neutral-500">Prílohy</dt>
                <dd className="text-neutral-700">{cur.attachments.join(", ")}</dd>
              </>
            )}
          </dl>
          <div className="flex rounded-xl border border-neutral-200 p-0.5 text-xs font-bold">
            <button type="button" onClick={() => setMobile(false)} className={`rounded-lg px-3 py-1.5 ${!mobile ? "bg-neutral-900 text-white" : "text-neutral-600"}`}>
              Počítač
            </button>
            <button type="button" onClick={() => setMobile(true)} className={`rounded-lg px-3 py-1.5 ${mobile ? "bg-neutral-900 text-white" : "text-neutral-600"}`}>
              Mobil
            </button>
          </div>
        </div>
        {cur.error ? (
          <div className="p-4 text-sm text-red-700">{cur.error}</div>
        ) : (
          <div className="flex justify-center bg-neutral-100 p-4">
            {/* sandbox bez skriptov — HTML mailu sa len zobrazí */}
            <iframe
              title={`Náhľad: ${cur.label}`}
              srcDoc={cur.html}
              sandbox="allow-popups allow-popups-to-escape-sandbox"
              className="h-[75vh] rounded-xl border border-neutral-200 bg-white"
              style={{ width: mobile ? 390 : "100%", maxWidth: "100%" }}
            />
          </div>
        )}
      </section>
    </div>
  );
}
