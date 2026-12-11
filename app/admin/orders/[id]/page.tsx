import { redirect } from "next/navigation";
import { activeAdminEmails } from "@/lib/admin-auth";
import { getSafeServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { healStripeShippingAddress } from "@/lib/order-fulfillment";
import { formatEur, addVat, vatAmount, formatPaidTotal } from "@/lib/vat";
import CopyOrderButton from "@/components/CopyOrderButton";
import AdminStatusChanger from "@/components/AdminStatusChanger";
import Fold from "@/components/admin/Fold";
import ResendOrderEmails from "@/components/admin/ResendOrderEmails";
import { DRAWING_MODEL_PREFIX, isOurBlobUrl } from "@/lib/drawing-model";
import EditableField from "@/components/EditableField";
import ModelPreviewButton from "@/components/ModelPreviewButton";
import ModelPreviewAllButton from "@/components/ModelPreviewAllButton";
import { formatDateSK } from "@/lib/formatDate";
import { buildOrderCopyText } from "@/lib/order-copy-text";
import { buildFlowiiZakazka, type FlowiiZakazkaDraft } from "@/lib/flowii/zakazka";
import { getFlowiiSyncStatus, isFlowiiAutoEnabled, isFlowiiConfigured, type FlowiiSyncRow } from "@/lib/flowii/sync";
import FlowiiActions from "@/components/FlowiiActions";
import FlowiiInvoiceProbe from "@/components/admin/FlowiiInvoiceProbe";
import PacketaLabelPanel from "@/components/admin/PacketaLabelPanel";
import { PacketaLogo } from "@/components/admin/PacketaIcon";
import { isPacketaConfigured } from "@/lib/packeta/client";
import { DEFAULT_PARCEL_CM, buildPacketDraft, getPacketaShipment, type PacketDraft } from "@/lib/packeta/shipment";
import {
  COLOR_OPTIONS,
  MATERIAL_OPTIONS,
  QUALITY_OPTIONS,
  colorLabel,
  colorSummary,
  materialLabel,
  multicolorParts,
  partColorsLabel,
  colorNoteLabel,
  qualityLabel,
} from "@/lib/print-options";

export const dynamic = "force-dynamic";

const STATUS_LABEL_SK: Record<string, string> = {
  PENDING: "Čaká na platbu",
  AWAITING_TRANSFER: "Čaká na prevod",
  PAID: "Zaplatená",
  IN_PRODUCTION: "V produkcii",
  SHIPPED: "Odoslaná",
  DELIVERED: "Doručená",
  CANCELLED: "Zrušená",
};

function getValue(value: any) {
  if (value === null || value === undefined || value === "") return "";
  return String(value);
}

function formatJson(value: any) {
  if (!value) return "—";
  return JSON.stringify(value, null, 2);
}

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSafeServerSession();
  const sessionUser = session?.user as { email?: string | null } | undefined;

  const adminEmails = await activeAdminEmails();

  const userEmail = String(sessionUser?.email ?? "").toLowerCase();

  if (!userEmail || !adminEmails.includes(userEmail)) {
    redirect("/");
  }

  const { id } = await params;

  // Staršie platby kartou nemajú uloženú doručovaciu adresu zo Stripe — doplň ju.
  const healFields = await prisma.order.findUnique({
    where: { id },
    select: { id: true, status: true, stripeSessionId: true, shippingAddress: true, deliveryAddress: true },
  });
  if (healFields) await healStripeShippingAddress(stripe, healFields);

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      orderItems: { orderBy: { createdAt: "asc" } },
      user: { select: { name: true } },
    },
  });

  if (!order) {
    redirect("/admin/orders");
  }

  const analysis = (order.analysis ?? {}) as Record<string, any>;
  const config = (order.config ?? {}) as Record<string, any>;
  const pricing = (order.pricing ?? {}) as Record<string, any>;

  const shippingCost = (order.shippingCost ?? {}) as Record<string, any>;
  const rawDelivery = (order.deliveryAddress ?? {}) as Record<string, any>;
  const rawShipping = (order.shippingAddress ?? {}) as Record<string, any>;
  const billingAddress = (order.billingAddress ?? {}) as Record<string, any>;

  const total =
    typeof order.paidTotalEur === "number"
      ? order.paidTotalEur
      : typeof pricing.total === "number"
      ? pricing.total
      : null;

  const shippingCostEur =
    typeof shippingCost.amount === "number" ? shippingCost.amount / 100 : null;

  const packetDraft = buildPacketDraft(order);
  const packetaShipment = await getPacketaShipment(order.id);

  const copyText = buildOrderCopyText(order);
  const flowiiSync = await getFlowiiSyncStatus(order.id);
  const flowiiDraft = buildFlowiiZakazka(order, {
    accountName: order.user?.name,
    now: flowiiSync?.createdAt,
  });

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-6 text-neutral-900 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <a
          href="/admin/orders"
          className="mb-4 inline-flex rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
        >
          ← Späť na objednávky
        </a>

        {/* Hlavička — jeden riadok s tým najdôležitejším */}
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-neutral-200 bg-white px-4 py-3">
          <h1 className="text-xl font-extrabold tracking-tight">{order.orderNumber ?? order.fileName}</h1>
          <span className="rounded-full border border-neutral-300 bg-neutral-100 px-2.5 py-0.5 text-xs font-bold text-neutral-800">
            {STATUS_LABEL_SK[order.status] ?? order.status}
          </span>
          <span className="text-sm font-semibold">{total !== null ? formatPaidTotal(total) : "—"}</span>
          <span className="text-xs text-neutral-500">{formatDateSK(order.createdAt)}</span>
          <span className="min-w-0 truncate text-xs text-neutral-500">{order.customerEmail ?? ""}</span>
          <span className="ml-auto break-all font-mono text-[11px] text-neutral-400">{order.id}</span>
        </div>

          {config.allowModelAdjustments && (
            <div className="mb-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4">
              <div className="text-sm font-extrabold text-amber-900">
                ⚠ Zákazník súhlasí s miernou úpravou modelu
              </div>
              <div className="mt-1 text-sm text-amber-800">
                Model môžeme mierne upraviť, ak to zlepší kvalitu tlače — zákazník to pri objednávke dobrovoľne odsúhlasil.
              </div>
            </div>
          )}

          {typeof pricing.promoPercent === "number" && (
            <div className="mb-3 rounded-2xl border border-[#FFAE00] bg-[#FFAE00]/10 px-5 py-4 text-sm">
              <span className="font-extrabold text-neutral-900">Akciová zľava −{pricing.promoPercent} %</span>
              <span className="ml-2 text-neutral-700">(ceny nižšie sú už po zľave)</span>
            </div>
          )}

          {typeof pricing.couponCode === "string" && (
            <div className="mb-3 rounded-2xl border border-[#FFAE00] bg-[#FFAE00]/10 px-5 py-4 text-sm">
              <span className="font-extrabold text-neutral-900">Zľavový kupón {pricing.couponCode}</span>
              <span className="ml-2 text-neutral-700">
                −{pricing.couponPercent} % z výroby (ceny nižšie sú už po zľave)
              </span>
            </div>
          )}


        <PriceBreakdown
          items={
            order.orderItems.length > 0
              ? order.orderItems.map((item) => ({ name: item.fileName, config: item.config, pricing: item.pricing }))
              : [{ name: order.fileName, config: order.config, pricing: order.pricing }]
          }
          shippingCostEur={shippingCostEur}
          paidTotalEur={typeof order.paidTotalEur === "number" ? order.paidTotalEur : null}
          shippingMethod={order.shippingMethod}
        />

        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          <Fold title="Stav objednávky" summary={STATUS_LABEL_SK[order.status] ?? order.status}>
          <div>
            <AdminStatusChanger orderId={order.id} currentStatus={order.status} />
          </div>
          </Fold>
          <Fold title="Súhrn, ceny a súbory" summary={`${total !== null ? formatPaidTotal(total) : "—"} · ${order.shippingMethod ?? "—"}`}>
          <div className="grid gap-3 md:grid-cols-4">
            <InfoCard label="Vytvorené" value={formatDateSK(order.createdAt)} />
            <InfoCard
              label="Celkom zaplatené"
              value={total !== null ? formatPaidTotal(total) : "—"}
            />
            <InfoCard label="Doprava" value={order.shippingMethod ?? "—"} />
            <InfoCard
              label="Cena dopravy"
              value={shippingCostEur !== null ? formatPaidTotal(shippingCostEur) : "—"}
            />
          </div>

          {/* Show DPH breakdown only when no orderItems panel (which already shows it per-model) */}
          {typeof pricing.total === "number" && order.orderItems.length === 0 && (
            <div className="mt-4 rounded-2xl bg-neutral-50 px-5 py-4 text-sm">
              <div className="text-xs font-bold uppercase tracking-wide text-neutral-500 mb-3">
                Rozpis DPH (výroba)
              </div>
              <div className="grid grid-cols-3 gap-2 text-neutral-700">
                <span>Základ bez DPH</span>
                <span className="col-span-2 font-semibold">{formatEur(pricing.total)}</span>
                <span>DPH 23 %</span>
                <span className="col-span-2 font-semibold">{formatEur(vatAmount(pricing.total))}</span>
                <span className="font-bold text-neutral-900">Výroba s DPH</span>
                <span className="col-span-2 font-bold text-neutral-900">{formatEur(addVat(pricing.total))}</span>
                {shippingCostEur !== null && (
                  <>
                    <span>Doprava s DPH</span>
                    <span className="col-span-2 font-semibold">{formatPaidTotal(shippingCostEur)}</span>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <ModelPreviewButton
              fileKey={order.fileKey}
              fileName={order.fileName}
              scalePct={config.scalePct}
              colorId={config.color}
              partColors={multicolorParts(config) ?? undefined}
              label={order.orderItems.length > 1 ? "👁 Náhľad 1. modelu" : "👁 3D náhľad"}
            />

            <a
              href={`/api/file?key=${encodeURIComponent(order.fileKey)}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-2xl border border-neutral-200 bg-white px-5 py-3 text-sm font-bold text-neutral-900 shadow-sm transition hover:bg-neutral-50"
            >
              Otvoriť model
            </a>

            <a
              href={`/api/file?key=${encodeURIComponent(order.fileKey)}`}
              download
              className="rounded-2xl bg-[#FFAE00] px-5 py-3 text-sm font-bold text-black shadow-sm transition hover:opacity-90"
            >
              {order.orderItems.length > 1 ? "Stiahnuť 1. model" : "Stiahnuť model"}
            </a>

            {order.orderItems.length > 1 && (
              <>
                <a
                  href={`/api/admin/orders/${order.id}/download-all`}
                  className="rounded-2xl bg-black px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:opacity-90"
                >
                  Stiahnuť všetky modely ({order.orderItems.length}) — ZIP
                </a>

                <ModelPreviewAllButton
                  items={order.orderItems.map((item) => {
                    const itemConfig = item.config as Record<string, any>;
                    return {
                      fileKey: item.fileKey,
                      fileName: item.fileName,
                      scalePct: itemConfig?.scalePct,
                      colorId: itemConfig?.color,
                      partColors: multicolorParts(itemConfig) ?? undefined,
                    };
                  })}
                  className="rounded-2xl border border-neutral-200 bg-white px-5 py-3 text-sm font-bold text-neutral-900 shadow-sm transition hover:bg-neutral-50"
                />
              </>
            )}

            <CopyOrderButton text={copyText} />
          </div>

          </Fold>
          <Fold title="Zákazník a firma" summary={order.customerEmail ?? "—"}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Zákazník">
            <InfoCard
              label="Meno"
              value={rawDelivery.name ?? rawShipping.name ?? billingAddress.name ?? "—"}
            />
            <EditableField orderId={order.id} label="Email" value={order.customerEmail ?? ""} field="customerEmail" />
            <EditableField orderId={order.id} label="Telefón" value={order.phone ?? ""} field="phone" />
            <InfoCard
              label="Typ účtu"
              value={
                order.accountType === "COMPANY"
                  ? "Firma"
                  : order.accountType === "PERSON"
                  ? "Súkromná osoba"
                  : "—"
              }
            />
            <EditableField orderId={order.id} label="Kontaktná osoba" value={order.contactPerson ?? ""} field="contactPerson" />
            <EditableField orderId={order.id} label="Názov súboru" value={order.fileName ?? ""} field="fileName" />
            <EditableField orderId={order.id} label="Spôsob dopravy" value={order.shippingMethod ?? ""} field="shippingMethod" />
          </Panel>

          <Panel title="Firemné údaje">
            <EditableField orderId={order.id} label="Názov spoločnosti" value={order.companyName ?? ""} field="companyName" />
            <EditableField orderId={order.id} label="IČO" value={order.ico ?? ""} field="ico" />
            <EditableField orderId={order.id} label="DIČ" value={order.dic ?? ""} field="dic" />
            <EditableField orderId={order.id} label="IČ DPH" value={order.icDph ?? ""} field="icDph" />
          </Panel>
        </div>
          </Fold>
          <Fold title="E-maily k objednávke" summary="poslať znova">
            <ResendOrderEmails
              orderId={order.id}
              customerEmail={order.customerEmail ?? null}
              paid={!["PENDING", "AWAITING_TRANSFER", "CANCELLED"].includes(order.status)}
            />
          </Fold>
          <Fold title="Adresy">
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Dodacia adresa zo Stripe">
            <EditableField orderId={order.id} label="Meno" value={getValue(rawShipping.name)} jsonField="shippingAddress" jsonKey="name" />
            <EditableField orderId={order.id} label="Telefón" value={getValue(rawShipping.phone)} jsonField="shippingAddress" jsonKey="phone" />
            <EditableField orderId={order.id} label="Ulica" value={getValue(rawShipping.street ?? rawShipping.line1)} jsonField="shippingAddress" jsonKey="street" />
            <EditableField orderId={order.id} label="Doplnenie adresy" value={getValue(rawShipping.line2)} jsonField="shippingAddress" jsonKey="line2" />
            <EditableField orderId={order.id} label="Mesto" value={getValue(rawShipping.city)} jsonField="shippingAddress" jsonKey="city" />
            <EditableField orderId={order.id} label="PSČ" value={getValue(rawShipping.zip ?? rawShipping.postal_code)} jsonField="shippingAddress" jsonKey="zip" />
            <EditableField orderId={order.id} label="Krajina" value={getValue(rawShipping.country)} jsonField="shippingAddress" jsonKey="country" />
          </Panel>

          <Panel title="Dodacia adresa z účtu">
            <EditableField orderId={order.id} label="Názov" value={getValue(rawDelivery.name)} jsonField="deliveryAddress" jsonKey="name" />
            <EditableField orderId={order.id} label="Kontaktná osoba" value={getValue(rawDelivery.contact)} jsonField="deliveryAddress" jsonKey="contact" />
            <EditableField orderId={order.id} label="Ulica" value={getValue(rawDelivery.street)} jsonField="deliveryAddress" jsonKey="street" />
            <EditableField orderId={order.id} label="Mesto" value={getValue(rawDelivery.city)} jsonField="deliveryAddress" jsonKey="city" />
            <EditableField orderId={order.id} label="PSČ" value={getValue(rawDelivery.zip)} jsonField="deliveryAddress" jsonKey="zip" />
            <EditableField orderId={order.id} label="Krajina" value={getValue(rawDelivery.country)} jsonField="deliveryAddress" jsonKey="country" />
          </Panel>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Panel title="Fakturačná adresa z účtu">
            <EditableField orderId={order.id} label="Ulica" value={getValue(billingAddress.street)} jsonField="billingAddress" jsonKey="street" />
            <EditableField orderId={order.id} label="Mesto" value={getValue(billingAddress.city)} jsonField="billingAddress" jsonKey="city" />
            <EditableField orderId={order.id} label="PSČ" value={getValue(billingAddress.zip)} jsonField="billingAddress" jsonKey="zip" />
            <EditableField orderId={order.id} label="Krajina" value={getValue(billingAddress.country)} jsonField="billingAddress" jsonKey="country" />
          </Panel>
        </div>
          </Fold>
          {order.orderItems.length > 0 && (
          <Fold title={`Modely v objednávke (${order.orderItems.length})`}>
          <div>
            <div className="space-y-3">
              {order.orderItems.map((item, idx) => {
                const ic = item.config as Record<string, any>;
                const ip = item.pricing as Record<string, any>;
                const ia = item.analysis as Record<string, any>;
                return (
                  <div key={item.id} className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#FFAE00] text-xs font-bold text-black">{idx + 1}</span>
                      <span className="font-semibold text-neutral-900">{item.fileName}</span>

                      <ModelPreviewButton
                        fileKey={item.fileKey}
                        fileName={item.fileName}
                        scalePct={ic.scalePct}
                        colorId={ic.color}
                        partColors={multicolorParts(ic) ?? undefined}
                        label="👁 Náhľad"
                        className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-bold text-neutral-900 shadow-sm transition hover:bg-neutral-50"
                      />
                      <a
                        href={`/api/file?key=${encodeURIComponent(item.fileKey)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-bold text-neutral-900 shadow-sm transition hover:bg-neutral-50"
                      >
                        Otvoriť
                      </a>
                      <a
                        href={`/api/file?key=${encodeURIComponent(item.fileKey)}`}
                        download
                        className="rounded-full bg-[#FFAE00] px-3 py-1 text-xs font-bold text-black shadow-sm transition hover:opacity-90"
                      >
                        Stiahnuť
                      </a>

                      {typeof ip.total === "number" && (
                        <span className="ml-auto text-sm font-extrabold text-neutral-900">{formatEur(ip.total)} bez DPH → {formatEur(addVat(ip.total))} s DPH</span>
                      )}
                    </div>
                    {ic?.protectedFile && (
                      <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-neutral-900 px-3 py-1 text-xs font-bold text-white">
                        🔒 Z chráneného súboru .v3d (admin → Chránené súbory)
                      </div>
                    )}
                    <SourceOfModel config={ic} ai={item.fileName.startsWith(DRAWING_MODEL_PREFIX)} />
                    <div className="grid gap-2 text-xs sm:grid-cols-4">
                      <InfoCard label="Materiál" value={ic.materialFlexible ? `${materialLabel(ic.material)} · nezáleží` : materialLabel(ic.material)} />
                      <InfoCard label="Kvalita" value={qualityLabel(ic.quality)} />
                      <InfoCard label="Farba" value={ic.colorFlexible ? `${colorLabel(ic.color)} · nezáleží` : colorSummary(ic)} />
                      {partColorsLabel(ic) && <InfoCard label="Farby častí (od najväčšej)" value={partColorsLabel(ic)!} />}
                      {colorNoteLabel(ic) && <InfoCard label="Farby podľa popisu zákazníka" value={colorNoteLabel(ic)!} />}
                      <InfoCard label="Počet ks" value={String(ic.quantity ?? "—")} />
                      <InfoCard label="Infill" value={ic.infillPct !== undefined ? `${ic.infillPct}%` : "—"} />
                      <InfoCard label="Mierka" value={ic.scalePct !== undefined ? `${ic.scalePct}%` : "—"} />
                      {ia?.volumeCm3 !== undefined && <InfoCard label="Objem" value={`${Number(ia.volumeCm3).toFixed(2)} cm³`} />}
                      {ia?.dimsXmm !== undefined && <InfoCard label="Rozmery" value={`${Number(ia.dimsXmm).toFixed(0)}×${Number(ia.dimsYmm).toFixed(0)}×${Number(ia.dimsZmm).toFixed(0)} mm`} />}
                    </div>
                    {typeof ip.total === "number" && (
                      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-4 border-t border-neutral-200 pt-3">
                        {typeof ip.gramsPerPart === "number" && <InfoCard label="Gram / ks" value={`${ip.gramsPerPart.toFixed(1)} g`} />}
                        {typeof ip.printTimeMinPerPart === "number" && <InfoCard label="Čas tlače / ks" value={`${Math.round(ip.printTimeMinPerPart)} min`} />}
                        {typeof ip.materialCostPerPart === "number" && <InfoCard label="Materiál / ks" value={formatEur(ip.materialCostPerPart)} />}
                        {typeof ip.machineCostPerPart === "number" && <InfoCard label="Stroj / ks" value={formatEur(ip.machineCostPerPart)} />}
                        {typeof ip.setupFee === "number" && <InfoCard label="Nastavenie" value={formatEur(ip.setupFee)} />}
                        {typeof ip.multicolorFee === "number" && ip.multicolorFee > 0 && <InfoCard label="Viacfarebná tlač" value={formatEur(ip.multicolorFee)} />}
                        {typeof ip.modelFee === "number" && ip.modelFee > 0 && <InfoCard label="Poplatok za model" value={formatEur(ip.modelFee)} />}
                        {typeof ip.drawingFee === "number" && ip.drawingFee > 0 && <InfoCard label="Model z výkresu" value={formatEur(ip.drawingFee)} />}
                        {typeof ip.quantityDiscountPct === "number" && ip.quantityDiscountPct > 0 && <InfoCard label="Zľava množstvo" value={`${ip.quantityDiscountPct}%`} />}
                        {typeof ip.productionSubtotal === "number" && <InfoCard label="Výroba celkom" value={formatEur(ip.productionSubtotal)} />}
                        <InfoCard label="Cena bez DPH" value={formatEur(ip.total)} />
                        <InfoCard label="Cena s DPH" value={formatEur(addVat(ip.total))} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          </Fold>
          )}
          <Fold title="Konfigurácia tlače a analýza">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Objednávka nesie nastavenia prvého modelu. Pri viacerých modeloch to
              treba pomenovať, inak to vyzerá ako nastavenie celej objednávky —
              záväzné sú karty jednotlivých modelov vyššie. */}
          <Panel
            title={
              order.orderItems.length > 1
                ? `Konfigurácia tlače — 1. model (${order.orderItems[0].fileName})`
                : "Konfigurácia tlače"
            }
          >
            <EditableField orderId={order.id} label="Materiál" value={getValue(config.material)} jsonField="config" jsonKey="material" options={MATERIAL_OPTIONS} />
            <EditableField orderId={order.id} label="Kvalita" value={getValue(config.quality)} jsonField="config" jsonKey="quality" options={QUALITY_OPTIONS} />
            <EditableField orderId={order.id} label="Farba" value={getValue(config.color)} jsonField="config" jsonKey="color" options={COLOR_OPTIONS} />
            <EditableField orderId={order.id} label="Počet kusov" value={getValue(config.quantity)} jsonField="config" jsonKey="quantity" />
            <EditableField orderId={order.id} label="Infill" value={config.infillPct !== undefined ? String(config.infillPct) : ""} jsonField="config" jsonKey="infillPct" />
            <EditableField orderId={order.id} label="Mierka" value={config.scalePct !== undefined ? String(config.scalePct) : ""} jsonField="config" jsonKey="scalePct" />
            {config.materialFlexible && <InfoCard label="Materiál — flexibilita" value="Zákazníkovi nezáleží na materiáli" />}
            {config.colorFlexible && <InfoCard label="Farba — flexibilita" value="Zákazníkovi nezáleží na farbe" />}
            {partColorsLabel(config) && <InfoCard label="Viacfarebná tlač — farby častí (od najväčšej)" value={partColorsLabel(config)!} />}
            {colorNoteLabel(config) && <InfoCard label="Viacfarebná tlač — farby podľa popisu zákazníka" value={colorNoteLabel(config)!} />}
          </Panel>

          <Panel title="Analýza modelu">
            <InfoCard
              label="Rozmer X"
              value={
                analysis.dimsXmm !== undefined ? `${analysis.dimsXmm} mm` : "—"
              }
            />
            <InfoCard
              label="Rozmer Y"
              value={
                analysis.dimsYmm !== undefined ? `${analysis.dimsYmm} mm` : "—"
              }
            />
            <InfoCard
              label="Rozmer Z"
              value={
                analysis.dimsZmm !== undefined ? `${analysis.dimsZmm} mm` : "—"
              }
            />
            <InfoCard
              label="Objem"
              value={
                analysis.volumeCm3 !== undefined
                  ? `${analysis.volumeCm3} cm³`
                  : "—"
              }
            />
          </Panel>
        </div>
          </Fold>
          {/* Kuriér (DPD) ide mimo Packety — sekciu so štítkom ukážeme len pri
              výdajnom mieste alebo pri zásielke, ktorá už v Packete existuje. */}
          {packetDraft.isPacketa || packetaShipment ? (
          <Fold title="Packeta — štítok na balík" summary={packetaShipment ? `✓ ${packetaShipment.barcodeText}` : "zásielka nevytvorená"} id="packeta">
        <PacketaSection
          orderId={order.id}
          draft={packetDraft}
          shipment={packetaShipment}
          configured={isPacketaConfigured()}
        />
          </Fold>
          ) : (
            <div className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm text-neutral-600">
              🚚 Doprava kuriérom (DPD) — zásielka v Packete sa k tejto objednávke nevytvára.
            </div>
          )}
          <Fold title="FLOWii" summary={flowiiSync ? "zákazka vytvorená" : "nevytvorená"}>
        <FlowiiPreview
          draft={flowiiDraft}
          sync={flowiiSync}
          configured={isFlowiiConfigured()}
          autoEnabled={isFlowiiAutoEnabled()}
          canCreate={["PAID", "IN_PRODUCTION", "SHIPPED", "DELIVERED"].includes(order.status)}
        />
          </Fold>
          <Fold title="Stripe a technické dáta">
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Stripe údaje">
            <InfoCard
              label="Stripe session"
              value={order.stripeSessionId ?? "—"}
              mono
            />
            <InfoCard
              label="Payment intent"
              value={order.stripePaymentIntentId ?? "—"}
              mono
            />
          </Panel>
        </div>
        <div className="mt-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <JsonBox title="Pricing JSON (order)" value={formatJson(pricing)} />
            <JsonBox title="Config JSON (order)" value={formatJson(config)} />
            <JsonBox title="Shipping JSON" value={formatJson(rawShipping)} />
          </div>
          {order.orderItems.length > 0 && (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {order.orderItems.map((item, idx) => (
                <JsonBox
                  key={item.id}
                  title={`Model ${idx + 1}: ${item.fileName}`}
                  value={JSON.stringify({ config: item.config, pricing: item.pricing, analysis: item.analysis }, null, 2)}
                />
              ))}
            </div>
          )}
        </div>
          </Fold>
        </div>
      </div>
    </main>
  );
}

type PriceItem = { name: string; config: unknown; pricing: unknown };

function Row({ label, hint, value, minus, strong }: { label: string; hint?: string; value: number; minus?: boolean; strong?: boolean }) {
  return (
    <div className={["flex items-baseline justify-between gap-3", strong ? "font-bold text-neutral-900" : "text-neutral-700"].join(" ")}>
      <span>
        {label}
        {hint && <span className="ml-1.5 text-xs font-normal text-neutral-400">{hint}</span>}
      </span>
      <span className="whitespace-nowrap font-semibold">{minus ? `−${formatEur(value)}` : formatEur(value)}</span>
    </div>
  );
}

/**
 * Rozpis ceny „čo je za čo“ — vždy viditeľný, nad rozbaľovacími sekciami.
 * Riadky idú v poradí, v akom ich počíta lib/pricing (quote) a lib/coupons.
 */
function PriceBreakdown({
  items,
  shippingCostEur,
  paidTotalEur,
  shippingMethod,
}: {
  items: PriceItem[];
  shippingCostEur: number | null;
  paidTotalEur: number | null;
  shippingMethod: string | null;
}) {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const priced = items.filter((it) => n((it.pricing as Record<string, unknown> | null)?.total) !== null);
  if (priced.length === 0) return null;
  const productionNet = priced.reduce((s, it) => s + (n((it.pricing as Record<string, unknown>).total) ?? 0), 0);

  return (
    <section className="mb-3 rounded-2xl border border-neutral-200 bg-white px-5 py-4 text-sm">
      <div className="mb-3 text-xs font-bold uppercase tracking-wide text-neutral-500">Rozpis ceny (bez DPH, ak nie je uvedené inak)</div>
      <div className="space-y-4">
        {priced.map((it, idx) => {
          const p = it.pricing as Record<string, unknown>;
          const c = (it.config ?? {}) as Record<string, unknown>;
          const qty = n(c.quantity) ?? 1;
          const perPart = n(p.subtotalPerPart);
          const production = n(p.productionSubtotal);
          const qtyPct = n(p.quantityDiscountPct) ?? 0;
          const qtyAmount = n(p.quantityDiscountAmount) ?? 0;
          const setup = n(p.setupFee);
          const flexible = n(p.flexibleDiscountEur) ?? 0;
          const multicolor = n(p.multicolorFee) ?? 0;
          const modelFee = n(p.modelFee) ?? 0;
          const drawingFee = n(p.drawingFee) ?? 0;
          const promo = n(p.promoDiscountEur) ?? 0;
          const coupon = n(p.couponDiscountEur) ?? 0;
          const total = n(p.total)!;
          return (
            <div key={idx} className={priced.length > 1 ? "rounded-xl bg-neutral-50 p-3" : ""}>
              {priced.length > 1 && (
                <div className="mb-2 font-bold text-neutral-900">
                  {idx + 1}. {it.name}
                </div>
              )}
              <div className="space-y-1">
                {production !== null && (
                  <Row
                    label={`Výroba ${qty} ks`}
                    hint={
                      perPart !== null
                        ? `${formatEur(perPart)} / ks (materiál ${formatEur(n(p.materialCostPerPart) ?? 0)} + stroj ${formatEur(n(p.machineCostPerPart) ?? 0)})`
                        : undefined
                    }
                    value={production}
                  />
                )}
                {qtyPct > 0 && <Row label={`Množstevná zľava −${qtyPct} %`} value={qtyAmount} minus />}
                {setup !== null && <Row label="Manipulačný poplatok" hint="príprava tlače, raz za položku" value={setup} />}
                {flexible > 0 && <Row label="Zľava za flexibilitu materiálu/farby" value={flexible} minus />}
                {multicolor > 0 && <Row label="Viacfarebná tlač" value={multicolor} />}
                {modelFee > 0 && <Row label="Poplatok za model" hint="hotový produkt z katalógu" value={modelFee} />}
                {drawingFee > 0 && <Row label="Model z výkresu" hint="vygenerovaný AI z technického výkresu" value={drawingFee} />}
                {promo > 0 && <Row label={`Akciová zľava −${n(p.promoPercent) ?? ""} %`} value={promo} minus />}
                {coupon > 0 && <Row label={`Kupón ${String(p.couponCode ?? "")} −${n(p.couponPercent) ?? ""} %`} value={coupon} minus />}
                <div className="border-t border-neutral-200 pt-1">
                  <Row label={priced.length > 1 ? "Položka spolu" : "Výroba spolu"} value={total} strong />
                </div>
              </div>
            </div>
          );
        })}

        <div className="space-y-1 border-t border-neutral-300 pt-3">
          {priced.length > 1 && <Row label="Výroba spolu (všetky položky)" value={productionNet} />}
          <Row label="DPH 23 % z výroby" value={vatAmount(productionNet)} />
          <Row label="Výroba s DPH" value={addVat(productionNet)} />
          {shippingCostEur !== null && <Row label={`Doprava s DPH${shippingMethod ? ` (${shippingMethod})` : ""}`} value={shippingCostEur} />}
          {/* Staršie objednávky nemajú uloženú cenu dopravy — dopočíta sa zo zaplatenej sumy. */}
          {shippingCostEur === null && paidTotalEur !== null && paidTotalEur - addVat(productionNet) > 0.005 && (
            <Row label="Doprava s DPH" hint="dopočítané zo zaplatenej sumy" value={paidTotalEur - addVat(productionNet)} />
          )}
          <div className="border-t border-neutral-200 pt-1">
            <Row
              label="Celkom s DPH"
              hint={paidTotalEur !== null ? "zaplatená / fakturovaná suma" : undefined}
              value={paidTotalEur ?? addVat(productionNet) + (shippingCostEur ?? 0)}
              strong
            />
          </div>
        </div>
      </div>
    </section>
  );
}

/** Model vygenerovaný AI: výkres/obrázok, z ktorého vznikol, a popis zákazníka. */
function SourceOfModel({ config, ai }: { config: Record<string, any>; ai: boolean }) {
  const url = isOurBlobUrl(config?.sourceDrawingUrl) ? config.sourceDrawingUrl : null;
  const description = typeof config?.sourceDescription === "string" ? config.sourceDescription.trim() : "";
  if (!url && !description) return null;
  // SVG v <img> nespúšťa skripty, preto sa dá bezpečne ukázať ako náhľad.
  const isImage = url ? /\.(png|jpe?g|webp|gif|svg)(\?|$)/i.test(url) : false;
  const is3mf = url ? /\.3mf(\?|$)/i.test(url) : false;
  const isStep = url ? /\.(step|stp)(\?|$)/i.test(url) : false;
  return (
    <div className="mb-3 flex flex-wrap items-start gap-3 rounded-xl border border-violet-200 bg-violet-50 p-3 text-xs">
      {url &&
        (isImage ? (
          <a href={url} target="_blank" rel="noreferrer" className="shrink-0" title="Otvoriť podklad v plnej veľkosti">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="Podklad modelu" className="h-28 w-28 rounded-lg border border-violet-200 bg-white object-contain" />
          </a>
        ) : (
          <a href={url} target="_blank" rel="noreferrer" className={`flex h-28 w-28 shrink-0 items-center justify-center rounded-lg border border-violet-200 bg-white text-sm font-extrabold ${is3mf || isStep ? "text-violet-700" : "text-red-600"}`}>
            {is3mf ? "3MF" : isStep ? "STEP" : "PDF"}
          </a>
        ))}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="font-extrabold text-violet-900">
          {ai
            ? `Model vygenerovaný AI ${url ? "z výkresu / obrázka" : "z popisu"}`
            : is3mf
              ? "Zákazník nahral 3MF — pôvodný súbor (s nastavením zo slicera) je tu, náhľad a cena sú z prevedeného STL"
              : isStep
                ? "Zákazník nahral STEP — pôvodný CAD súbor je tu, náhľad a cena sú z prevedeného STL (presnosť 0,02 mm)"
                : "Model vytvorený z nahraného obrázka / SVG"}
        </div>
        {description && (
          <div className="whitespace-pre-wrap text-neutral-700">
            <span className="font-semibold text-neutral-900">{url ? "Poznámka zákazníka: " : "Popis zákazníka: "}</span>
            {description}
          </div>
        )}
        {url && (
          <div className="flex flex-wrap gap-2">
            <a href={url} target="_blank" rel="noreferrer" className="rounded-full border border-violet-300 bg-white px-3 py-1 font-bold text-violet-900 hover:bg-violet-100">
              Otvoriť podklad
            </a>
            <a href={`${url}${url.includes("?") ? "&" : "?"}download=1`} className="rounded-full border border-violet-300 bg-white px-3 py-1 font-bold text-violet-900 hover:bg-violet-100">
              Stiahnuť
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-neutral-200 p-4">
      <h3 className="text-sm font-extrabold text-neutral-900">{title}</h3>
      <div className="mt-3 grid gap-3 md:grid-cols-2">{children}</div>
    </section>
  );
}

function InfoCard({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-xl bg-neutral-50 px-3 py-2.5">
      <div className="text-[11px] font-bold uppercase tracking-wide text-neutral-500">
        {label}
      </div>
      <div
        className={[
          "mt-2 break-words text-sm font-semibold text-neutral-900",
          mono ? "font-mono text-xs" : "",
        ].join(" ")}
      >
        {value}
      </div>
    </div>
  );
}

function JsonBox({ title, value }: { title: string; value: string }) {
  return (
    <div className="rounded-2xl bg-neutral-950 p-4">
      <div className="mb-3 text-xs font-bold uppercase tracking-wide text-neutral-400">
        {title}
      </div>
      <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs leading-6 text-neutral-100">
        {value}
      </pre>
    </div>
  );
}
function formatIsoDateSK(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}.${y}`;
}

function FlowiiPreview({
  draft,
  sync,
  configured,
  autoEnabled,
  canCreate,
}: {
  draft: FlowiiZakazkaDraft;
  sync: FlowiiSyncRow | null;
  configured: boolean;
  autoEnabled: boolean;
  canCreate: boolean;
}) {
  const p = draft.partner;
  const addr = p.billingAddress;
  return (
    <section>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-neutral-900">FLOWii — zákazka</h2>
          <p className="mt-1 text-sm text-neutral-500">
            {autoEnabled
              ? "Zákazka a úloha sa vo FLOWii vytvoria automaticky po zaplatení objednávky."
              : configured
              ? "Automatika je vypnutá (FLOWII_ENABLED=false) — zákazku vytvoríte tlačidlom nižšie."
              : "Náhľad — do FLOWii sa zatiaľ nič neodosiela."}
          </p>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-bold ${
            autoEnabled
              ? "border-green-300 bg-green-50 text-green-800"
              : "border-neutral-200 bg-neutral-50 text-neutral-500"
          }`}
        >
          {autoEnabled ? "Automatika zapnutá" : configured ? "Len ručne" : "Napojenie neaktívne"}
        </span>
      </div>

      {sync && (
        <div
          className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
            sync.status === "DONE"
              ? "border-green-200 bg-green-50 text-green-900"
              : sync.status === "FAILED"
              ? "border-red-200 bg-red-50 text-red-900"
              : sync.status === "WAITING"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-neutral-200 bg-neutral-50 text-neutral-700"
          }`}
        >
          <div className="font-bold">
            {sync.status === "DONE"
              ? "✓ Vytvorené vo FLOWii"
              : sync.status === "FAILED"
              ? "✗ Prenos zlyhal"
              : sync.status === "WAITING"
              ? "⏳ Čaká na obnovenie denného limitu FLOWii — vytvorí sa automaticky ráno"
              : "Prenos prebieha…"}
            <span className="ml-2 font-normal text-xs opacity-70">pokusov: {sync.attempts}</span>
          </div>
          <div className="mt-1 text-xs">
            Partner ID {sync.flowiiPartnerId ?? "—"} · Zákazka ID {sync.flowiiOrderId ?? "—"} · Úloha ID {sync.flowiiTaskId ?? "—"}
          </div>
          {sync.lastError && <div className="mt-2 break-words text-xs">{sync.lastError}</div>}
        </div>
      )}

      <FlowiiActions orderId={draft.orderId} configured={configured} canCreate={canCreate} syncStatus={sync?.status ?? null} />
      {configured && <FlowiiInvoiceProbe orderId={draft.orderId} />}

      {draft.warnings.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {draft.warnings.map((w) => (
            <div key={w}>⚠ {w}</div>
          ))}
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <div>
          <div className="text-xs font-bold uppercase tracking-wide text-neutral-500">Zákazka</div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <InfoCard label="Názov" value={draft.name} />
            <InfoCard label="Firma" value={draft.companyName} />
            <InfoCard label="Partner" value={p.name ?? ([p.firstName, p.lastName].filter(Boolean).join(" ") || "—")} />
            <InfoCard label="Typ zákazky" value={draft.contractTypeName} />
            <InfoCard label="Zodpovední" value={draft.responsibleNames.join(", ")} />
            <InfoCard label="Stav zákazky" value={draft.stateName} />
            <InfoCard label="Prijatá" value={formatIsoDateSK(draft.receivedDate)} />
            <InfoCard label="Termín dokončenia" value={formatIsoDateSK(draft.deadlineDate)} />
            <InfoCard label="Číslo" value="pridelí FLOWii" />
            <InfoCard label="Detail → objednávka" value={draft.orderNumber ?? "—"} />
          </div>
        </div>

        <div>
          <div className="text-xs font-bold uppercase tracking-wide text-neutral-500">
            Partner {p.kind === "COMPANY" ? "(Firma)" : "(Osoba)"} — vytvorí sa len ak ešte neexistuje
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {p.kind === "COMPANY" && <InfoCard label="Názov" value={p.name ?? "—"} />}
            <InfoCard label={p.kind === "COMPANY" ? "Hlavný kontakt" : "Meno"} value={[p.firstName, p.lastName].filter(Boolean).join(" ") || "—"} />
            <InfoCard label="E-mail" value={p.email ?? "—"} />
            <InfoCard label="Telefón" value={p.phone ?? "—"} />
            <InfoCard
              label="Fakturačná adresa"
              value={[addr.street, [addr.zip, addr.city].filter(Boolean).join(" "), addr.countryName].filter(Boolean).join(", ") || "—"}
            />
            <InfoCard label="Poznámka" value={p.note ?? "—"} />
            <InfoCard label="Zodpovedný" value={p.responsibleName} />
            {p.kind === "COMPANY" && (
              <InfoCard label="IČO / DIČ / IČ DPH" value={[p.ico, p.dic, p.icDph].map((x) => x ?? "—").join(" / ")} />
            )}
          </div>
        </div>
      </div>

      <div className="mt-6">
        <div className="text-xs font-bold uppercase tracking-wide text-neutral-500">Úloha k zákazke</div>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <InfoCard label="Názov úlohy" value={`[číslo z FLOWii]_${draft.task.title}`} />
          <InfoCard label="Riešitelia" value={draft.task.assigneeNames.join(", ")} />
          <InfoCard label="Termín" value={formatIsoDateSK(draft.task.dueDate)} />
        </div>
        <pre className="mt-3 whitespace-pre-wrap break-words rounded-2xl bg-neutral-50 p-4 text-xs leading-6 text-neutral-700">
          {draft.task.description}
        </pre>
      </div>

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-bold text-neutral-700">
          Popis a požiadavky (vloží sa do zákazky)
        </summary>
        <pre className="mt-3 max-h-96 overflow-auto whitespace-pre rounded-2xl bg-neutral-50 p-4 font-mono text-xs leading-6 text-neutral-700">
          {draft.description}
        </pre>
      </details>
    </section>
  );
}

function PacketaSection({
  orderId,
  draft,
  shipment,
  configured,
}: {
  orderId: string;
  draft: PacketDraft;
  shipment: { barcode: string; barcodeText: string; createdAt: Date; weightKg: number } | null;
  configured: boolean;
}) {
  return (
    <section>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-3 text-lg font-extrabold text-neutral-900">
            <PacketaLogo className="h-7 w-auto" />
            Štítok na balík
          </h2>
          <p className="mt-1 text-sm text-neutral-500">
            {shipment
              ? "Zásielka je zaregistrovaná v Packete. Štítok si stiahnite a nalepte na balík."
              : "Tlačidlo zaregistruje zásielku v Packete a otvorí štítok na tlač."}
          </p>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-bold ${
            shipment ? "border-green-300 bg-green-50 text-green-800" : "border-neutral-200 bg-neutral-50 text-neutral-500"
          }`}
        >
          {shipment ? `✓ ${shipment.barcodeText}` : configured ? "Zásielka ešte nevytvorená" : "Napojenie neaktívne"}
        </span>
      </div>

      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <InfoCard label="Výdajné miesto" value={draft.pointName ? `${draft.pointName} (ID ${draft.pointId})` : "—"} />
        <InfoCard label="Príjemca" value={[draft.recipient, draft.phone, draft.email].filter(Boolean).join(" · ") || "—"} />
        <InfoCard label="Hodnota zásielky" value={`${draft.valueEur.toFixed(2)} €`} />
      </div>

      {!shipment && draft.warnings.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {draft.warnings.map((w) => (
            <div key={w}>⚠ {w}</div>
          ))}
        </div>
      )}

      <PacketaLabelPanel
        orderId={orderId}
        configured={configured}
        ready={draft.ready && draft.warnings.length === 0}
        shipment={
          shipment
            ? { barcode: shipment.barcode, barcodeText: shipment.barcodeText, createdAt: shipment.createdAt.toISOString(), weightKg: shipment.weightKg }
            : null
        }
        defaultWeightKg={draft.weightKg}
        defaultSize={DEFAULT_PARCEL_CM}
      />
    </section>
  );
}
