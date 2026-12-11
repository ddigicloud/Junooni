// src/api/admin/vendors/[id]/branding/route.ts

import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getVendorBranding } from "../../vendor-branding"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  try {
    const branding = await getVendorBranding(req.scope, id)
    if (!branding) return res.status(404).json({ message: "Vendor not found" })
    return res.json({ branding })
  } catch (err: any) {
    console.error(`[vendors/${id}/branding]`, err?.message)
    return res.status(500).json({ message: err?.message ?? "Failed to load branding" })
  }
}