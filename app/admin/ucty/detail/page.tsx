import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { formatEur } from "@/lib/vat";
import { formatAccountDate as formatDate, loadAccounts, type Address } from "@/lib/admin-accounts";
import CopyField from "@/components/admin/CopyField";

export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = {
  PENDING: "Čaká na platbu",
  AWAITING_TRANSFER: "Čaká na prevod",
  PAID: "Zaplatená",
  IN_PRODUCTION: "Tlačí sa",
  SHIPPED: "Odoslaná",
  DELIVERED: "Doručená",
  CANCELLED: "Zrušená",
};

function addr(a: Address | null) {
  if (!a) return "";
  return [a.street, [a.zip, a.city].filter(Boolean).join(" "), a.country].filter(Boolean).join("\n");
}

/** Admin: detail klienta — všetky údaje ako kopírovacie políčka + jeho objednávky. */
export default async function AdminUcetDetailPage({ searchParams }: { searchParams: Promise<{ k?: string }> }) {
  if (!(await isAdminSession())) redirect("/");
  const key = String((await searchParams).k ?? "").trim().toLowerCase();
  if (!key) notFound();

  const { lists } = await loadAccounts("vsetci", undefined);
  const r = [...lists.vsetci, ...lists.admini].find((x) => x.key === key);
  if (!r) notFound();

  const [user, orders] = await Promise.all([
    r.userId
      ? prisma.user.findUnique({
          where: { id: r.userId },
          select: { contactPerson: true, vatPayer: true, shippingName: true, shippingContact: true },
        })
      : null,
    prisma.order.findMany({
      where: { OR: [...(r.userId ? [{ userId: r.userId }] : []), { customerEmail: { equals: r.email, mode: "insensitive" as const } }] },
      select: { id: true, orderNumber: true, status: true, createdAt: true, paidTotalEur: true, fileName: true, contactPerson: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const contactPerson = user?.contactPerson ?? orders.find((o) => o.contactPerson)?.contactPerson ?? null;
  const billingText = [r.company || r.name, addr(r.billing), r.ico && `IČO: ${r.ico}`, r.dic && `DIČ: ${r.dic}`, r.icDph && `IČ DPH: ${r.icDph}`]
    .filter(Boolean)
    .join("\n");

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 text-sm text-neutral-600 shadow-sm">
              <span className="inline-block h-2 w-2 rounded-full bg-[#FFAE00]" />
              Detail klienta
            </div>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-neutral-900">{r.company || r.name}</h1>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-bold">
              <span className={`rounded-full border px-2 py-0.5 ${r.hasAccount ? "border-green-600 bg-green-50 text-green-700" : "border-neutral-300 bg-neutral-100 text-neutral-600"}`}>
                {r.hasAccount ? "Účet" : "Bez účtu (údaje z poslednej objednávky)"}
              </span>
              {r.isCompany && <span className="rounded-full border border-blue-300 bg-blue-50 px-2 py-0.5 text-blue-700">Firma</span>}
              {user?.vatPayer && <span className="rounded-full border border-blue-300 bg-blue-50 px-2 py-0.5 text-blue-700">Platiteľ DPH</span>}
              {r.registeredAt && <span className="rounded-full border border-neutral-200 bg-white px-2 py-0.5 text-neutral-600">registrácia {formatDate(r.registeredAt)}</span>}
            </div>
          </div>
          <Link href="/admin/ucty" className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-semibold text-neutral-700 shadow-sm hover:bg-neutral-50">
            ← Účty
          </Link>
        </div>

        <section className="mb-4 rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-extrabold">Kontakt</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <CopyField label="Meno" value={r.name === "—" ? null : r.name} />
            <CopyField label="E-mail" value={r.email} />
            <CopyField label="Telefón" value={r.phone} />
            <CopyField label="Kontaktná osoba" value={contactPerson} />
          </div>
        </section>

        <section className="mb-4 rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-extrabold">Fakturačné a firemné údaje</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <CopyField label="Firma" value={r.company} />
            <CopyField label="IČO" value={r.ico} />
            <CopyField label="DIČ" value={r.dic} />
            <CopyField label="IČ DPH" value={r.icDph} />
            <CopyField label="Ulica" value={r.billing?.street} />
            <CopyField label="PSČ" value={r.billing?.zip} />
            <CopyField label="Mesto" value={r.billing?.city} />
            <CopyField label="Krajina" value={r.billing?.country} />
          </div>
          <div className="mt-4">
            <CopyField label="Všetko naraz (fakturačné údaje)" value={billingText} multiline />
          </div>
        </section>

        <section className="mb-4 rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-lg font-extrabold">Doručovacia adresa</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <CopyField label="Meno" value={user?.shippingName} />
            <CopyField label="Kontakt" value={user?.shippingContact} />
            <CopyField label="Ulica" value={r.shipping?.street} />
            <CopyField label="PSČ" value={r.shipping?.zip} />
            <CopyField label="Mesto" value={r.shipping?.city} />
            <CopyField label="Krajina" value={r.shipping?.country} />
          </div>
        </section>

        <section className="rounded-3xl border border-neutral-200 bg-white p-5 shadow-sm">
          <h2 className="mb-1 text-lg font-extrabold">Objednávky ({orders.length})</h2>
          <p className="mb-4 text-sm text-neutral-500">
            Odoslané: {r.placedCount} · zaplatené spolu {r.spentEur > 0 ? formatEur(r.spentEur) : "—"}
          </p>
          {orders.length ? (
            <ul className="divide-y divide-neutral-100">
              {orders.map((o) => (
                <li key={o.id}>
                  <Link href={`/admin/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm hover:text-[#b07a00]">
                    <span className="font-bold">#{o.orderNumber ?? o.id.slice(0, 8)}</span>
                    <span className="min-w-0 flex-1 truncate text-neutral-600">{o.fileName}</span>
                    <span className="text-neutral-500">{formatDate(o.createdAt)}</span>
                    <span className="w-28 text-right font-semibold">{o.paidTotalEur != null ? formatEur(o.paidTotalEur) : "—"}</span>
                    <span className="w-32 text-right text-xs font-semibold text-neutral-600">{STATUS[o.status] ?? o.status}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-neutral-400">Zatiaľ žiadne objednávky.</p>
          )}
        </section>
      </div>
    </main>
  );
}
