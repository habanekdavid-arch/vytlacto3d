import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { isAdminSession } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { getLocalFilePath } from "@/lib/storage";
import { contentDisposition } from "@/lib/http-filename";
import { buildFlowiiZakazka } from "@/lib/flowii/zakazka";
import { readFlowiiZakazkaSerial } from "@/lib/flowii/sync";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Admin: ZIP so zložkou „1_administrativa“ a modelmi pomenovanými
 * „<číslo zákazky FLOWii>_<meno klienta>_<názov súboru>“
 * (napr. 1_administrativa/4669_Jozef Staš_msi_20261221-04_konzola.stl),
 * ZIP sa volá rovnako (4669_Jozef Staš_msi_20261221-04_konzola.zip).
 */

const FOLDER = "1_administrativa";

/** Znaky, ktoré Windows v názve súboru nedovolí. Diakritika a medzery ostávajú. */
function safePart(v: string): string {
  return v.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim();
}

async function readFileBytes(fileKey: string): Promise<Buffer> {
  if (fileKey.startsWith("http://") || fileKey.startsWith("https://")) {
    const res = await fetch(fileKey, { cache: "no-store" });
    if (!res.ok) throw new Error(`Súbor ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  const fs = await import("fs/promises");
  return fs.readFile(getLocalFilePath(fileKey));
}

function message(text: string, status: number) {
  return new NextResponse(
    `<!doctype html><meta charset="utf-8"><body style="font-family:Arial,sans-serif;padding:32px"><h2>${text}</h2><p><a href="javascript:history.back()">← Späť</a></p>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminSession())) return NextResponse.json({ error: "Nemáte prístup." }, { status: 403 });
  const { id } = await params;

  const order = await prisma.order.findUnique({
    where: { id },
    include: { orderItems: { orderBy: { createdAt: "asc" } }, user: { select: { name: true } } },
  });
  if (!order) return message("Objednávka neexistuje.", 404);

  const sync = await prisma.flowiiSync.findUnique({ where: { orderId: id } }).catch(() => null);
  if (!sync?.flowiiOrderId) return message("Objednávka ešte nemá zákazku vo FLOWii — číslo zákazky nie je známe.", 409);
  let serial: string | null = null;
  try {
    serial = await readFlowiiZakazkaSerial(String(sync.flowiiOrderId));
  } catch (e) {
    console.error("flowii-zip: serial", e);
  }
  if (!serial) return message("Číslo zákazky sa z FLOWii nepodarilo načítať. Skúste to o chvíľu znova.", 502);

  // Meno klienta rovnako ako partner vo FLOWii: firma = názov firmy, inak meno a priezvisko.
  const partner = buildFlowiiZakazka(order, { accountName: order.user?.name }).partner;
  const client = safePart(partner.name || [partner.firstName, partner.lastName].filter(Boolean).join(" ") || "klient");

  const files = order.orderItems.length > 0 ? order.orderItems : [{ fileKey: order.fileKey, fileName: order.fileName }];
  const zip = new JSZip();
  const used = new Set<string>();
  const failed: string[] = [];
  for (const f of files) {
    let name = `${safePart(serial)}_${client}_${safePart(f.fileName) || "model.stl"}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = name.replace(/(\.[^.]+)?$/, (ext) => ` (${n})${ext}`);
    used.add(name.toLowerCase());
    try {
      zip.file(`${FOLDER}/${name}`, await readFileBytes(f.fileKey));
    } catch (e) {
      console.error("flowii-zip: file", f.fileKey, e);
      failed.push(f.fileName);
    }
  }
  if (!Object.values(zip.files).some((f) => !f.dir)) return message("Žiadny model sa nepodarilo načítať.", 500);

  // Názov ZIP = celý názov ako pri modeli (bez prípony), pri viacerých modeloch podľa prvého.
  const firstFile = safePart(files[0]?.fileName ?? "").replace(/\.[^.]+$/, "") || "model";
  const zipBase = `${safePart(serial)}_${client}_${firstFile}`;
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": contentDisposition("attachment", `${zipBase}.zip`),
      ...(failed.length ? { "X-Failed-Files": encodeURIComponent(failed.join(", ")) } : {}),
    },
  });
}
