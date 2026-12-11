// src/api/admin/vendors/vendor-branding.ts
// Shared helper: loads a creator's STORE branding (vendor + vendor_store).
// Not a route file, so Medusa ignores it when registering API routes.

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

export type VendorBranding = {
  vendor_id: string
  name: string
  handle: string
  /** local-part used in the sender address: <from_handle>@junooni.com */
  from_handle: string
  /** store logo (vendor_store.store_logo), falls back to the creator's profile logo */
  logo: string | null
  has_store: boolean
  /** vendor_store.primary_color */
  color: string | null
  /** https://<subdomain>.junooni.com, or the verified custom domain */
  store_url: string | null
  reply_to: string | null
}

export function toEmailLocalPart(s: string): string {
  return (
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "store"
  )
}

export async function getVendorBranding(
  scope: { resolve: (key: any) => any },
  vendorId: string
): Promise<VendorBranding | null> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph({
    entity: "vendor",
    fields: ["id", "name", "handle", "logo", "admins.email", "vendor_store.*"],
    filters: { id: vendorId },
  })

  const v = data?.[0]
  if (!v) return null

  const store = v.vendor_store ?? null

  const host =
    store?.custom_domain && store?.domain_verified
      ? String(store.custom_domain)
      : store?.subdomain
        ? `${store.subdomain}.junooni.com`
        : null

  const store_url = host
    ? `https://${host.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`
    : null

  return {
    vendor_id: v.id,
    name: v.name,
    handle: v.handle,
    from_handle: toEmailLocalPart(v.handle || v.name),
    logo: store?.store_logo || v.logo || null,
    has_store: !!store,
    color: store?.primary_color || null,
    store_url,
    reply_to: v.admins?.[0]?.email ?? null,
  }
}