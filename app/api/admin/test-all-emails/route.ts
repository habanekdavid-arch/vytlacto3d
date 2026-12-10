import { NextRequest, NextResponse } from "next/server";
import { activeAdminEmails } from "@/lib/admin-auth";
import { getSafeServerSession } from "@/lib/session";
import { ADMIN_INBOX, mailConfigSummary, mailErrorHint, withSubjectPrefix } from "@/lib/mailer";
import { emailSamples } from "@/lib/email-samples";

export const runtime = "nodejs";
// Pätnásť správ po jednej cez SMTP sa do predvoleného limitu nezmestí.
export const maxDuration = 300;

/** Prefix predmetu, aby sa vzorky dali v schránke vyfiltrovať. */
const SUBJECT_PREFIX = "VytlacTo3D TEST — ";

/**
 * Rozpošle po jednej vzorke od každého typu mailu, ktorý web posiela.
 * Používa skutočné šablóny s vymyslenými dátami — čo príde do schránky, je
 * presne to, čo dostane zákazník. Odosiela sa po jednom a chyba jednej vzorky
 * nezastaví ostatné, aby výsledok povedal, ktoré šablóny prešli a ktoré nie.
 */
export async function POST(req: NextRequest) {
  const session = await getSafeServerSession();
  const userEmail = String((session?.user as any)?.email ?? "").toLowerCase();
  const adminEmails = await activeAdminEmails();

  if (!userEmail || !adminEmails.includes(userEmail)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({} as { to?: string }));
  const to = String(body?.to ?? "").trim() || ADMIN_INBOX;

  // Šablóny adminových mailov (notifikácia o objednávke, kontaktný formulár)
  // si príjemcu určujú samy — idú na ADMIN_INBOX bez ohľadu na `to`.
  const samples = emailSamples(to);

  const results: { label: string; ok: boolean; error?: string }[] = [];

  await withSubjectPrefix(SUBJECT_PREFIX, async () => {
    for (const sample of samples) {
      try {
        await sample.send();
        results.push({ label: sample.label, ok: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Vzorový mail "${sample.label}" zlyhal:`, err);
        // Odpoveď SMTP serveru býva na niekoľko obrazoviek; do JSONu patrí
        // len toľko, aby sa dal problém rozpoznať — zvyšok je v logoch.
        const hint = mailErrorHint(err);
        results.push({
          label: sample.label,
          ok: false,
          error: message.slice(0, 300) + (hint ? `\n→ ${hint}` : ""),
        });
      }
    }
  });

  const failed = results.filter((r) => !r.ok);

  return NextResponse.json(
    {
      ok: failed.length === 0,
      to,
      subjectPrefix: SUBJECT_PREFIX,
      sent: results.length - failed.length,
      failed: failed.length,
      results,
      config: mailConfigSummary(),
    },
    { status: failed.length === 0 ? 200 : 207 }
  );
}
