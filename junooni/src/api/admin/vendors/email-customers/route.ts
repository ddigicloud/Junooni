// src/api/admin/vendors/email-customers/route.ts

import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { INotificationModuleService } from "@medusajs/types"
import { getVendorBranding } from "../vendor-branding"

// ─── Build the full branded HTML email ───────────────────────────────────────
function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

// Same look as the order-placed email: cream background, white rounded card,
// centered store logo, store brand colour, NO Junooni footer.
function buildBrandedHtml(params: {
  vendor_name: string
  vendor_logo?: string | null
  vendor_color?: string | null
  vendor_store_url?: string | null
  customer_name?: string
  html_content: string
}): string {
  const name = esc(params.vendor_name)
  const brandColor = /^#[0-9a-fA-F]{3,8}$/.test(params.vendor_color || "")
    ? (params.vendor_color as string)
    : "#e65100"
  const storeUrl = params.vendor_store_url ? params.vendor_store_url.replace(/\/$/, "") : null
  const contactUrl = storeUrl ? `${storeUrl}/pages/contact` : "https://junooni.com/in/contact-us"
  const firstName =
    params.customer_name && !params.customer_name.includes("@")
      ? esc(params.customer_name.trim().split(" ")[0])
      : ""

  const header = params.vendor_logo
    ? `<img src="${esc(params.vendor_logo)}" alt="${name}" height="60" style="display:block;margin:0 auto;max-width:280px;height:60px;object-fit:contain" />`
    : `<div style="font-size:22px;font-weight:700;color:#1a1a1a">${name}</div>`

  const visitLink = storeUrl
    ? `<a href="${esc(storeUrl)}" style="font-size:13px;color:${brandColor};font-weight:600;text-decoration:none">Visit store &rarr;</a>`
    : ""

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${name}</title>
</head>
<body style="margin:0;padding:32px 16px;background-color:#f5f3f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:520px">

          <tr>
            <td style="background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.06)">

              <!-- Store logo -->
              <div style="padding:28px 32px;text-align:center">${header}</div>
              <div style="height:4px;background-color:${brandColor}"></div>

              <!-- Message -->
              <div style="padding:32px;color:#444444;font-size:15px;line-height:1.65">
                <p style="margin:0 0 20px 0;font-size:20px;font-weight:700;color:#1a1a1a">Hi ${firstName || "there"},</p>
                ${params.html_content}
                ${visitLink ? `<p style="margin:28px 0 0 0">${visitLink}</p>` : ""}
              </div>

            </td>
          </tr>

          <!-- Help + footer (store branding only) -->
          <tr>
            <td style="padding:28px 32px;text-align:center">
              <p style="margin:0 0 4px 0;font-size:13px;color:#666666">Questions?</p>
              <a href="${esc(contactUrl)}" style="font-size:13px;color:${brandColor};font-weight:600;text-decoration:none">Contact Support</a>
              <p style="margin:20px 0 0 0;font-size:11px;color:#999999">&copy; ${new Date().getFullYear()} ${name}</p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

// Replies to these emails go to the JUNOONI admin inbox (same as order emails)
const ADMIN_REPLY_TO = "support@junooni.com"

// ─── POST /admin/vendors/email-customers ─────────────────────────────────────
// Branding (store logo, colour, URL, sender handle) is loaded server-side from
// the creator's vendor_store, so the client only sends the vendor id.
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const {
    vendor_id,
    customer_emails,
    customer_names = {},
    subject,
    html_content,
  } = req.body as {
    vendor_id: string
    customer_emails: string[]
    customer_names?: Record<string, string>
    subject: string
    html_content: string
  }

  // ── Validate ──
  if (!vendor_id) return res.status(400).json({ message: "vendor_id is required" })
  if (!Array.isArray(customer_emails) || customer_emails.length === 0)
    return res.status(400).json({ message: "customer_emails must be a non-empty array" })
  if (!subject?.trim()) return res.status(400).json({ message: "subject is required" })
  if (!html_content?.trim()) return res.status(400).json({ message: "html_content is required" })

  const branding = await getVendorBranding(req.scope, vendor_id)
  if (!branding) return res.status(404).json({ message: "Vendor not found" })

  // ── Deduplicate ──
  const uniqueEmails = [
    ...new Set(customer_emails.map((e) => e.toLowerCase().trim()).filter(Boolean)),
  ]

  const notificationService = req.scope.resolve<INotificationModuleService>(Modules.NOTIFICATION)

  const results = {
    sent: 0,
    failed: 0,
    errors: [] as { email: string; error: string }[],
  }

  const BATCH_SIZE = 10
  const BATCH_DELAY_MS = 1200 // Stay under Resend's 10 req/s cap

  for (let i = 0; i < uniqueEmails.length; i += BATCH_SIZE) {
    const batch = uniqueEmails.slice(i, i + BATCH_SIZE)

    await Promise.allSettled(
      batch.map(async (email) => {
        const brandedHtml = buildBrandedHtml({
          vendor_name: branding.name,
          vendor_logo: branding.logo,
          vendor_color: branding.color,
          vendor_store_url: branding.store_url,
          customer_name: customer_names[email] || undefined,
          html_content,
        })

        try {
          await notificationService.createNotifications({
            to: email,
            channel: "email",
            template: "vendor-branded", // handled in ResendNotificationProviderService
            data: {
              subject: subject.trim(),
              html_content: brandedHtml,
              vendor_name: branding.name,
              vendor_handle: branding.from_handle,
              reply_to: ADMIN_REPLY_TO, // replies go to JUNOONI admin, not the creator
            },
          })
          results.sent++
        } catch (err: any) {
          results.failed++
          results.errors.push({ email, error: err?.message ?? "unknown error" })
        }
      })
    )

    if (i + BATCH_SIZE < uniqueEmails.length) {
      await new Promise((resolve) => setTimeout(resolve, BATCH_DELAY_MS))
    }
  }

  return res.json({
    success: results.failed === 0,
    sent: results.sent,
    failed: results.failed,
    errors: results.errors.slice(0, 20),
  })
}