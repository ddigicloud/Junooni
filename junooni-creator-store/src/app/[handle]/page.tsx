// Password gate is handled by layout.tsx
// This page only renders when layout has confirmed access

import { headers, cookies } from "next/headers"
import { cache } from "react"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { getStorefrontData } from "@/lib/api"
import StoreRenderer from "./StoreRenderer"
import JsonLd from "../../components/JsonLd"

interface Props {
  params: { handle: string }
}

function resolveHandle(paramHandle: string): string {
  const xHandle = headers().get("x-handle")
  return xHandle ?? paramHandle
}

function getAccessToken(handle: string): string {
  return cookies().get(`store_access_${handle}`)?.value ?? ""
}

const fetchStore = cache(async (handle: string, token: string) => {
  return getStorefrontData(handle, {
    noCache: true,
    accessToken: token || undefined,
  })
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const handle = resolveHandle(params.handle)
  const token = getAccessToken(handle)
  const data = await fetchStore(handle, token)
  if (!data) return { title: "Store not found" }
  const { vendor, store } = data

  const canonicalUrl = `https://${handle}.junooni.com/`
  const ogImage = store?.og_image ?? vendor.logo ?? "https://junooni.com/og-default.png"

  return {
    title: store?.seo_title ?? `${vendor.name} — Official Merch`,
    description: store?.seo_description ?? vendor.creator_bio
      ?? `Official merchandise store for ${vendor.name}`,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: store?.seo_title ?? `${vendor.name} — Official Merch`,
      description: store?.seo_description ?? vendor.creator_bio ?? `Official merchandise store for ${vendor.name}`,
      url: canonicalUrl,
      siteName: "JUNOONI",
      type: "website",
      images: [{ url: ogImage }],
    },
    robots: store?.status === "live" ? "index,follow" : "noindex",
    icons: store?.store_favicon ? {
      icon: store.store_favicon,
      shortcut: store.store_favicon,
      apple: store.store_favicon,
    } : undefined,
  }
}

const STATIC_HANDLES = new Set([
  "favicon.ico", "robots.txt", "sitemap.xml", "apple-touch-icon.png",
  "manifest.json",
])

export default async function CreatorStorePage({ params }: Props) {
  const handle = resolveHandle(params.handle)

  if (STATIC_HANDLES.has(handle) || handle.includes(".")) {
    notFound()
  }

  const token = getAccessToken(handle)
  const data = await fetchStore(handle, token)

  if (!data || !data.vendor) notFound()

  const { vendor, store, products, categories, collections, pagination } = data
  const isDraft = store?.status !== "live"

  if (isDraft) {
    return (
      <div style={{
        minHeight: "100vh", display: "flex", alignItems: "center",
        justifyContent: "center", background: "#fafafa",
        fontFamily: "Inter, sans-serif", padding: "1rem",
      }}>
        <div style={{ textAlign: "center", maxWidth: "380px" }}>
          {store?.store_logo
            ? <img src={store.store_logo} alt={vendor.name}
                style={{ height: "52px", objectFit: "contain", marginBottom: "1.5rem", display: "inline-block" }} />
            : (
              <div style={{
                width: "56px", height: "56px", borderRadius: "14px",
                background: `linear-gradient(135deg, ${store?.primary_color ?? "#e65100"}, ${store?.secondary_color ?? "#ac1900"})`,
                display: "inline-flex", alignItems: "center", justifyContent: "center",
                marginBottom: "1.5rem", fontSize: "1.5rem",
              }}>🛍️</div>
            )}
          <h1 style={{ fontSize: "1.4rem", fontWeight: 700, color: "#111", marginBottom: "0.5rem" }}>
            {vendor.name}
          </h1>
          <p style={{ color: "#888", fontSize: "0.9rem", lineHeight: 1.6, marginBottom: "1.5rem" }}>
            Something exciting is coming soon. Check back later!
          </p>
          <a
            href="https://junooni.com/in"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              padding: "0.5rem 1.25rem",
              borderRadius: "8px",
              border: "1px solid #e5e5e5",
              fontSize: "0.8rem",
              color: "#aaa",
              textDecoration: "none",
            }}
          >
            Powered by{" "}
            <img
              src="https://studio.junooni.com/assets/junooni_logo_brand_color-FiOJAWKM.png"
              alt="JUNOONI"
              style={{ height: "18px", objectFit: "contain" }}
            />
          </a>
        </div>
      </div>
    )
  }

  const storeUrl = `https://${handle}.junooni.com/`
  const storeSchema = {
    "@context": "https://schema.org",
    "@type": "OnlineStore",
    name: vendor.name,
    url: storeUrl,
    ...(store?.store_logo || vendor.logo ? { logo: store?.store_logo ?? vendor.logo } : {}),
    ...(vendor.creator_bio ? { description: vendor.creator_bio } : {}),
  }

  return (
    <>
      <JsonLd data={storeSchema} />
      <StoreRenderer
        vendor={vendor}
        store={store}
        products={products ?? []}
        categories={categories ?? []}
        collections={collections ?? []}
        totalProducts={pagination?.total ?? (products ?? []).length}
      />
    </>
  )
}