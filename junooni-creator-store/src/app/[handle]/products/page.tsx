import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { getStoreShell, getStoreProducts } from "@/lib/api"
import ProductsPageClient from "@/components/store/ProductsPageClient"
import JsonLd from "@/components/JsonLd"

interface Props {
  params: { handle: string }
  searchParams: { [key: string]: string | undefined }
}

export const revalidate = 30

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const data = await getStoreShell(params.handle)
  if (!data) return { title: "Products" }

  const page = Math.max(1, parseInt(searchParams.page ?? "1"))
  const canonicalUrl = `https://${params.handle}.junooni.com/products${page > 1 ? `?page=${page}` : ""}`
  const title = `All Products — ${data.vendor.name}`
  const description = `Browse all products from ${data.vendor.name} on JUNOONI.`

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: "JUNOONI",
      type: "website",
      images: data.vendor.logo ? [{ url: data.vendor.logo }] : [],
    },
  }
}

export default async function AllProductsPage({ params, searchParams }: Props) {
  const page = Math.max(1, parseInt(searchParams.page ?? "1"))

  const [storeData, productsData] = await Promise.all([
    getStoreShell(params.handle),
    getStoreProducts(params.handle, page),
  ])

  if (!storeData) notFound()

  const { vendor, store, collections } = storeData
  const products = productsData?.products ?? []

  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `All Products — ${vendor.name}`,
    url: `https://${params.handle}.junooni.com/products`,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: products.map((p: any, i: number) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `https://${params.handle}.junooni.com/products/${p.handle}`,
        name: p.title,
      })),
    },
  }

  return (
    <>
      <JsonLd data={collectionSchema} />
      <ProductsPageClient
        vendor={vendor}
        initialStore={store}
        products={products}
        categories={productsData?.categories ?? []}
        collections={collections ?? []}
        handle={params.handle}
      />
    </>
  )
}