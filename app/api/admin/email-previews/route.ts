import { NextResponse } from "next/server";
import { isAdminSession } from "@/lib/admin-auth";
import { ADMIN_INBOX, captureMails } from "@/lib/mailer";
import { emailSamples } from "@/lib/email-samples";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin: náhľady všetkých mailov — rovnaké šablóny ako ostré maily, so
 * vzorovými dátami. NIČ sa neodosiela (lib/mailer captureMails).
 */
export async function GET() {
  if (!(await isAdminSession())) return NextResponse.json({ error: "Nemáte prístup." }, { status: 403 });
  const previews: { label: string; to: string; subject: string; html: string; replyTo?: string; attachments: string[]; error?: string }[] = [];
  for (const sample of emailSamples("zakaznik@example.com")) {
    try {
      const mails = await captureMails(sample.send);
      for (const m of mails) previews.push({ label: sample.label, ...m });
      if (!mails.length) previews.push({ label: sample.label, to: "", subject: "", html: "", attachments: [], error: "Šablóna nevytvorila žiadny mail." });
    } catch (e) {
      previews.push({ label: sample.label, to: "", subject: "", html: "", attachments: [], error: String((e as Error)?.message ?? e).slice(0, 300) });
    }
  }
  const inbox = String(ADMIN_INBOX)
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
  return NextResponse.json({
    previews: previews.map((p) => ({ ...p, internal: inbox.some((a) => p.to.toLowerCase().includes(a)) })),
  });
}
