"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import UploadBox, { UploadBoxHandle } from "@/components/UploadBox";
import ModelBuildAnimation, { type BuildPhase } from "@/components/ModelBuildAnimation";
import { getProduct, type Product } from "@/content/produkty";
import Configurator, { ConfigState } from "@/components/Configurator";
import ProtectedWatermark from "@/components/ProtectedWatermark";
import StlViewer from "@/components/StlViewer";
import CartSidebar from "@/components/CartSidebar";
import MaterialPricing from "@/components/MaterialPricing";
import HowItWorks from "@/components/HowItWorks";
import FaqPreview from "@/components/FaqPreview";
import InstagramFeed from "@/components/InstagramFeed";
import FloatingCta from "@/components/FloatingCta";
import ModelSummaryBar from "@/components/ModelSummaryBar";
import { CartItem, CartItemConfig, CartItemPricing } from "@/lib/types";
import { itemIsMulticolor, multicolorAllowedFor } from "@/lib/multicolor";
import { formatPriceWithVat, formatEur, addVat } from "@/lib/vat";
import { SHIPPING_RATES } from "@/lib/shipping";
import { useCartUi } from "@/lib/cart-ui-context";
import { CART_STORAGE_KEY } from "@/lib/cart-storage";
import ContactNoticeBanner from "@/components/ContactNoticeBanner";
import AdminConfigTools from "@/components/AdminConfigTools";
import { useT } from "@/lib/i18n/client";
import { PACKETA_WIDGET_API_KEY } from "@/lib/packeta/constants";

type Uploaded = {
  fileKey: string;
  fileName: string;
  fileSize: number;
  analysis: {
    dimsXmm: number;
    dimsYmm: number;
    dimsZmm: number;
    volumeCm3: number;
    surfaceAreaCm2?: number;
    supportCm3?: number;
    printHeightMm?: number;
  };
  /** Odporúčané nastavenie hotového produktu z katalógu (alebo farby z obrázka). */
  configDefaults?: Partial<CartItemConfig>;
  /** Prepočet toho istého modelu (nová výška) — nahradí aktívnu položku. */
  replaceActive?: boolean;
};

type ContactForm = {
  name: string;
  phone: string;
  shippingName: string;
  shippingStreet: string;
  shippingCity: string;
  shippingZip: string;
  shippingCountry: string;
  billingStreet: string;
  billingCity: string;
  billingZip: string;
  billingCountry: string;
};

const EMPTY_CONTACT: ContactForm = {
  name: "", phone: "",
  shippingName: "", shippingStreet: "", shippingCity: "", shippingZip: "", shippingCountry: "Slovensko",
  billingStreet: "", billingCity: "", billingZip: "", billingCountry: "Slovensko",
};

type PacketaPoint = {
  id: string;
  name: string;
  nameStreet: string;
  city: string;
  zip: string;
  country: string;
};

type StoredCart = {
  cartItems: CartItem[];
  activeItemId: string | null;
  deliveryMethod: "packeta" | "courier";
  packetaPoint: PacketaPoint | null;
};

