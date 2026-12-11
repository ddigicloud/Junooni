// src/admin/routes/vendors/email-customers-modal.tsx

import { useEffect, useState } from "react"
import { Badge, Heading, Text } from "@medusajs/ui"
import type { Vendor } from "./send-email-modal"

interface Branding {
  name: string
  from_handle: string
  logo: string | null
  color: string | null
  store_url: string | null
  reply_to: string | null
  has_store: boolean
}

interface Customer {
  email: string
  name: string
  selected: boolean
}

interface SavedTemplate {
  id: string
  name: string
  subject: string
  html_content: string
  created_at: string
}

const TEMPLATES_KEY = "junooni_customer_email_templates"

const DEFAULT_CONTENT = `<p>Hope you're doing great!</p>

<p>We have something exciting to share with you...</p>

<p>Thank you for your continued support!</p>`

interface Props {
  vendor: Vendor
  onClose: () => void
}

function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

// Same look as the order-placed email: cream background, white rounded card,
// centered store logo, store brand colour, NO Junooni footer.
function buildPreviewHtml(params: {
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

export default function EmailCustomersModal({ vendor, onClose }: Props) {
  const [tab, setTab] = useState<"compose" | "preview" | "templates">("compose")
  const [subject, setSubject] = useState(`Message from ${vendor.name}`)
  const [htmlContent, setHtmlContent] = useState(DEFAULT_CONTENT)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [manualEmail, setManualEmail] = useState("")
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ sent: number; failed: number; errors: any[] } | null>(null)
  const [savedTemplates, setSavedTemplates] = useState<SavedTemplate[]>([])
  const [templateName, setTemplateName] = useState("")
  const [showSaveForm, setShowSaveForm] = useState(false)
  const [branding, setBranding] = useState<Branding | null>(null)

  // Load the creator's STORE branding (store logo, colour, URL, sender handle)
  useEffect(() => {
    fetch(`/admin/vendors/${vendor.id}/branding`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setBranding(d.branding ?? null))
      .catch(() => setBranding(null))
  }, [vendor.id])

  // Auto-fetch customers for this vendor
  useEffect(() => {
    setLoading(true)
    fetch(`/admin/vendors/${vendor.id}/customers`, { credentials: "include" })
      .then((r) => r.json())
      .then((data) => {
        const list: Customer[] = (data.customers || []).map((c: any) => ({
          ...c,
          selected: true,
        }))
        setCustomers(list)
      })
      .catch(() => setCustomers([]))
      .finally(() => setLoading(false))
  }, [vendor.id])

  // Load saved templates from localStorage
  useEffect(() => {
    try {
      const stored = localStorage.getItem(TEMPLATES_KEY)
      if (stored) setSavedTemplates(JSON.parse(stored))
    } catch {}
  }, [])

  const selectedCount = customers.filter((c) => c.selected).length
  const allSelected = customers.length > 0 && customers.every((c) => c.selected)
  const someSelected = customers.some((c) => c.selected) && !allSelected

  const toggleAll = () =>
    setCustomers((prev) => prev.map((c) => ({ ...c, selected: !allSelected })))

  const toggleCustomer = (email: string) =>
    setCustomers((prev) =>
      prev.map((c) => (c.email === email ? { ...c, selected: !c.selected } : c))
    )

  const addManualEmail = () => {
    const email = manualEmail.trim().toLowerCase()
    if (!email || !email.includes("@")) return
    if (customers.some((c) => c.email === email)) {
      setManualEmail("")
      return
    }
    setCustomers((prev) => [...prev, { email, name: email, selected: true }])
    setManualEmail("")
  }

  const removeCustomer = (email: string) =>
    setCustomers((prev) => prev.filter((c) => c.email !== email))

  const handleSend = async () => {
    const selected = customers.filter((c) => c.selected)
    if (!selected.length || !subject.trim() || !htmlContent.trim()) return

    setSending(true)
    setResult(null)

    try {
      const customerNames: Record<string, string> = {}
      selected.forEach((c) => (customerNames[c.email] = c.name))

      const res = await fetch("/admin/vendors/email-customers", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendor_id: vendor.id,
          customer_emails: selected.map((c) => c.email),
          customer_names: customerNames,
          subject: subject.trim(),
          html_content: htmlContent,
        }),
      })
      const data = await res.json()
      setResult({ sent: data.sent ?? 0, failed: data.failed ?? 0, errors: data.errors ?? [] })
    } catch {
      setResult({ sent: 0, failed: selected.length, errors: [{ error: "Network error" }] })
    } finally {
      setSending(false)
    }
  }

  const saveTemplate = () => {
    if (!templateName.trim()) return
    const tmpl: SavedTemplate = {
      id: Date.now().toString(),
      name: templateName.trim(),
      subject,
      html_content: htmlContent,
      created_at: new Date().toISOString(),
    }
    const updated = [...savedTemplates, tmpl]
    setSavedTemplates(updated)
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(updated))
    setTemplateName("")
    setShowSaveForm(false)
  }

  const loadTemplate = (tmpl: SavedTemplate) => {
    setSubject(tmpl.subject)
    setHtmlContent(tmpl.html_content)
    setTab("compose")
  }

  const deleteTemplate = (id: string) => {
    const updated = savedTemplates.filter((t) => t.id !== id)
    setSavedTemplates(updated)
    localStorage.setItem(TEMPLATES_KEY, JSON.stringify(updated))
  }

  // Store logo from vendor_store (falls back to the creator's profile logo until loaded)
  const brandLogo = branding ? branding.logo : vendor.logo
  // Sender looks like: "Store Name <handle@junooni.com>" (same as order emails)
  const fromHandle =
    branding?.from_handle ||
    (vendor.handle || vendor.name)
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") ||
    "store"

  const previewHtml = buildPreviewHtml({
    vendor_name: vendor.name,
    vendor_logo: brandLogo,
    vendor_color: branding?.color,
    vendor_store_url: branding?.store_url,
    html_content: htmlContent,
    customer_name: customers.find((c) => c.selected)?.name,
  })


  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        zIndex: 100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        style={{
          background: "#fff",
          borderRadius: "12px",
          width: "100%",
          maxWidth: "1040px",
          height: "88vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(0,0,0,0.3)",
        }}
      >
        {/* ── Header ── */}
        <div
          style={{
            padding: "16px 24px",
            borderBottom: "1px solid #e5e7eb",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: 0,
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {brandLogo ? (
              <img
                src={brandLogo}
                alt={vendor.name}
                style={{ width: "38px", height: "38px", borderRadius: "8px", objectFit: "cover" }}
              />
            ) : (
              <div
                style={{
                  width: "38px",
                  height: "38px",
                  borderRadius: "8px",
                  background: "#111827",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#fff",
                  fontSize: "15px",
                  fontWeight: 700,
                  flexShrink: 0,
                }}
              >
                {vendor.name.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <Heading level="h2" style={{ fontSize: "16px", margin: 0 }}>
                Email Customers — {vendor.name}
              </Heading>
              <Text style={{ fontSize: "12px", color: "#6b7280", margin: 0 }}>
                Sends as{" "}
                <strong style={{ color: "#374151" }}>{vendor.name}</strong>
                {" "}· branded with their store look
              </Text>
            </div>
          </div>

          <button
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              fontSize: "22px",
              color: "#6b7280",
              lineHeight: 1,
              padding: "4px 8px",
              borderRadius: "4px",
            }}
          >
            ×
          </button>
        </div>

        {/* ── Body ── */}
        <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
          {/* Left: Recipients panel */}
          <div
            style={{
              width: "270px",
              borderRight: "1px solid #e5e7eb",
              display: "flex",
              flexDirection: "column",
              flexShrink: 0,
            }}
          >
            {/* Panel header */}
            <div
              style={{
                padding: "12px 16px",
                borderBottom: "1px solid #e5e7eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text style={{ fontSize: "11px", fontWeight: 700, color: "#6b7280", letterSpacing: "0.05em" }}>
                RECIPIENTS
              </Text>
              <span
                style={{
                  background: "#f3f4f6",
                  color: "#374151",
                  fontSize: "11px",
                  padding: "2px 8px",
                  borderRadius: "10px",
                  fontWeight: 600,
                }}
              >
                {selectedCount} selected
              </span>
            </div>

            {/* Select all row */}
            {customers.length > 0 && (
              <div
                style={{
                  padding: "8px 16px",
                  borderBottom: "1px solid #f3f4f6",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  cursor: "pointer",
                }}
                onClick={toggleAll}
              >
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(el) => { if (el) el.indeterminate = someSelected }}
                  onChange={toggleAll}
                  onClick={(e) => e.stopPropagation()}
                  style={{ cursor: "pointer" }}
                />
                <Text style={{ fontSize: "12px", color: "#374151", userSelect: "none" }}>
                  Select all ({customers.length})
                </Text>
              </div>
            )}

            {/* Customer list */}
            <div style={{ flex: 1, overflowY: "auto" }}>
              {loading ? (
                <div style={{ padding: "32px 16px", textAlign: "center" }}>
                  <Text style={{ fontSize: "12px", color: "#9ca3af" }}>Loading customers…</Text>
                </div>
              ) : customers.length === 0 ? (
                <div style={{ padding: "24px 16px", textAlign: "center" }}>
                  <Text style={{ fontSize: "12px", color: "#9ca3af" }}>
                    No past customers found for this creator. Add emails manually below.
                  </Text>
                </div>
              ) : (
                customers.map((c) => (
                  <div
                    key={c.email}
                    style={{
                      padding: "7px 16px",
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      background: c.selected ? "#f0fdf4" : "transparent",
                      borderBottom: "1px solid #f9fafb",
                      cursor: "pointer",
                      transition: "background 0.1s",
                    }}
                    onClick={() => toggleCustomer(c.email)}
                  >
                    <input
                      type="checkbox"
                      checked={c.selected}
                      onChange={() => toggleCustomer(c.email)}
                      onClick={(e) => e.stopPropagation()}
                      style={{ cursor: "pointer", flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {c.name && c.name !== c.email && (
                        <span
                          style={{
                            fontSize: "12px",
                            fontWeight: 500,
                            color: "#111827",
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            display: "block",
                          }}
                        >
                          {c.name}
                        </span>
                      )}
                      <span
                        style={{
                          fontSize: "11px",
                          color: "#6b7280",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          display: "block",
                        }}
                      >
                        {c.email}
                      </span>
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); removeCustomer(c.email) }}
                      style={{
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        color: "#d1d5db",
                        fontSize: "14px",
                        padding: "2px 4px",
                        lineHeight: 1,
                        flexShrink: 0,
                      }}
                      title="Remove"
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Manual add */}
            <div
              style={{
                padding: "12px 16px",
                borderTop: "1px solid #e5e7eb",
                display: "flex",
                gap: "6px",
              }}
            >
              <input
                type="email"
                placeholder="Add email manually…"
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addManualEmail()}
                style={{
                  flex: 1,
                  padding: "7px 10px",
                  border: "1px solid #e5e7eb",
                  borderRadius: "6px",
                  fontSize: "12px",
                  outline: "none",
                }}
              />
              <button
                onClick={addManualEmail}
                style={{
                  padding: "7px 12px",
                  background: "#111827",
                  color: "#fff",
                  border: "none",
                  borderRadius: "6px",
                  fontSize: "14px",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                +
              </button>
            </div>
          </div>

          {/* Right: Compose area */}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            {/* Tabs */}
            <div
              style={{
                display: "flex",
                borderBottom: "1px solid #e5e7eb",
                padding: "0 24px",
                flexShrink: 0,
                gap: "4px",
              }}
            >
              {(["compose", "preview", "templates"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  style={{
                    padding: "12px 16px",
                    background: "none",
                    border: "none",
                    borderBottom: tab === t ? "2px solid #111827" : "2px solid transparent",
                    cursor: "pointer",
                    fontSize: "13px",
                    fontWeight: tab === t ? 600 : 400,
                    color: tab === t ? "#111827" : "#6b7280",
                    marginBottom: "-1px",
                    whiteSpace: "nowrap",
                  }}
                >
                  {t === "compose" ? "✍️ Compose" : t === "preview" ? "👁️ Preview" : "📋 Templates"}
                </button>
              ))}
            </div>

            {/* Tab content */}
            <div style={{ flex: 1, overflowY: "auto", padding: "24px" }}>
              {/* ── COMPOSE ── */}
              {tab === "compose" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
                  {/* Branding badge */}
                  <div
                    style={{
                      padding: "12px 16px",
                      background: "#f0fdf4",
                      border: "1px solid #bbf7d0",
                      borderRadius: "8px",
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    {brandLogo ? (
                      <img
                        src={brandLogo}
                        alt={vendor.name}
                        style={{ width: "30px", height: "30px", borderRadius: "6px", objectFit: "cover", flexShrink: 0 }}
                      />
                    ) : (
                      <div
                        style={{
                          width: "30px",
                          height: "30px",
                          borderRadius: "6px",
                          background: "#111827",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "#fff",
                          fontSize: "12px",
                          fontWeight: 700,
                          flexShrink: 0,
                        }}
                      >
                        {vendor.name.charAt(0)}
                      </div>
                    )}
                    <Text style={{ fontSize: "12px", color: "#166534", lineHeight: 1.5 }}>
                      ✓ Recipient sees this from{" "}
                      <strong>{vendor.name} &lt;{fromHandle}@junooni.com&gt;</strong>
                      <> · replies go to <strong>support@junooni.com</strong></>
                    </Text>
                  </div>

                  {/* Subject */}
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "#374151",
                        marginBottom: "6px",
                      }}
                    >
                      Subject
                    </label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        border: "1px solid #e5e7eb",
                        borderRadius: "8px",
                        fontSize: "14px",
                        outline: "none",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>

                  {/* HTML Body */}
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "#374151",
                        marginBottom: "6px",
                      }}
                    >
                      Email Body (HTML)
                    </label>
                    <textarea
                      value={htmlContent}
                      onChange={(e) => setHtmlContent(e.target.value)}
                      rows={16}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        border: "1px solid #e5e7eb",
                        borderRadius: "8px",
                        fontSize: "13px",
                        fontFamily: "'Fira Code', 'Consolas', monospace",
                        outline: "none",
                        resize: "vertical",
                        boxSizing: "border-box",
                        lineHeight: 1.6,
                        color: "#1f2937",
                      }}
                    />
                    <Text style={{ fontSize: "11px", color: "#9ca3af", marginTop: "4px" }}>
                      Write just the email body in HTML. The vendor's logo, store header, and footer are added automatically — check Preview to see the full email.
                    </Text>
                  </div>

                  {/* Save template */}
                  {showSaveForm ? (
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <input
                        type="text"
                        placeholder="Template name…"
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && saveTemplate()}
                        style={{
                          flex: 1,
                          padding: "8px 10px",
                          border: "1px solid #e5e7eb",
                          borderRadius: "6px",
                          fontSize: "13px",
                          outline: "none",
                        }}
                        autoFocus
                      />
                      <button
                        onClick={saveTemplate}
                        style={{
                          padding: "8px 16px",
                          background: "#111827",
                          color: "#fff",
                          border: "none",
                          borderRadius: "6px",
                          fontSize: "13px",
                          cursor: "pointer",
                          fontWeight: 500,
                        }}
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setShowSaveForm(false)}
                        style={{
                          padding: "8px 14px",
                          background: "#f3f4f6",
                          color: "#374151",
                          border: "none",
                          borderRadius: "6px",
                          fontSize: "13px",
                          cursor: "pointer",
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowSaveForm(true)}
                      style={{
                        alignSelf: "flex-start",
                        padding: "8px 14px",
                        background: "none",
                        border: "1px solid #e5e7eb",
                        borderRadius: "6px",
                        fontSize: "13px",
                        cursor: "pointer",
                        color: "#374151",
                      }}
                    >
                      💾 Save as template
                    </button>
                  )}
                </div>
              )}

              {/* ── PREVIEW ── */}
              {tab === "preview" && (
                <div>
                  <Text style={{ fontSize: "12px", color: "#6b7280", marginBottom: "12px", display: "block" }}>
                    Shows exactly how the email will look — using the first selected customer's name as example.
                  </Text>
                  <div
                    style={{
                      border: "1px solid #e5e7eb",
                      borderRadius: "10px",
                      overflow: "hidden",
                      boxShadow: "0 1px 4px rgba(0,0,0,0.06)",
                    }}
                  >
                    <iframe
                      srcDoc={previewHtml}
                      style={{ width: "100%", height: "520px", border: "none", display: "block" }}
                      sandbox="allow-same-origin"
                      title="Email preview"
                    />
                  </div>
                </div>
              )}

              {/* ── TEMPLATES ── */}
              {tab === "templates" && (
                <div>
                  {savedTemplates.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "48px 16px" }}>
                      <Text style={{ fontSize: "13px", color: "#9ca3af" }}>
                        No saved templates yet. Compose an email and click "Save as template".
                      </Text>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                      {savedTemplates.map((tmpl) => (
                        <div
                          key={tmpl.id}
                          style={{
                            padding: "16px 20px",
                            border: "1px solid #e5e7eb",
                            borderRadius: "10px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: "12px",
                          }}
                        >
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <Text style={{ fontWeight: 600, fontSize: "14px", color: "#111827", display: "block" }}>
                              {tmpl.name}
                            </Text>
                            <Text style={{ fontSize: "12px", color: "#6b7280", display: "block" }}>
                              Subject: {tmpl.subject}
                            </Text>
                            <Text style={{ fontSize: "11px", color: "#9ca3af", display: "block" }}>
                              Saved {new Date(tmpl.created_at).toLocaleDateString("en-IN")}
                            </Text>
                          </div>
                          <div style={{ display: "flex", gap: "8px", flexShrink: 0 }}>
                            <button
                              onClick={() => loadTemplate(tmpl)}
                              style={{
                                padding: "7px 16px",
                                background: "#111827",
                                color: "#fff",
                                border: "none",
                                borderRadius: "6px",
                                fontSize: "12px",
                                cursor: "pointer",
                                fontWeight: 500,
                              }}
                            >
                              Load
                            </button>
                            <button
                              onClick={() => deleteTemplate(tmpl.id)}
                              style={{
                                padding: "7px 14px",
                                background: "#fee2e2",
                                color: "#dc2626",
                                border: "none",
                                borderRadius: "6px",
                                fontSize: "12px",
                                cursor: "pointer",
                                fontWeight: 500,
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* ── Footer / Send bar ── */}
            <div
              style={{
                padding: "16px 24px",
                borderTop: "1px solid #e5e7eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexShrink: 0,
                gap: "12px",
                background: "#fafafa",
              }}
            >
              {/* Result badge */}
              {result ? (
                <div
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    background: result.failed > 0 ? "#fef9c3" : "#f0fdf4",
                    border: `1px solid ${result.failed > 0 ? "#fde047" : "#bbf7d0"}`,
                    fontSize: "12px",
                    color: result.failed > 0 ? "#713f12" : "#166534",
                    fontWeight: 500,
                  }}
                >
                  ✓ {result.sent} sent{result.failed > 0 ? ` · ⚠ ${result.failed} failed` : ""}
                </div>
              ) : (
                <div />
              )}

              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  onClick={onClose}
                  style={{
                    padding: "10px 20px",
                    background: "#f3f4f6",
                    color: "#374151",
                    border: "none",
                    borderRadius: "8px",
                    fontSize: "14px",
                    cursor: "pointer",
                    fontWeight: 500,
                  }}
                >
                  Close
                </button>
                <button
                  onClick={handleSend}
                  disabled={sending || selectedCount === 0}
                  style={{
                    padding: "10px 24px",
                    background: selectedCount === 0 || sending ? "#e5e7eb" : "#111827",
                    color: selectedCount === 0 || sending ? "#9ca3af" : "#fff",
                    border: "none",
                    borderRadius: "8px",
                    fontSize: "14px",
                    cursor: selectedCount === 0 || sending ? "not-allowed" : "pointer",
                    fontWeight: 600,
                  }}
                >
                  {sending
                    ? "Sending…"
                    : `Send to ${selectedCount} customer${selectedCount !== 1 ? "s" : ""}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}