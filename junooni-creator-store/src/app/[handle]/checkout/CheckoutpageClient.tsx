"use client"

import { useEffect, useState, useRef } from "react"
import Link from "next/link"
import Image from "next/image"
import { ArrowLeft } from "lucide-react"
import StepIndicator from "@/components/checkout/StepIndicator"
import AddressForm from "@/components/checkout/AddressForm"
import ShippingForm from "@/components/checkout/ShippingForm"
import PaymentForm from "@/components/checkout/PaymentForm"
import ReviewForm from "@/components/checkout/ReviewForm"
import codimage from "../../../../public/cod_black_truck.png"



interface Props {
  vendor: any
  initialStore: any
  cart: any
  handle: string
  step: string
  shippingMethods: any[]
  paymentMethods: any[]
  previewProduct?: any
}

function formatPrice(amount: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0,
  }).format(amount)
}

const MOCK_CART = {
  items: [],
  subtotal: 0,
  shipping_total: 0,
  tax_total: 0,
  total: 0,
  shipping_address: null,
  shipping_methods: [],
  payment_collection: null,
}

export default function CheckoutPageClient({
  vendor, initialStore, cart, handle, step, shippingMethods, paymentMethods, previewProduct,
}: Props) {
  const [store, setStore] = useState(initialStore)
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null)
  const [selectedProvider, setSelectedProvider] = useState<string>("")
  const shippingRef = useRef<HTMLDivElement>(null)
  const paymentRef = useRef<HTMLDivElement>(null)
  const reviewRef = useRef<HTMLDivElement>(null)

  console.log("🏪 store:", store)
  console.log("🏪 store.store_logo:", (store as any)?.store_logo)
  console.log("🏪 vendor.logo:", vendor?.logo)
  console.log("🛒 cart:", JSON.stringify(cart, null, 2))

  const previewCart = previewProduct ? {
    ...MOCK_CART,
    items: [{
      id: "preview_item",
      title: previewProduct.title,
      thumbnail: previewProduct.thumbnail ?? null,
      quantity: 1,
      unit_price: previewProduct.variants?.[0]?.calculated_price?.calculated_amount
        ?? previewProduct.variants?.[0]?.prices?.[0]?.amount
        ?? 49900,
      variant: {
        title: previewProduct.variants?.[0]?.title !== "Default Title"
          ? previewProduct.variants?.[0]?.title
          : null,
      },
    }],
    subtotal: previewProduct.variants?.[0]?.calculated_price?.calculated_amount
      ?? previewProduct.variants?.[0]?.prices?.[0]?.amount
      ?? 49900,
    total: previewProduct.variants?.[0]?.calculated_price?.calculated_amount
      ?? previewProduct.variants?.[0]?.prices?.[0]?.amount
      ?? 49900,
  } : MOCK_CART

  const activeCart = (cart?.items?.length > 0) ? cart : previewCart

  useEffect(() => {
    window.parent?.postMessage({ type: "IFRAME_READY" }, "*")
    const handler = (e: MessageEvent) => {
      if (e.data?.type === "STORE_UPDATE" && e.data.store) {
        setStore(e.data.store)
        setSelectedSectionId(e.data.selectedId ?? null)
      }
    }
    window.addEventListener("message", handler)
    return () => window.removeEventListener("message", handler)
  }, [])

  useEffect(() => {
    const isPreview = new URLSearchParams(window.location.search).get("__preview") === "1"
    if (!isPreview) return
    document.cookie = `_creator_cart_id_${handle}=; max-age=0; path=/;`
  }, [handle])

  useEffect(() => {
    const isPreview = new URLSearchParams(window.location.search).get("__preview") === "1"
    if (isPreview) return

    const target =
      step === "delivery" ? shippingRef.current :
      step === "payment"  ? paymentRef.current  :
      step === "review"   ? reviewRef.current   : null
    if (!target) return

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const timer = setTimeout(() => {
      target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" })
    }, 100)
    return () => clearTimeout(timer)
  }, [step])

  const checkoutSettings: any = store?.checkout_settings ?? {}
  const brandPrimary    = checkoutSettings.accent_color    || store?.primary_color || "#e65100"
  const brandSecondary  = store?.secondary_color ?? "#ac1900"
  const isDark          = store?.template === "bold"
  const pageBgColor     = checkoutSettings.page_bg_color
  const headerBgColor   = checkoutSettings.header_bg_color
  const btnBgColor      = checkoutSettings.btn_bg_color
  const btnTextColor    = checkoutSettings.btn_text_color   ?? "#ffffff"
  const btnBorderRadius = checkoutSettings.btn_border_radius ?? 50
  const summaryBgColor  = checkoutSettings.summary_bg_color
  const summaryRadius   = checkoutSettings.summary_border_radius ?? 16

  const logoSizePx = checkoutSettings.logo_size === "small" ? 24
    : checkoutSettings.logo_size === "large" ? 44
    : 32
  const showBackLink  = checkoutSettings.show_back_link !== false
  const showTrustNote = checkoutSettings.show_trust_note !== false
  const trustNoteText = checkoutSettings.trust_note || "🔒 Secure checkout · SSL encrypted"

  const brandStyles = {
    "--brand-primary":       brandPrimary,
    "--brand-secondary":     brandSecondary,
    "--checkout-btn-bg":     btnBgColor ?? brandPrimary,
    "--checkout-btn-text":   btnTextColor,
    "--checkout-btn-radius": `${btnBorderRadius}px`,
  } as React.CSSProperties

  const fontClass =
    store?.font === "poppins"       ? "font-poppins" :
    store?.font === "playfair"      ? "font-playfair" :
    store?.font === "dm-sans"       ? "font-dm-sans" :
    store?.font === "space-grotesk" ? "font-space-grotesk" :
    store?.font === "nunito"        ? "font-nunito" :
    store?.font === "raleway"       ? "font-raleway" :
    store?.font === "montserrat"    ? "font-montserrat" :
    "font-inter"

  const checkoutSections: any[] = (store?.sections?.page_layouts?.checkout?.sections ?? [])
    .filter((s: any) => !s.hidden)

  const logoMarkInner = (store as any)?.store_logo ? (
    <Image
      src={(store as any).store_logo}
      alt={vendor.name}
      width={logoSizePx * 4}
      height={logoSizePx}
      quality={90}
      className="object-contain w-auto"
      style={{ height: logoSizePx }}
    />
  ) : vendor.logo ? (
    <div className="overflow-hidden rounded-full" style={{ width: logoSizePx, height: logoSizePx }}>
      <Image src={vendor.logo} alt={vendor.name} width={logoSizePx} height={logoSizePx} quality={90} className="object-cover" />
    </div>
  ) : (
    <div
      className="flex items-center justify-center font-bold text-white rounded-full"
      style={{ background: brandPrimary, width: logoSizePx, height: logoSizePx }}
    >
      {vendor.name[0]?.toUpperCase()}
    </div>
  )

  const logoMark = (
    <Link href="/" className="block transition-opacity hover:opacity-80">
      {logoMarkInner}
    </Link>
  )

  const isPreviewMode = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("__preview") === "1"
    : false

  const addressComplete = isPreviewMode || (
    !!activeCart.shipping_address?.first_name &&
    !!activeCart.shipping_address?.address_1 &&
    !!activeCart.shipping_address?.city
  )

  const shippingComplete = isPreviewMode || (
    !!activeCart.shipping_methods?.length &&
    !!activeCart.shipping_methods[0]?.shipping_option_id
  )

  const paymentComplete = isPreviewMode || (
    !!activeCart.payment_collection?.payment_sessions?.find(
      (s: any) => s.status === "pending"
    )
  )

  return (
    // FIX 1: overflow-x-hidden on root prevents ANY child from causing horizontal scroll
    <div
      style={{ ...brandStyles, ...(pageBgColor ? { backgroundColor: pageBgColor } : {}) }}
      className={`min-h-screen overflow-x-hidden ${isDark ? "bg-gray-950" : "bg-gray-50"} ${fontClass}`}
    >
      <header
        className="backdrop-blur-md border-b sticky top-0 z-30"
        style={{
          backgroundColor: headerBgColor ?? (isDark ? "rgba(0,0,0,0.8)" : "rgba(255,255,255,0.9)"),
          borderColor: isDark ? "rgba(255,255,255,0.1)" : "#f3f4f6",
          color: checkoutSettings.header_text_color ?? undefined,
        }}
      >
        <div className="grid items-center h-16 max-w-6xl grid-cols-3 px-4 mx-auto sm:px-6">
          <div className="min-w-0 justify-self-start">
            {checkoutSettings.logo_position === "left" ? (
              <div className="flex items-center gap-3">
                <Link
                  href={`/`}
                  aria-label="Back to store"
                  className={`flex items-center justify-center w-8 h-8 rounded-full transition-colors shrink-0 ${
                    isDark ? "text-white/60 hover:text-white hover:bg-white/10" : "text-gray-500 hover:text-gray-900 hover:bg-gray-100"
                  }`}
                >
                  <ArrowLeft className="w-4 h-4" />
                </Link>
                {logoMark}
              </div>
            ) : (
              <Link
                href={`/`}
                aria-label="Back to store"
                className="flex items-center gap-1.5 text-sm font-medium transition-colors"
                style={{ color: checkoutSettings.header_text_color ?? (isDark ? "rgba(255,255,255,0.6)" : "#6b7280") }}
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                {showBackLink && <span className="hidden sm:inline">Back to store</span>}
              </Link>
            )}
          </div>

          <div className="flex-1 flex justify-center min-w-0 overflow-hidden px-1">
            {checkoutSettings.logo_position !== "left" && logoMark}
          </div>
        </div>
      </header>

      {checkoutSettings.banner_text && (
        <div className="px-4 py-2 text-sm font-medium text-center text-white" style={{ background: brandPrimary }}>
          {checkoutSettings.banner_text}
        </div>
      )}

      <div className="max-w-6xl px-4 py-8 mx-auto sm:px-6">
        {/* FIX 2: overflow-hidden here ensures StepIndicator never bleeds outside */}
        <div className="mb-8 overflow-hidden">
          <StepIndicator currentStep={step} brandPrimary={checkoutSettings.accent_color || brandPrimary} />
        </div>

        {/* FIX 3: Order summary moves ABOVE the form on mobile (order-first),
            goes back to right column on lg. This way the 360px panel never
            sits beside the form on narrow screens and can't force the page wider. */}
        <div className="grid lg:grid-cols-[1fr_360px] gap-6 lg:gap-8 items-start">

          {/* ── Order Summary — shown first on mobile, second column on desktop ── */}
          <div
            className="border shadow-sm p-4 sm:p-6 lg:sticky lg:top-24 lg:order-last w-full min-w-0"
            style={{
              borderRadius: `${summaryRadius}px`,
              backgroundColor: summaryBgColor ?? (isDark ? "#111827" : "#ffffff"),
              borderColor: isDark ? "rgba(255,255,255,0.1)" : "#f3f4f6",
            }}
          >
            <h3 className={`text-xs font-semibold uppercase tracking-widest mb-4 ${isDark ? "text-white/40" : "text-gray-400"}`}>
              Order Summary
            </h3>

            {activeCart.items?.length === 0 ? (
              <div className="py-6 text-center">
                <img
                  src="/minimaltee.jpeg"
                  alt="No items"
                  className="w-16 h-16 object-cover rounded-xl mx-auto mb-3 opacity-40"
                />
                <p className={`text-sm ${isDark ? "text-white/40" : "text-gray-400"}`}>No items in cart</p>
                <p className={`mt-1 text-xs opacity-60 ${isDark ? "text-white/30" : "text-gray-400"}`}>
                  Add products to see your order summary
                </p>
              </div>
            ) : (
              <div className="mb-4 space-y-4">
                {activeCart.items?.map((item: any) => (
                  <div key={item.id} className="flex items-center gap-3 min-w-0">
                    <div className="relative bg-gray-100 w-14 h-14 rounded-xl shrink-0">
                      {item.metadata?.is_cod_fee ? (
                        <Image src={codimage} alt="COD Fee" fill quality={90} className="object-contain rounded-xl" />
                      ) : item.thumbnail && !item.thumbnail.includes("placehold") ? (
                        <Image src={item.thumbnail} alt={item.title} fill quality={90} className="object-cover rounded-xl" />
                      ) : (
                        <img
                          src="/minimaltee.jpeg"
                          alt={item.title}
                          className="w-full h-full object-cover rounded-xl opacity-60"
                        />
                      )}
                      <div
                        className="absolute -top-1 -right-1 w-5 h-5 rounded-full text-white text-[10px] flex items-center justify-center font-bold"
                        style={{ background: brandPrimary }}
                      >
                        {item.quantity}
                      </div>
                    </div>
                    {/* FIX 4: min-w-0 + truncate on title, price never shrinks below content */}
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium truncate ${isDark ? "text-white" : "text-gray-900"}`}>
                        {item.title}
                      </p>
                      {item.variant?.title && item.variant.title !== "Default Title" && (
                        <p className="text-xs text-gray-400 truncate">{item.variant.title}</p>
                      )}
                    </div>
                    <p className={`text-sm font-semibold shrink-0 pl-2 ${isDark ? "text-white" : "text-gray-900"}`}>
                      {formatPrice((item.unit_price ?? 0) * item.quantity)}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className={`border-t ${isDark ? "border-white/10" : "border-gray-100"} pt-4 space-y-2.5`}>
              <div className={`flex justify-between text-sm ${isDark ? "text-white/50" : "text-gray-500"}`}>
                <span>Subtotal</span>
                <span>{formatPrice(activeCart.item_subtotal ?? 0)}</span>
              </div>
              {(activeCart.shipping_subtotal ?? 0) > 0 && (
                <div className={`flex justify-between text-sm ${isDark ? "text-white/50" : "text-gray-500"}`}>
                  <span>Shipping</span>
                  <span>{formatPrice(activeCart.shipping_subtotal)}</span>
                </div>
              )}
              {(activeCart.shipping_subtotal ?? 0) === 0 && shippingComplete && (
                <div className={`flex justify-between text-sm ${isDark ? "text-white/50" : "text-gray-500"}`}>
                  <span>Shipping</span>
                  <span className="font-medium text-green-600">Free</span>
                </div>
              )}
              {(activeCart.tax_total ?? 0) > 0 && (
                <div className={`flex justify-between text-sm ${isDark ? "text-white/50" : "text-gray-500"}`}>
                  <span>Tax</span>
                  <span>{formatPrice(activeCart.tax_total)}</span>
                </div>
              )}
              <div className={`flex justify-between text-base font-bold pt-2 border-t ${isDark ? "border-white/10 text-white" : "border-gray-100 text-gray-900"}`}>
                <span>Total</span>
                <span style={{ color: brandPrimary }}>{formatPrice(activeCart.total ?? 0)}</span>
              </div>
            </div>

            {showTrustNote && (
              <p className={`text-[11px] text-center mt-4 ${isDark ? "text-white/40" : "text-gray-400"}`}>
                {trustNoteText}
              </p>
            )}
          </div>

          {/* ── Forms — second on mobile, first column on desktop ── */}
          <div className="min-w-0 space-y-4 w-full">
            <AddressForm
              cart={activeCart}
              handle={handle}
              brandPrimary={btnBgColor ?? brandPrimary}
              isDark={isDark}
              btnTextColor={btnTextColor}
              btnBorderRadius={btnBorderRadius}
            />

            {(step === "delivery" || step === "payment" || step === "review") && addressComplete && (
              <div ref={shippingRef} className="scroll-mt-24">         
                <ShippingForm
                  cart={activeCart}
                  shippingMethods={shippingMethods ?? []}
                  handle={handle}
                  brandPrimary={btnBgColor ?? brandPrimary}
                  isDark={isDark}
                  btnTextColor={btnTextColor}
                  btnBorderRadius={btnBorderRadius}
                />
              </div>                          
            )}

            {(step === "payment" || step === "review") && shippingComplete && (
              <div ref={paymentRef} className="scroll-mt-24">           
                <PaymentForm
                  cart={activeCart}
                  paymentMethods={paymentMethods ?? []}
                  handle={handle}
                  brandPrimary={btnBgColor ?? brandPrimary}
                  isDark={isDark}
                  onProviderChange={setSelectedProvider}
                  btnTextColor={btnTextColor}
                  btnBorderRadius={btnBorderRadius}
                />
              </div>                          
            )}

            {step === "review" && paymentComplete && (
              <div ref={reviewRef} className="scroll-mt-24">           
                <ReviewForm
                  cart={activeCart}
                  handle={handle}
                  brandPrimary={btnBgColor ?? brandPrimary}
                  isDark={isDark}
                  btnTextColor={btnTextColor}
                  storeName={vendor.name}        // ← add this
                  storeLogo={(store as any)?.store_logo ?? vendor?.logo ?? undefined}
                  btnBorderRadius={btnBorderRadius}
                />
              </div>                           
            )}

            {/* ── Editor-added sections ── */}
            {checkoutSections.map((section: any) => (
              <div
                key={section.id}
                className={selectedSectionId === section.id ? "ring-2 ring-orange-400 rounded-xl" : undefined}
              >
                {section.type === "divider" && (
                  <div style={{
                    paddingTop: section.padding_top ?? 16,
                    paddingBottom: section.padding_bottom ?? 16,
                    backgroundColor: section.background_color ?? undefined,
                  }}>
                    <hr style={{
                      borderColor: section.color ?? "#e5e7eb",
                      borderTopWidth: section.thickness ?? 1,
                    }} />
                  </div>
                )}
                {section.type === "text" && section.text && (
                  <div
                    className={`prose prose-sm max-w-none ${isDark ? "prose-invert" : ""}`}
                    dangerouslySetInnerHTML={{ __html: section.text }}
                  />
                )}
                {section.type === "html" && section.html_content && (
                  <div dangerouslySetInnerHTML={{ __html: section.html_content }} />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}