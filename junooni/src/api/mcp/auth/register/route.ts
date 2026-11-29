// import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

// const CORS = {
//   "Access-Control-Allow-Origin":  "*",
//   "Access-Control-Allow-Methods": "POST, OPTIONS",
//   "Access-Control-Allow-Headers": "Content-Type",
// }

// export async function OPTIONS(_req: MedusaRequest, res: MedusaResponse) {
//   Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v))
//   return res.status(204).send("")
// }

// export async function POST(req: MedusaRequest, res: MedusaResponse) {
//   Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v))
//   const body = req.body as any

//   return res.status(201).json({
//     client_id:                  body?.client_name ?? "chatgpt",
//     client_secret:              null,
//     redirect_uris:              body?.redirect_uris ?? [],
//     token_endpoint_auth_method: "none",
//   })
// }



/**
 * JUNOONI MCP OAuth — POST /mcp/auth/register   (Dynamic Client Registration, RFC 7591)
 * ChatGPT / Claude register once per connection and get a public client_id (PKCE, no secret).
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import crypto from "crypto"
import { isAllowedRedirect, CORS_HEADERS } from "../../../../lib/mcp/oauthPending"

export async function OPTIONS(_req: MedusaRequest, res: MedusaResponse) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v))
  return res.status(204).send("")
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v))
  const body = (req.body ?? {}) as any
  const redirect_uris: string[] = Array.isArray(body.redirect_uris) ? body.redirect_uris : []

  if (!redirect_uris.length) {
    return res.status(400).json({ error: "invalid_redirect_uri", error_description: "redirect_uris is required" })
  }
  const bad = redirect_uris.filter((u) => !isAllowedRedirect(u))
  if (bad.length) {
    console.warn(`[MCP register] rejected redirect_uris=${JSON.stringify(bad)}`)
    return res.status(400).json({ error: "invalid_redirect_uri", error_description: `Not allowed: ${bad.join(", ")}` })
  }

  const client_id = `mcp_${crypto.randomBytes(12).toString("hex")}`
  console.log(`[MCP register] client=${client_id} name=${body.client_name ?? "-"} redirects=${redirect_uris.join(",")}`)

  // No client_secret (public client + PKCE) — omitted, not null
  return res.status(201).json({
    client_id,
    client_id_issued_at:        Math.floor(Date.now() / 1000),
    client_name:                body.client_name ?? "MCP client",
    redirect_uris,
    grant_types:                ["authorization_code"],
    response_types:             ["code"],
    token_endpoint_auth_method: "none",
  })
}
