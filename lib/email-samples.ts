import { sendOrderPaidEmail } from "@/lib/email";
import { sendWelcomeEmail } from "@/lib/email-welcome";
import { sendOrderStatusEmail } from "@/lib/email-status";
import { sendTransferPaymentEmail } from "@/lib/email-transfer";
import { sendPendingReminderEmail } from "@/lib/email-reminder";
import { sendAdminOrderNotificationEmail } from "@/lib/email-admin";
import { sendContactFormEmail } from "@/lib/email-contact";
import { sendCouponEmail } from "@/lib/email-coupon";

/**
 * Vzorky všetkých mailov, ktoré web posiela — skutočné šablóny s vymyslenými
 * dátami. Používa ich „Vzorky všetkých mailov“ (odoslanie) aj „Náhľady
 * mailov“ v administrácii (len zachytenie, nič sa neodošle).
 */

const ORDER_ID = "test-order-0000";
const ORDER_NUMBER = "VYT-TEST-0001";
const FILE_NAME = "ukazkovy-model.stl";

const CONFIG = {
  material: "PLA",
  color: "Čierna",
  quality: "STANDARD",
  quantity: 2,
  infillPct: 20,
};

const PRICING = { total: 24.5 };

const DELIVERY_ADDRESS = {
  name: "Testovací Zákazník",
  street: "Ukážková 1",
  city: "Bratislava",
  zip: "811 01",
  country: "Slovensko",
};

const BILLING_ADDRESS = {
  name: "Testovací Zákazník",
  street: "Fakturačná 22",
  city: "Bratislava",
  zip: "811 02",
  country: "Slovensko",
};

const STATUS_SK = {
  PENDING: "čaká na platbu",
  AWAITING_TRANSFER: "čaká na prevod",
  PAID: "zaplatená",
  IN_PRODUCTION: "tlačí sa",
  SHIPPED: "odoslaná",
  DELIVERED: "doručená",
  CANCELLED: "zrušená",
} as const;

export type EmailSample = { label: string; send: () => Promise<unknown> };

/** Šablóny adminových mailov si príjemcu určujú samy (ADMIN_INBOX). */
export function emailSamples(to: string): EmailSample[] {
return [
  {
    label: "Objednávka zaplatená (zákazník)",
    send: () =>
      sendOrderPaidEmail({
        to,
        orderId: ORDER_ID,
        orderNumber: ORDER_NUMBER,
        fileName: FILE_NAME,
        totalEur: 34.9,
        shippingMethod: "Kuriér",
        shippingCostEur: 4.9,
        deliveryAddress: DELIVERY_ADDRESS,
        config: CONFIG,
        pricing: PRICING,
      }),
  },
  {
    label: "Uvítací mail — súkromná osoba",
    send: () => sendWelcomeEmail({ to, name: "Testovací Zákazník", accountType: "PERSON" }),
  },
  {
    label: "Uvítací mail — firma",
    send: () =>
      sendWelcomeEmail({
        to,
        name: "Testovací Zákazník",
        accountType: "COMPANY",
        companyName: "Ukážková firma s.r.o.",
      }),
  },
  {
    label: "Podklady na platbu prevodom",
    send: () =>
      sendTransferPaymentEmail({
        to,
        orderId: ORDER_ID,
        orderNumber: ORDER_NUMBER,
        fileName: FILE_NAME,
        amount: 34.9,
        variableSymbol: "00000001",
      }),
  },
  {
    label: "Upomienka na nedokončenú objednávku",
    send: () =>
      sendPendingReminderEmail({
        to,
        orderId: ORDER_ID,
        fileName: FILE_NAME,
        stripeUrl: "https://www.vytlacto3d.sk/",
      }),
  },
  ...(
    [
      "PENDING",
      "AWAITING_TRANSFER",
      "PAID",
      "IN_PRODUCTION",
      "SHIPPED",
      "DELIVERED",
      "CANCELLED",
    ] as const
  ).map((status) => ({
    label: `Zmena stavu objednávky — ${STATUS_SK[status]}`,
    send: () => sendOrderStatusEmail({ to, orderId: ORDER_ID, fileName: FILE_NAME, status }),
  })),
  {
    label: "Notifikácia o novej objednávke (interná, karta)",
    send: () =>
      sendAdminOrderNotificationEmail({
        orderId: ORDER_ID,
        orderNumber: ORDER_NUMBER,
        fileName: FILE_NAME,
        customerEmail: "zakaznik@example.com",
        totalEur: 34.9,
        shippingMethod: "Kuriér",
        shippingCostEur: 4.9,
        phone: "+421 900 000 000",
        accountType: "PERSON",
        billingAddress: BILLING_ADDRESS,
        deliveryAddress: DELIVERY_ADDRESS,
        config: CONFIG,
        pricing: PRICING,
        paymentMethod: "CARD",
        status: "PAID",
        createdAt: new Date(),
      }),
  },
  {
    label: "Notifikácia o novej objednávke (interná, prevod, firma)",
    send: () =>
      sendAdminOrderNotificationEmail({
        orderId: ORDER_ID,
        orderNumber: ORDER_NUMBER,
        fileName: FILE_NAME,
        customerEmail: "zakaznik@example.com",
        totalEur: 34.9,
        shippingMethod: "Packeta výdajňa / Z-Box",
        shippingCostEur: 4.92,
        phone: "+421 900 000 000",
        accountType: "COMPANY",
        companyName: "Ukážková firma s.r.o.",
        ico: "12345678",
        dic: "2023456789",
        icDph: "SK2023456789",
        contactPerson: "Testovací Zákazník",
        billingAddress: { ...BILLING_ADDRESS, name: "Testovací Zákazník" },
        deliveryAddress: { type: "packeta", packetaPointName: "Packeta Z-BOX, Ukážková 5, Bratislava" },
        config: CONFIG,
        pricing: PRICING,
        paymentMethod: "TRANSFER",
        variableSymbol: "00000001",
        status: "AWAITING_TRANSFER",
        createdAt: new Date(),
      }),
  },
  {
    label: "Zľavový kupón",
    send: () => sendCouponEmail({ to, name: "Testovací Zákazník", code: "UKAZKA10", percent: 10 }),
  },
  {
    label: "Správa z kontaktného formulára (interná)",
    send: () =>
      sendContactFormEmail({
        name: "Testovací Zákazník",
        email: "zakaznik@example.com",
        subject: "Ukážková správa",
        message:
          "Toto je vzorová správa z kontaktného formulára, odoslaná testovacím rozposlaním.",
      }),
  },
];
}