export default function Home() {
  const { setCartCount, isCartOpen: cartOpen, openCart, closeCart } = useCartUi();
  const t = useT();
  const uploadBoxRef = useRef<UploadBoxHandle>(null);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  // Animácia „tlače“ počas nahrávania. Hotový model sa do kalkulátora
  // pridá až keď animácia dobehne (onFinished), aby prechod bol plynulý.
  const [build, setBuild] = useState<{
    file: File | null;
    phase: BuildPhase;
    progress: number;
    result: Uploaded | null;
  } | null>(null);
  const handedOffRef = useRef<Uploaded | null>(null);
  const buildResult = build?.result ?? null;
  const [orderLoading, setOrderLoading] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState<"packeta" | "courier">("packeta");
  const [packetaPoint, setPacketaPoint] = useState<PacketaPoint | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [allowModelAdjustments, setAllowModelAdjustments] = useState(false);
  // Jednorazový zľavový kupón (overený na serveri; zľava sa aj tak počíta až pri objednávke).
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; percent: number } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [productError, setProductError] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"CARD" | "TRANSFER">("CARD");
  const [showTransferModal, setShowTransferModal] = useState(false);
  const { status: sessionStatus } = useSession();
  const [contactForm, setContactForm] = useState<ContactForm>(EMPTY_CONTACT);
  const [editingContact, setEditingContact] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const cartRestored = useRef(false);

  // Restore cart from localStorage on mount so a page refresh doesn't
  // silently wipe uploaded models mid-checkout.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(CART_STORAGE_KEY);
      if (raw) {
        const stored: StoredCart = JSON.parse(raw);
        if (Array.isArray(stored.cartItems) && stored.cartItems.length > 0) {
          setCartItems(stored.cartItems);
          setActiveItemId(stored.activeItemId ?? stored.cartItems[0].id);
          if (stored.deliveryMethod) setDeliveryMethod(stored.deliveryMethod);
          if (stored.packetaPoint) setPacketaPoint(stored.packetaPoint);
        }
      }
    } catch {
      // ignore corrupt/unavailable localStorage
    } finally {
      cartRestored.current = true;
    }
  }, []);

  // Hotový produkt z katalógu (/?produkt=slug): model sa vloží do
  // konfigurátora rovnako ako nahratý súbor — s animáciou tlače.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const product = getProduct(params.get("produkt"));
    if (!product) return;
    // Odkaz sa po načítaní neopakuje (refresh by pridal produkt znova).
    params.delete("produkt");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
    loadProduct(product);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist cart whenever it changes (after the initial restore above).
  useEffect(() => {
    if (!cartRestored.current) return;
    try {
      if (cartItems.length === 0) {
        window.localStorage.removeItem(CART_STORAGE_KEY);
        return;
      }
      const toStore: StoredCart = { cartItems, activeItemId, deliveryMethod, packetaPoint };
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // ignore quota/unavailable localStorage
    }
  }, [cartItems, activeItemId, deliveryMethod, packetaPoint]);

  useEffect(() => {
    if (sessionStatus !== "authenticated") return;
    fetch("/api/account/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data) return;
        setContactForm({
          name: data.name ?? "",
          phone: data.phone ?? "",
          shippingName: data.shippingName ?? data.name ?? "",
          shippingStreet: data.shippingStreet ?? "",
          shippingCity: data.shippingCity ?? "",
          shippingZip: data.shippingZip ?? "",
          shippingCountry: data.shippingCountry ?? "Slovensko",
          billingStreet: data.billingStreet ?? "",
          billingCity: data.billingCity ?? "",
          billingZip: data.billingZip ?? "",
          billingCountry: data.billingCountry ?? "Slovensko",
        });
        setProfileLoaded(true);
      })
      .catch(() => {});
  }, [sessionStatus]);

  useEffect(() => {
    const script = document.createElement("script");
    script.src = "https://widget.packeta.com/v6/www/js/library.js";
    script.async = true;
    document.head.appendChild(script);
    return () => { try { document.head.removeChild(script); } catch {} };
  }, []);

  function openPacketaWidget() {
    const w = window as any;
    if (!w.Packeta?.Widget?.pick) {
      alert(t("Widget sa ešte načítava, skúste o chvíľu."));
      return;
    }
    w.Packeta.Widget.pick(
      PACKETA_WIDGET_API_KEY,
      (point: PacketaPoint | null) => { if (point) setPacketaPoint(point); },
      { country: "sk", language: "sk" }
    );
  }

  useEffect(() => {
    setCartCount(cartItems.length);
  }, [cartItems.length, setCartCount]);

  const updateItemPricing = useCallback((id: string, pricing: CartItemPricing) => {
    setCartItems((prev) => prev.map((item) => (item.id === id ? { ...item, pricing } : item)));
  }, []);

  const updateItemConfig = useCallback((id: string, config: CartItemConfig) => {
    setCartItems((prev) => prev.map((item) => (item.id === id ? { ...item, config } : item)));
  }, []);

  // Farby častí z 3D náhľadu (viacfarebná tlač). Cenu prepočíta konfigurátor.
  const updateItemPartColors = useCallback((id: string, partColors: string[] | undefined) => {
    setCartItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, config: { ...item.config, partColors } } : item))
    );
  }, []);
  const handlePartColors = useCallback(
    (colors: string[] | undefined) => {
      if (activeItemId) updateItemPartColors(activeItemId, colors);
    },
    [activeItemId, updateItemPartColors]
  );

  const handleQuote = useCallback(
    (q: CartItemPricing, cfg: ConfigState) => {
      if (!activeItemId) return;
      updateItemPricing(activeItemId, q);
      updateItemConfig(activeItemId, cfg as CartItemConfig);
    },
    [activeItemId, updateItemPricing, updateItemConfig]
  );

  // Model z animácie sa do kalkulátora pridá práve raz — keď animácia
  // dobehne, alebo poistkou nižšie, keby sa zasekla.
  function finishBuild(result: Uploaded | null) {
    if (result && handedOffRef.current !== result) {
      handedOffRef.current = result;
      addToCart(result);
      // Tlačko (chat asistent) poradí s nastavením — components/tlacko.
      window.dispatchEvent(new CustomEvent("vytlacto3d:model-added"));
    }
    setBuild(null);
  }

  useEffect(() => {
    if (!buildResult) return;
    const id = setTimeout(() => finishBuild(buildResult), 5000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildResult]);

  async function loadProduct(product: Product) {
    setProductError(null);
    setActiveItemId(null);
    setBuild({ file: null, phase: "upload", progress: 0, result: null });
    try {
      const res = await fetch(product.file);
      if (!res.ok) throw new Error(`Model sa nepodarilo načítať (${res.status}).`);
      const fileName = product.file.split("/").pop() || `${product.slug}.stl`;
      const file = new File([await res.blob()], fileName, { type: "model/stl" });
      setBuild((b) => (b ? { ...b, file, phase: "analyze", progress: 1 } : b));

      // Plná adresa — s ňou sa model uloží aj do objednávky.
      const fileKey = new URL(product.file, window.location.origin).href;
      // Produkty majú analýzu vopred vypočítanú; server si model sťahovať
      // nemusí (na chránenej testovacej verzii Vercelu by to ani nešlo).
      let analysis = product.analysis;
      if (!analysis) {
        const analyzeRes = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fileKey, fileName, fileSize: file.size }),
        });
        const data = await analyzeRes.json().catch(() => null);
        if (!analyzeRes.ok || !data?.analysis) throw new Error(data?.error || "Analýza zlyhala.");
        analysis = data.analysis as Uploaded["analysis"];
      }

      const result: Uploaded = {
        fileKey,
        fileName,
        fileSize: file.size,
        analysis,
        configDefaults: product.defaults,
      };
      setBuild((b) => (b ? { ...b, result } : b));
    } catch (e) {
      console.error("PRODUCT LOAD ERROR:", e);
      setBuild(null);
      setProductError(t("Produkt sa nepodarilo načítať. Skúste to znova alebo nás kontaktujte."));
    }
  }

  function addToCart(uploaded: Uploaded) {
    // Nová výška / farby toho istého modelu: položka ostane jedna, nastavenie
    // (materiál, kvalita, počet…) sa zachová, zmenia sa len súbor a farby dielov.
    if (uploaded.replaceActive && activeItemId && cartItems.some((i) => i.id === activeItemId)) {
      const { partColors, color } = uploaded.configDefaults ?? {};
      setCartItems((prev) =>
        prev.map((item) =>
          item.id === activeItemId
            ? {
                ...item,
                fileKey: uploaded.fileKey,
                fileName: uploaded.fileName,
                fileSize: uploaded.fileSize,
                analysis: uploaded.analysis,
                config: {
                  ...item.config,
                  ...(partColors ? { material: "PLA" as const } : {}),
                  ...(color ? { color } : {}),
                  partColors,
                  // Nový model z výkresu/popisu nesie nový podklad; iný prepočet ho nemení.
                  ...(uploaded.configDefaults?.sourceDrawingUrl !== undefined || uploaded.configDefaults?.sourceDescription !== undefined
                    ? {
                        sourceDrawingUrl: uploaded.configDefaults?.sourceDrawingUrl,
                        sourceDescription: uploaded.configDefaults?.sourceDescription,
                      }
                    : {}),
                },
                pricing: null,
              }
            : item
        )
      );
      return;
    }
    const id = String(Date.now());
    const newItem: CartItem = {
      id,
      fileKey: uploaded.fileKey,
      fileName: uploaded.fileName,
      fileSize: uploaded.fileSize,
      analysis: uploaded.analysis,
      config: {
        material: "PLA",
        quality: "STANDARD",
        infillPct: 20,
        color: "black",
        quantity: 1,
        scalePct: 100,
        materialFlexible: false,
        colorFlexible: false,
        ...uploaded.configDefaults,
      },
      pricing: null,
    };
    setCartItems((prev) => [...prev, newItem]);
    setActiveItemId(id);
  }

  /** Klik na úvod / hlavičku konfigurátora otvorí výber súboru (kým nie je vložený model). */
  function openFilePicker() {
    if (activeItem || build) return;
    if (window.getSelection()?.toString()) return; // označovanie textu nie je klik
    uploadBoxRef.current?.triggerOpen();
  }

  function removeItem(id: string) {
    setCartItems((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (activeItemId === id) {
        setActiveItemId(next.length > 0 ? next[next.length - 1].id : null);
      }
      return next;
    });
  }

  const activeItem = cartItems.find((i) => i.id === activeItemId) ?? null;
  const scaleFactor = (activeItem?.config.scalePct ?? 100) / 100;

  const scaledAnalysis = useMemo(() => {
    if (!activeItem) return null;
    return {
      dimsXmm: activeItem.analysis.dimsXmm * scaleFactor,
      dimsYmm: activeItem.analysis.dimsYmm * scaleFactor,
      dimsZmm: activeItem.analysis.dimsZmm * scaleFactor,
      volumeCm3: activeItem.analysis.volumeCm3 * Math.pow(scaleFactor, 3),
    };
  }, [activeItem, scaleFactor]);

  const allItemsPriced = cartItems.length > 0 && cartItems.every((i) => i.pricing !== null);
  const cartTotalNet = cartItems.reduce((s, i) => s + (i.pricing?.total ?? 0), 0);
  // Len na zobrazenie — už je zarátaná v `cartTotalNet`, nič sa neodčítava druhýkrát.
  const cartFlexibleDiscountEur = cartItems.reduce((s, i) => s + (i.pricing?.flexibleDiscountEur ?? 0), 0);
  const shippingCostWithVat = deliveryMethod === "courier" ? SHIPPING_RATES.COURIER : SHIPPING_RATES.PACKETA;
  // Rovnaký výpočet ako na serveri (lib/coupons applyCouponToPricing): zľava
  // z každej položky zvlášť. Kupón sa s akciou nesčítava — počíta sa z ceny
  // pred akciou.
  const baseNet = (i: CartItem) => i.pricing?.totalBeforePromo ?? i.pricing?.total ?? 0;
  const productionWithVat = coupon
    ? cartItems.reduce((s, i) => {
        const total = baseNet(i);
        const discount = Math.round(total * coupon.percent) / 100;
        return s + addVat(Math.round((total - discount) * 100) / 100);
      }, 0)
    : addVat(cartTotalNet);
  const productionBeforeDiscountWithVat = addVat(cartItems.reduce((s, i) => s + baseNet(i), 0));
  const promoPercentInCart = coupon ? 0 : Math.max(0, ...cartItems.map((i) => i.pricing?.promoPercent ?? 0));
  const couponDiscountWithVat = Math.max(0, productionBeforeDiscountWithVat - productionWithVat);
  const grandTotal = productionWithVat + shippingCostWithVat;

  async function applyCoupon() {
    const code = couponInput.trim();
    if (!code) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const res = await fetch("/api/coupon/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCoupon(null);
        setCouponError(t(data.error || "Kupón sa nepodarilo overiť. Skúste to znova."));
        return;
      }
      setCoupon({ code: data.code, percent: data.percent });
      setCouponInput(data.code);
    } finally {
      setCouponLoading(false);
    }
  }

  async function payByTransfer() {
    if (!allItemsPriced) return;
    setOrderLoading(true);
    try {
      const res = await fetch("/api/order/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cartItems.map((item) => ({
            fileKey: item.fileKey,
            fileName: item.fileName,
            fileSize: item.fileSize,
            analysis: item.analysis,
            config: item.config,
            pricing: item.pricing,
          })),
          deliveryMethod,
          packetaPoint: deliveryMethod === "packeta" ? packetaPoint : null,
          contactOverride: profileLoaded ? contactForm : null,
          allowModelAdjustments,
          couponCode: coupon?.code ?? null,
        }),
      });
      let data: any = null;
      try { data = await res.json(); } catch { data = { error: "Parse error" }; }
      if (!res.ok) { alert(data.error || t("Chyba pri vytváraní objednávky")); return; }
      try { window.localStorage.removeItem(CART_STORAGE_KEY); } catch {}
      window.location.href = data.redirectUrl;
    } finally {
      setOrderLoading(false);
    }
  }

  async function payByCard() {
    if (!allItemsPriced) return;
    setOrderLoading(true);
    try {
      const res = await fetch("/api/stripe/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cartItems.map((item) => ({
            fileKey: item.fileKey,
            fileName: item.fileName,
            fileSize: item.fileSize,
            analysis: item.analysis,
            config: item.config,
            pricing: item.pricing,
          })),
          deliveryMethod,
          packetaPoint: deliveryMethod === "packeta" ? packetaPoint : null,
          contactOverride: profileLoaded ? contactForm : null,
          allowModelAdjustments,
          couponCode: coupon?.code ?? null,
        }),
      });
      const text = await res.text();
      let data: any = null;
      try { data = JSON.parse(text); } catch { data = { error: text }; }
      if (!res.ok) { alert(data.error || "Stripe error"); return; }
      // Cart is intentionally left in localStorage here (not cleared) — if the
      // customer cancels/backs out of Stripe, they land on /cancel and should
      // be able to resume with their configured models still in the cart.
      // It only gets cleared once /success confirms the order was paid.
      if (data.url) { window.location.href = data.url; }
      else { alert("Stripe session bez URL"); }
    } finally {
      setOrderLoading(false);
    }
  }

  // Prepínač nahratých modelov — nad 3D náhľadom, aby bol po ruke aj na mobile.
  const modelChips = (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {cartItems.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveItemId(item.id)}
                    className={[
                      "group flex-none flex items-center gap-2 rounded-2xl border-2 px-3 py-2 text-left transition-all",
                      activeItemId === item.id
                        ? "border-[#FFAE00] bg-[#FFAE00]/10"
                        : "border-neutral-200 bg-white hover:border-neutral-300",
                    ].join(" ")}
                  >
                    <span className={[
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                      activeItemId === item.id ? "bg-[#FFAE00] text-black" : "bg-neutral-200 text-neutral-600",
                    ].join(" ")}>{idx + 1}</span>
                    <div className="min-w-0">
                      <div className="max-w-[120px] truncate text-xs font-semibold text-neutral-900">{item.fileName}</div>
                      <div className="text-[10px] text-neutral-500">
                        {item.config.material}{itemIsMulticolor(item.config) ? ` · ${t("viacfarebne")}` : ""}{item.pricing ? ` · ${formatEur(addVat(item.pricing.total))}` : " · …"}
                      </div>
                    </div>
                    <span
                      role="button"
                      onClick={(e) => { e.stopPropagation(); removeItem(item.id); }}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-neutral-300 transition hover:bg-red-50 hover:text-red-500"
                    >
                      <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                        <line x1="1" y1="1" x2="9" y2="9"/><line x1="9" y1="1" x2="1" y2="9"/>
                      </svg>
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  data-tlacko="add-model"
                  onClick={() => { uploadBoxRef.current?.triggerOpen(); setActiveItemId(null); }}
                  className="flex-none flex items-center gap-1.5 rounded-2xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-500 transition hover:border-[#FFAE00] hover:bg-[#FFAE00]/5 hover:text-neutral-900"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <line x1="6" y1="1" x2="6" y2="11"/><line x1="1" y1="6" x2="11" y2="6"/>
                  </svg>
                  {t("Pridať")}
                </button>
              </div>
  );

  return (
    <div className="min-h-screen bg-white text-neutral-900">
      <FloatingCta />

      {/* ─── Cart drawer ─── */}
      {cartOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-[60] bg-black/40"
            onClick={closeCart}
          />
          {/* Panel */}
          <div className="fixed right-0 top-0 z-[105] flex h-full w-full max-w-[440px] flex-col bg-white shadow-2xl">
            {/* Drawer header */}
            <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4">
              <div className="flex items-center gap-2">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                </svg>
                <span className="text-base font-extrabold text-neutral-900">{t("Košík")}</span>
              </div>
              <button
                type="button"
                onClick={closeCart}
                className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700"
              >
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="1" y1="1" x2="13" y2="13"/><line x1="13" y1="1" x2="1" y2="13"/>
                </svg>
              </button>
            </div>

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto">
              <div className="p-5 space-y-5">
                {/* Cart items list */}
                <CartSidebar
                  items={cartItems}
                  activeItemId={activeItemId}
                  onSelect={(id) => { setActiveItemId(id); closeCart(); }}
                  onRemove={removeItem}
                  onAddNew={() => { uploadBoxRef.current?.triggerOpen(); setActiveItemId(null); closeCart(); }}
                />

                {/* Checkout panel — only when all items have pricing */}
                {allItemsPriced && (
                  <div className="space-y-5">

                    {/* Delivery */}
                    <div>
                      <div className="mb-3 text-sm font-extrabold text-neutral-800">{t("Spôsob doručenia")}</div>
                      <div className="grid gap-2 grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setDeliveryMethod("packeta")}
                          className={[
                            "flex flex-col gap-1 rounded-2xl border-2 p-3 text-left transition-all",
                            deliveryMethod === "packeta" ? "border-[#FFAE00] bg-[#FFAE00]/5" : "border-neutral-200 bg-white hover:border-neutral-300",
                          ].join(" ")}
                        >
                          <div className="flex items-center justify-between">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-[#b07a00]">
                              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                              <polyline points="9 22 9 12 15 12 15 22"/>
                            </svg>
                            {deliveryMethod === "packeta" && (
                              <div className="flex h-4 w-4 items-center justify-center rounded-full bg-[#FFAE00]">
                                <svg width="8" height="8" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                              </div>
                            )}
                          </div>
                          <div className="text-xs font-bold text-neutral-900">{t("Packeta")}</div>
                          <div className="text-xs font-extrabold text-neutral-900">{formatEur(SHIPPING_RATES.PACKETA)}</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeliveryMethod("courier")}
                          className={[
                            "flex flex-col gap-1 rounded-2xl border-2 p-3 text-left transition-all",
                            deliveryMethod === "courier" ? "border-[#FFAE00] bg-[#FFAE00]/5" : "border-neutral-200 bg-white hover:border-neutral-300",
                          ].join(" ")}
                        >
                          <div className="flex items-center justify-between">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="text-neutral-500">
                              <rect x="1" y="3" width="15" height="13" rx="1"/>
                              <path d="M16 8h4l3 5v3h-7V8z"/>
                              <circle cx="5.5" cy="18.5" r="2.5"/>
                              <circle cx="18.5" cy="18.5" r="2.5"/>
                            </svg>
                            {deliveryMethod === "courier" && (
                              <div className="flex h-4 w-4 items-center justify-center rounded-full bg-[#FFAE00]">
                                <svg width="8" height="8" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                              </div>
                            )}
                          </div>
                          <div className="text-xs font-bold text-neutral-900">{t("Kuriér")}</div>
                          <div className="text-xs font-extrabold text-neutral-900">{formatEur(SHIPPING_RATES.COURIER)}</div>
                        </button>
                      </div>

                      {deliveryMethod === "packeta" && (
                        <div className="mt-2">
                          {packetaPoint ? (
                            <div className="flex items-center gap-2 rounded-2xl border border-green-200 bg-green-50 px-3 py-2">
                              <svg className="shrink-0 text-green-600" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
                              </svg>
                              <div className="flex-1 min-w-0">
                                <div className="truncate text-xs font-bold text-neutral-900">{packetaPoint.name}</div>
                                <div className="truncate text-[11px] text-neutral-600">{packetaPoint.city}</div>
                              </div>
                              <button type="button" onClick={openPacketaWidget} className="shrink-0 rounded-lg border border-neutral-200 bg-white px-2 py-1 text-[11px] font-semibold text-neutral-600 hover:bg-neutral-50">
                                {t("Zmeniť")}
                              </button>
                            </div>
                          ) : (
                            <button type="button" onClick={openPacketaWidget} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-3 py-3 text-xs font-semibold text-neutral-600 transition hover:border-[#FFAE00] hover:bg-[#FFAE00]/5">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
                              </svg>
                              {t("Vybrať výdajné miesto →")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Contact info */}
                    {sessionStatus === "authenticated" && (
                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <div className="text-sm font-extrabold text-neutral-800">{t("Kontaktné údaje")}</div>
                          <button type="button" onClick={() => setEditingContact((v) => !v)} className="text-xs font-semibold text-[#FFAE00] hover:text-[#b07a00]">
                            {editingContact ? t("Zatvoriť") : t("Upraviť")}
                          </button>
                        </div>
                        {!editingContact ? (
                          <div className="rounded-2xl border border-neutral-200 bg-neutral-50 px-3 py-2">
                            {contactForm.name ? (
                              <div className="space-y-0.5 text-xs">
                                <div className="font-semibold text-neutral-900">{contactForm.name}</div>
                                {contactForm.phone && <div className="text-neutral-500">{contactForm.phone}</div>}
                                {deliveryMethod === "courier" && contactForm.shippingStreet && (
                                  <div className="text-neutral-600">{contactForm.shippingStreet}, {contactForm.shippingCity}</div>
                                )}
                                {deliveryMethod === "courier" && !contactForm.shippingStreet && (
                                  <div className="font-medium text-orange-600">{t("Dodacia adresa chýba — kliknite Upraviť")}</div>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-neutral-400">
                                {t("Profil sa načítava… alebo")}{" "}
                                <button type="button" onClick={() => setEditingContact(true)} className="text-[#FFAE00] underline">{t("Upraviť")}</button>
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-3 rounded-2xl border border-neutral-200 bg-neutral-50 p-3">
                            <div className="grid gap-2 grid-cols-2">
                              <CField label={t("Meno")} value={contactForm.name} onChange={(v) => setContactForm((f) => ({ ...f, name: v }))} />
                              <CField label={t("Telefón")} value={contactForm.phone} onChange={(v) => setContactForm((f) => ({ ...f, phone: v }))} />
                            </div>
                            {deliveryMethod === "courier" && (
                              <>
                                <div className="text-[10px] font-bold uppercase tracking-widest text-neutral-400">Dodacia adresa</div>
                                <div className="grid gap-2 grid-cols-2">
                                  <CField label={t("Meno na balíku")} value={contactForm.shippingName} onChange={(v) => setContactForm((f) => ({ ...f, shippingName: v }))} />
                                  <CField label={t("Ulica")} value={contactForm.shippingStreet} onChange={(v) => setContactForm((f) => ({ ...f, shippingStreet: v }))} />
                                  <CField label={t("Mesto")} value={contactForm.shippingCity} onChange={(v) => setContactForm((f) => ({ ...f, shippingCity: v }))} />
                                  <CField label={t("PSČ")} value={contactForm.shippingZip} onChange={(v) => setContactForm((f) => ({ ...f, shippingZip: v }))} />
                                </div>
                              </>
                            )}
                            <p className="text-[10px] text-neutral-400">
                              {t("Firemné údaje a fakturačnú adresu upravíte v")}{" "}
                              <a href="/ucet" className="text-[#FFAE00] underline">{t("nastaveniach účtu")}</a>.
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Payment method */}
                    <div>
                      <div className="mb-3 text-sm font-extrabold text-neutral-800">{t("Spôsob platby")}</div>
                      <div className="grid gap-2 grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("CARD")}
                          className={[
                            "flex flex-col gap-1 rounded-2xl border-2 p-3 text-left transition-all",
                            paymentMethod === "CARD" ? "border-[#FFAE00] bg-[#FFAE00]/5" : "border-neutral-200 bg-white hover:border-neutral-300",
                          ].join(" ")}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FFAE00]">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/>
                              </svg>
                            </div>
                            {paymentMethod === "CARD" && (
                              <div className="flex h-4 w-4 items-center justify-center rounded-full bg-[#FFAE00]">
                                <svg width="8" height="8" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                              </div>
                            )}
                          </div>
                          <div className="text-xs font-bold text-neutral-900">{t("Platba kartou")}</div>
                          <div className="text-[11px] text-neutral-500">Stripe</div>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (sessionStatus !== "authenticated") { setShowTransferModal(true); }
                            else { setPaymentMethod("TRANSFER"); }
                          }}
                          className={[
                            "flex flex-col gap-1 rounded-2xl border-2 p-3 text-left transition-all",
                            paymentMethod === "TRANSFER" ? "border-orange-400 bg-orange-50" : "border-neutral-200 bg-white hover:border-neutral-300",
                          ].join(" ")}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>
                              </svg>
                            </div>
                            {paymentMethod === "TRANSFER" && (
                              <div className="flex h-4 w-4 items-center justify-center rounded-full bg-orange-400">
                                <svg width="8" height="8" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                              </div>
                            )}
                          </div>
                          <div className="text-xs font-bold text-neutral-900">{t("Prevod")}</div>
                          <div className="text-[11px] text-neutral-500">
                            IBAN SK{" "}
                            {sessionStatus !== "authenticated" && (
                              <span className="rounded-full bg-orange-100 px-1 py-0.5 text-[10px] font-bold text-orange-700">{t("účet")}</span>
                            )}
                          </div>
                        </button>
                      </div>
                      {paymentMethod === "TRANSFER" && (
                        <div className="mt-2 rounded-2xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800">
                          {t("Platobné údaje (IBAN, VS, sumu) dostanete emailom. Výroba začne po prijatí platby.")}
                        </div>
                      )}
                    </div>

                    {/* Zľavový kupón */}
                    <div>
                      <div className="mb-2 text-sm font-extrabold text-neutral-800">{t("Zľavový kupón")}</div>
                      {coupon ? (
                        <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-[#FFAE00] bg-[#FFAE00]/10 px-4 py-3">
                          <div className="text-sm">
                            <span className="font-mono font-bold tracking-wider text-neutral-900">{coupon.code}</span>
                            <span className="ml-2 font-semibold text-[#b07a00]">−{coupon.percent} %</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => { setCoupon(null); setCouponInput(""); }}
                            className="text-xs font-semibold text-neutral-500 underline hover:text-neutral-900"
                          >
                            {t("Odstrániť")}
                          </button>
                        </div>
                      ) : (
                        <form
                          onSubmit={(e) => { e.preventDefault(); applyCoupon(); }}
                          className="flex gap-2"
                        >
                          <input
                            value={couponInput}
                            onChange={(e) => { setCouponInput(e.target.value); setCouponError(null); }}
                            placeholder={t("Zadajte kód kupónu")}
                            autoCapitalize="characters"
                            className="min-w-0 flex-1 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-sm font-semibold uppercase tracking-wider outline-none placeholder:normal-case placeholder:font-normal placeholder:tracking-normal focus:border-[#FFAE00]"
                          />
                          <button
                            type="submit"
                            disabled={couponLoading || !couponInput.trim()}
                            className="rounded-2xl bg-neutral-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50"
                          >
                            {couponLoading ? "…" : t("Použiť")}
                          </button>
                        </form>
                      )}
                      {couponError && <div className="mt-2 text-xs font-semibold text-red-600">{couponError}</div>}
                    </div>

                    {/* Price summary */}
                    <div className="rounded-2xl bg-neutral-50 px-4 py-3 text-sm">
                      <div className="flex justify-between text-neutral-600">
                        <span>{t("Výroba")} ({cartItems.length} {cartItems.length === 1 ? t("model") : t("modely/modelov")})</span>
                        <span className="font-semibold">{formatEur(productionBeforeDiscountWithVat)}</span>
                      </div>
                      {cartFlexibleDiscountEur > 0 && (
                        <div className="flex justify-between text-[#b07a00]">
                          <span>{t("Zľava za flexibilitu materiálu/farby")}</span>
                          <span className="font-semibold">−{formatEur(cartFlexibleDiscountEur)}</span>
                        </div>
                      )}
                      {(coupon || promoPercentInCart > 0) && couponDiscountWithVat > 0.004 && (
                        <div className="flex justify-between text-[#b07a00]">
                          <span>{coupon ? t("Zľavový kupón") : t("Akciová zľava")} −{coupon ? coupon.percent : promoPercentInCart} %</span>
                          <span className="font-semibold">−{formatEur(couponDiscountWithVat)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-neutral-600">
                        <span>{t("Doprava")}</span>
                        <span className="font-semibold">{formatEur(shippingCostWithVat)}</span>
                      </div>
                      <div className="mt-2 flex justify-between border-t border-neutral-200 pt-2 text-base font-extrabold text-neutral-900">
                        <span>{t("Celkom s DPH")}</span>
                        <span>{formatEur(grandTotal)}</span>
                      </div>
                    </div>

                    {/* Terms + Order button */}
                    <div className="space-y-3">
                      <label className={[
                        "flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-3 transition-colors",
                        termsAccepted ? "border-[#FFAE00] bg-[#FFAE00]/5" : "border-neutral-200 bg-white hover:border-neutral-300",
                      ].join(" ")}>
                        <div className={[
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors",
                          termsAccepted ? "border-[#FFAE00] bg-[#FFAE00]" : "border-neutral-300 bg-white",
                        ].join(" ")}>
                          {termsAccepted && (
                            <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                              <path d="M2 6l3 3 5-5" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                        </div>
                        <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} className="sr-only" />
                        <span className="text-xs leading-5 text-neutral-700">
                          {t("Súhlasím so")}{" "}
                          <a href="/podmienky" target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="font-semibold text-neutral-900 underline hover:text-[#b07a00]">{t("VOP")}</a>
                        </span>
                      </label>

                      {/* Dobrovoľné — nepatrí do disabled podmienky tlačidla nižšie. */}
                      <label className={[
                        "flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-3 transition-colors",
                        allowModelAdjustments ? "border-[#FFAE00] bg-[#FFAE00]/5" : "border-neutral-200 bg-white hover:border-neutral-300",
                      ].join(" ")}>
                        <div className={[
                          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors",
                          allowModelAdjustments ? "border-[#FFAE00] bg-[#FFAE00]" : "border-neutral-300 bg-white",
                        ].join(" ")}>
                          {allowModelAdjustments && (
                            <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                              <path d="M2 6l3 3 5-5" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                        </div>
                        <input
                          type="checkbox"
                          checked={allowModelAdjustments}
                          onChange={(e) => setAllowModelAdjustments(e.target.checked)}
                          className="sr-only"
                        />
                        <span className="text-xs leading-5 text-neutral-700">
                          <span className="font-semibold text-neutral-900">{t("Nepovinné:")}</span>{" "}
                          {t("Model môžete mierne upraviť, ak to zlepší kvalitu tlače.")}
                        </span>
                      </label>

                      <button
                        disabled={
                          !allItemsPriced || orderLoading ||
                          (deliveryMethod === "packeta" && !packetaPoint) ||
                          !termsAccepted
                        }
                        onClick={paymentMethod === "TRANSFER" ? payByTransfer : payByCard}
                        className={[
                          "w-full rounded-2xl px-5 py-3.5 text-sm font-extrabold shadow-sm transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50",
                          paymentMethod === "TRANSFER" ? "bg-orange-500 text-white" : "bg-[#FFAE00] text-black",
                        ].join(" ")}
                      >
                        {orderLoading
                          ? (paymentMethod === "TRANSFER" ? t("Vytváram objednávku…") : t("Presmerúvam…"))
                          : (paymentMethod === "TRANSFER" ? t("Objednať — zaplatiť prevodom") : t("Objednať a zaplatiť kartou"))}
                      </button>
                    </div>
                  </div>
                )}

                {cartItems.length === 0 && (
                  <div className="rounded-2xl border-2 border-dashed border-neutral-200 px-5 py-8 text-center text-sm text-neutral-400">
                    {t("Pridajte modely do košíka nahraním STL súboru.")}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:px-6">
        {/* Celý úvod aj hlavička konfigurátora otvárajú výber súboru (ľudia na ne
            klikali v domnení, že sú tlačidlom). Len kým nie je vložený model. */}
        <section
          className={["mb-5 text-center sm:mb-12", !activeItem && !build ? "cursor-pointer" : ""].join(" ")}
          onClick={openFilePicker}
          title={!activeItem && !build ? t("Kliknite a vyberte súbor s 3D modelom") : undefined}
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1 text-sm text-neutral-700 shadow-sm">
            <span className="inline-block h-2 w-2 rounded-full bg-[#FFAE00]" />
            {t("Online konfigurátor 3D tlače")}
          </div>

          {/* Na mobile kratší úvod — nahratie modelu musí byť vidieť už na prvej obrazovke. */}
          <h1 className="mx-auto mt-3 max-w-5xl text-[28px] font-extrabold leading-tight tracking-tight sm:mt-5 sm:text-4xl md:text-6xl">
            {t("Nahrajte váš model, vyberte si parametre a my váš model dostaneme až k vám")}
          </h1>

          <p className="mx-auto mt-4 hidden max-w-3xl text-base leading-relaxed text-neutral-600 sm:block md:text-lg">
            {t("Nahrajte STL súbor, vyberte materiál, kvalitu, pevnosť, farbu a počet kusov. Systém automaticky vypočíta cenu a po dokončení objednávky vám model vyrobíme a odošleme priamo na adresu.")}
          </p>
        </section>

        <section id="kalkulator" className="scroll-mt-24 bg-white sm:rounded-3xl sm:border sm:border-neutral-200 sm:p-6 sm:shadow-sm">
          <div
            className={["hidden flex-wrap items-start justify-between gap-4 sm:flex", !activeItem && !build ? "cursor-pointer" : ""].join(" ")}
            onClick={openFilePicker}
          >
            <div>
              <div className="text-sm font-semibold text-neutral-500">{t("Konfigurátor")}</div>
              <h2 className="mt-1 text-2xl font-extrabold tracking-tight">
                {t("Nahraj model a nastav parametre tlače")}
              </h2>
              <p className="mt-2 max-w-2xl text-sm text-neutral-600">
                {t("Zákazník si vykliká parametre modelu a konfigurátor ich automaticky premietne do ceny.")}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            <ContactNoticeBanner />

            {/* Len pre administrátorov: každý model ako .v3d aj s nastavením. */}
            <AdminConfigTools cartItems={cartItems} />

            {/* Prepínač modelov — kým nie je vybraný žiadny (napr. pri pridávaní ďalšieho). */}
            {cartItems.length > 0 && !activeItem && modelChips}

            {/* Upload box — always mounted (so its SVG-thickness state
                survives), only the dropzone itself hides once an item
                is active. This lets a customer keep adjusting the
                height of an SVG-derived model after it's inserted. */}
            <div data-tlacko="upload" className={activeItem ? "" : "rounded-3xl border border-neutral-200 bg-neutral-50 p-4 sm:p-5"}>
              {!activeItem && (
                <div className="flex items-center gap-3 mb-4">
                  <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black text-sm font-bold text-white">1</div>
                  <div>
                    <div className="text-sm font-semibold text-neutral-500">{t("Krok 1")}</div>
                    <div className="text-lg font-extrabold">{t("Nahraj STL")}</div>
                  </div>
                </div>
              )}
              <UploadBox
                ref={uploadBoxRef}
                onUploadingChange={(value) => {
                  if (value) setBuild({ file: null, phase: "upload", progress: 0, result: null });
                  // Pri chybe animáciu zavrieme hneď (úspech dobehne cez onFinished).
                  else setBuild((b) => (b?.result ? b : null));
                }}
                onUploaded={(u) => setBuild((b) => (b ? { ...b, result: u } : b))}
                hideDropzone={!!activeItem || !!build}
                onPreviewFile={(file) => setBuild((b) => (b ? { ...b, file } : b))}
                onProgress={(phase, progress) => setBuild((b) => (b ? { ...b, phase, progress } : b))}
                activeScalePct={activeItem?.config.scalePct}
              />
              {productError && !build && (
                <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {productError}
                </div>
              )}
              {build && (
                <div className={activeItem ? "" : "mt-4"}>
                  <ModelBuildAnimation
                    file={build.file}
                    phase={build.phase}
                    progress={build.progress}
                    done={!!build.result}
                    onFinished={() => finishBuild(build.result)}
                  />
                </div>
              )}
            </div>

            {/* Active item: viewer + configurator */}
            {activeItem && scaledAnalysis && (
              <>
                <ModelSummaryBar
                  dimsX={scaledAnalysis.dimsXmm}
                  dimsY={scaledAnalysis.dimsYmm}
                  dimsZ={scaledAnalysis.dimsZmm}
                  volume={scaledAnalysis.volumeCm3}
                  totalWithVat={formatPriceWithVat(activeItem.pricing?.total ?? null)}
                />

                <div className="rounded-3xl border border-neutral-200 bg-white p-3 sm:p-5">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black text-sm font-bold text-white">2</div>
                    <div>
                      <div className="text-sm font-semibold text-neutral-500">{t("Krok 2")}</div>
                      <div className="text-lg font-extrabold">{t("3D náhľad")}</div>
                    </div>
                  </div>
                  <div className="mb-3">{modelChips}</div>
                  <div className="relative">
                    <StlViewer
                      key={`${activeItem.fileKey}-${activeItem.config.scalePct}`}
                      fileKey={activeItem.fileKey}
                      title={t("Model sa dá otáčať a zoomovať")}
                      colorId={activeItem.config.colorFlexible ? "gray" : activeItem.config.color}
                      height={380}
                      scalePct={activeItem.config.scalePct}
                      partColors={activeItem.config.partColors}
                      onPartColorsChange={handlePartColors}
                      multicolorAllowed={multicolorAllowedFor(activeItem.config.material) && !activeItem.config.colorFlexible}
                      multicolorBlockedReason={
                        !multicolorAllowedFor(activeItem.config.material)
                          ? t("Viacfarebnú tlač robíme len z PLA. Prepnite materiál na PLA.")
                          : t("Pri viacfarebnej tlači vyberáte farby sami — zrušte voľbu „Nezáleží mi na farbe“.")
                      }
                    />
                    {activeItem.config.protectedFile && <ProtectedWatermark />}
                  </div>
                  {activeItem.config.colorFlexible && (
                    <p className="mt-3 rounded-2xl bg-neutral-50 px-4 py-2.5 text-xs text-neutral-600">
                      {t("Farba, ktorú aktuálne vidíte, je")} <span className="font-bold text-neutral-900">{t("ilustračná")}</span> {t("— na farbe vám nezáleží, vyberieme ju podľa dostupnosti.")}
                    </p>
                  )}
                </div>

                <div data-tlacko="settings" className="rounded-3xl border border-neutral-200 bg-white p-3 sm:p-5">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3">
                      <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-black text-sm font-bold text-white">3</div>
                      <div>
                        <div className="text-sm font-semibold text-neutral-500">{t("Krok 3")}</div>
                        <div className="text-lg font-extrabold">{t("Nastav parametre tlače")}</div>
                      </div>
                    </div>
                    <div className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold text-neutral-600">{t("aktuálne")}</div>
                  </div>
                  <Configurator
                    key={`${activeItemId}-${activeItem.fileKey}`}
                    analysis={{
                      volumeCm3: activeItem.analysis.volumeCm3,
                      dimsXmm: activeItem.analysis.dimsXmm,
                      dimsYmm: activeItem.analysis.dimsYmm,
                      dimsZmm: activeItem.analysis.dimsZmm,
                      surfaceAreaCm2: activeItem.analysis.surfaceAreaCm2,
                      supportCm3: activeItem.analysis.supportCm3,
                      printHeightMm: activeItem.analysis.printHeightMm,
                    }}
                    initialConfig={activeItem.config}
                    onQuote={handleQuote}
                    partColors={activeItem.config.partColors}
                    onPartColorsChange={handlePartColors}
                    fileKey={activeItem.fileKey}
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      uploadBoxRef.current?.triggerOpen();
                      setActiveItemId(null);
                    }}
                    className="flex flex-[3] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-neutral-300 bg-neutral-50 px-4 py-4 text-sm font-semibold text-neutral-600 transition hover:border-[#FFAE00] hover:bg-[#FFAE00]/5 hover:text-neutral-900"
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                      <line x1="8" y1="2" x2="8" y2="14"/><line x1="2" y1="8" x2="14" y2="8"/>
                    </svg>
                    {t("Pridať model")}
                  </button>

                  {cartItems.length > 0 && (
                    <button
                      type="button"
                      onClick={openCart}
                      className="flex flex-[7] items-center justify-center gap-2 rounded-2xl bg-[#FFAE00] px-6 py-4 text-base font-extrabold text-black shadow-sm transition hover:bg-[#e09d00]"
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                      </svg>
                      {t("Objednať")}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </section>

        <HowItWorks />
        <MaterialPricing />
        <InstagramFeed />
        <FaqPreview />
      </main>

      {/* Modal: prevod vyžaduje účet */}
      {showTransferModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 px-4" onClick={() => setShowTransferModal(false)}>
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="bg-neutral-900 px-6 pt-6 pb-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>
                    </svg>
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-widest text-white/40">{t("Platba prevodom")}</div>
                    <div className="text-[15px] font-extrabold leading-snug text-white">{t("Vyžaduje prihlásenie")}</div>
                  </div>
                </div>
                <button type="button" onClick={() => setShowTransferModal(false)} className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20">
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round">
                    <line x1="1" y1="1" x2="9" y2="9"/><line x1="9" y1="1" x2="1" y2="9"/>
                  </svg>
                </button>
              </div>
            </div>
            <div className="px-6 pt-5 pb-6">
              <p className="text-[14px] leading-relaxed text-neutral-600">
                {t("Platbu bankovým prevodom môžu využiť iba registrovaní zákazníci. Účet vám umožní sledovať stav objednávky a variabilný symbol je viazaný na váš profil.")}
              </p>
              <ul className="mt-4 space-y-2">
                {["Variabilný symbol spojený s vašou objednávkou", "Stav platby vidíte v histórii objednávok", "Predvyplnená adresa pri ďalšej objednávke"].map((b) => (
                  <li key={b} className="flex items-start gap-2 text-[13px] text-neutral-700">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#FFAE00]">
                      <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="black" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="2 6 5 9 10 3"/>
                      </svg>
                    </span>
                    {t(b)}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex gap-3">
                <a href="/registracia" className="flex-1 rounded-xl bg-[#FFAE00] px-4 py-2.5 text-center text-[13px] font-extrabold text-black transition hover:bg-[#e09d00]">{t("Vytvoriť účet")}</a>
                <a href="/prihlasenie" className="flex-1 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-center text-[13px] font-semibold text-neutral-700 transition hover:bg-neutral-50">{t("Prihlásiť sa")}</a>
              </div>
              <button type="button" onClick={() => setShowTransferModal(false)} className="mt-3 w-full text-center text-[12px] text-neutral-400 transition hover:text-neutral-600">
                {t("Pokračovať s platbou kartou")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">{label}</label>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs text-neutral-900 outline-none transition focus:border-[#FFAE00] focus:ring-1 focus:ring-[#FFAE00]/30"
      />
    </div>
  );
}
