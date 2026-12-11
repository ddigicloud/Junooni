// src/api/admin/vendors/[id]/customers/route.ts
//
// Finds customers who have ordered from this creator, using the link your
// order emails already rely on: order.metadata.vendor_orders[].vendor_handle
// (also matches vendor_id, or metadata.vendor_id / metadata.storeHandle).

import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { getVendorBranding } from "../../vendor-branding"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id: vendorId } = req.params

  try {
    const branding = await getVendorBranding(req.scope, vendorId)
    if (!branding) return res.status(404).json({ message: "Vendor not found" })

    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const handle = branding.handle

    const isThisVendor = (o: any): boolean => {
      const m = o?.metadata ?? {}
      const vo = m.vendor_orders
      if (Array.isArray(vo)) {
        if (vo.some((x: any) => x?.vendor_id === vendorId || x?.vendor_handle === handle)) {
          return true
        }
      }
      return m.vendor_id === vendorId || m.storeHandle === handle
    }

    const seen = new Set<string>()
    const customers: Array<{ email: string; name: string }> = []
    let matchedOrders = 0

    const PAGE = 500
    let skip = 0
    for (;;) {
      const { data: orders } = await query.graph({
        entity: "order",
        fields: [
          "id",
          "email",
          "metadata",
          "customer.email",
          "customer.first_name",
          "customer.last_name",
          "shipping_address.first_name",
          "shipping_address.last_name",
        ],
        pagination: { skip, take: PAGE },
      })

      for (const o of orders as any[]) {
        if (!isThisVendor(o)) continue
        matchedOrders++

        const email = String(o.customer?.email || o.email || "").toLowerCase().trim()
        if (!email || seen.has(email)) continue
        seen.add(email)

        const first = o.customer?.first_name || o.shipping_address?.first_name || ""
        const last = o.customer?.last_name || o.shipping_address?.last_name || ""
        customers.push({ email, name: [first, last].filter(Boolean).join(" ").trim() || email })
      }

      if (orders.length < PAGE) break
      skip += PAGE
    }

    return res.json({ customers, total: customers.length, matched_orders: matchedOrders })
  } catch (err: any) {
    console.error(`[vendors/${vendorId}/customers]`, err?.message)
    // Modal falls back to manual add
    return res.json({ customers: [], total: 0, error: err?.message })
  }
}