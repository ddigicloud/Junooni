// /**
//  * JUNOONI MCP OAuth 2.0 Authorization  —  /mcp/auth
//  *
//  * GET  
//  *   Claude / ChatGPT redirects the creator here to start the OAuth flow.
//  *   We bounce them to the Studio consent page with the OAuth params preserved.
//  *
//  * POST 
//  *   Called by the Studio frontend AFTER the creator approves the connection.
//  *   Body: { vendorId, scope, code_challenge (optional), state, redirect_uri }
//  *   Returns: { auth_code }  — Studio then redirects to redirect_uri?code=...&state=...
//  */

// import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
// import { createAuthCode }                 from "../../lib/mcp/tokenStore"

// const STUDIO_BASE = process.env.STUDIO_URL ?? "https://studio.junooni.com"

// const CORS = {
//   "Access-Control-Allow-Origin":  "*",
//   "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
//   "Access-Control-Allow-Headers": "Authorization, Content-Type",
// }

// // ── GET   ───────────────────────────────────────────────────
// // Claude hits this URL. We redirect to the Studio consent page.

// export async function GET(req: MedusaRequest, res: MedusaResponse) {
//   Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v))

//   const q = req.query as Record<string, string>

//   const response_type = q.response_type ?? "code"
//   const client_id     = q.client_id     ?? ""
//   const redirect_uri  = q.redirect_uri  ?? ""
//   const state         = q.state         ?? ""
//   const scope         = q.scope         ?? "read"

//   if (!redirect_uri) {
//     return res.status(400).send("Missing redirect_uri")
//   }

//   // Build the Studio consent URL
//   const params = new URLSearchParams({
//     response_type,
//     client_id,
//     redirect_uri,
//     state,
//     scope,
//   })
//   const studioConsentUrl = `${STUDIO_BASE}/mcp/authorize?${params.toString()}`

//   return res.redirect(302, studioConsentUrl)
// }

// // ── OPTIONS ────────────────────────────────────────────────────────────────────

// export async function OPTIONS(_req: MedusaRequest, res: MedusaResponse) {
//   Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v))
//   return res.status(204).send("")
// }

// // ── POST   ──────────────────────────────────────────────────
// // The Studio consent page calls this after the creator approves.
// // We create an auth code and return it; Studio redirects to Claude.

// export async function POST(req: MedusaRequest, res: MedusaResponse) {
//   Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v))

//   const { vendorId, scope, redirect_uri, state } = req.body as {
//     vendorId:     string
//     scope:        string
//     redirect_uri: string
//     state:        string
//   }

//   if (!vendorId || !redirect_uri) {
//     return res.status(400).json({ error: "vendorId and redirect_uri are required" })
//   }

//   const grantedScope = "read+write"
//   const authCode     = createAuthCode(vendorId, grantedScope, redirect_uri)

//   // Build the redirect URL for Studio to use
//   const redirectParams = new URLSearchParams({ code: authCode })
//   if (state) redirectParams.set("state", state)
//   const redirectUrl = `${redirect_uri}?${redirectParams.toString()}`

//   return res.json({ auth_code: authCode, redirect_url: redirectUrl })
// }









/**
 * JUNOONI MCP OAuth — /authorize
 *
 * GET  /authorize   Claude / ChatGPT send the creator here. We remember the PKCE
 *                   challenge + resource (keyed by state) and bounce to the Studio
 *                   consent page. Studio needs no changes.
 * POST /authorize   Studio calls this after the creator approves.
 *                   Body: { vendorId, scope, redirect_uri, state }
 *                   Returns { auth_code, redirect_url } — Studio redirects to redirect_url.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createAuthCode } from "../../lib/mcp/tokenStore"
import { savePending, bindCodeToPending, isAllowedRedirect, CORS_HEADERS } from "../../lib/mcp/oauthPending"

const STUDIO_BASE = process.env.STUDIO_URL ?? "https://studio.junooni.com"

export async function OPTIONS(_req: MedusaRequest, res: MedusaResponse) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v))
  return res.status(204).send("")
}

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v))
  const q = req.query as Record<string, string>

  const response_type         = q.response_type ?? "code"
  const client_id             = q.client_id     ?? ""
  const redirect_uri          = q.redirect_uri  ?? ""
  const state                 = q.state         ?? ""
  const scope                 = q.scope         ?? "read"
  const code_challenge        = q.code_challenge
  const code_challenge_method = q.code_challenge_method ?? (code_challenge ? "S256" : undefined)
  const resource              = q.resource

  if (!redirect_uri)                   return res.status(400).send("Missing redirect_uri")
  if (!isAllowedRedirect(redirect_uri)) {
    console.warn(`[MCP authorize] blocked redirect_uri=${redirect_uri}`)
    return res.status(400).send("redirect_uri not allowed")
  }
  if (response_type !== "code")        return res.status(400).send("Only response_type=code is supported")
  if (code_challenge && code_challenge_method !== "S256") return res.status(400).send("Only S256 PKCE is supported")
  if (!state)                          return res.status(400).send("Missing state")

  savePending(state, { client_id, redirect_uri, code_challenge, code_challenge_method, resource })
  console.log(`[MCP authorize] client=${client_id} redirect=${redirect_uri} pkce=${!!code_challenge} resource=${resource ?? "-"}`)

  const params = new URLSearchParams({ response_type, client_id, redirect_uri, state, scope })
  return res.redirect(302, `${STUDIO_BASE}/mcp/authorize?${params.toString()}`)
}

export async function POST(req: MedusaRequest, res: MedusaResponse) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v))
  const { vendorId, redirect_uri, state } = req.body as {
    vendorId: string; scope: string; redirect_uri: string; state: string
  }

  if (!vendorId || !redirect_uri) {
    return res.status(400).json({ error: "vendorId and redirect_uri are required" })
  }
  if (!isAllowedRedirect(redirect_uri)) {
    return res.status(400).json({ error: "redirect_uri not allowed" })
  }

  const grantedScope = "read+write"
  const authCode     = createAuthCode(vendorId, grantedScope, redirect_uri)

  // Attach the PKCE challenge / resource captured in GET to this code
  const pending = bindCodeToPending(authCode, state)
  if (pending && pending.redirect_uri !== redirect_uri) {
    return res.status(400).json({ error: "redirect_uri does not match the original request" })
  }

  const redirectParams = new URLSearchParams({ code: authCode })
  if (state) redirectParams.set("state", state)
  const sep = redirect_uri.includes("?") ? "&" : "?"
  return res.json({ auth_code: authCode, redirect_url: `${redirect_uri}${sep}${redirectParams.toString()}` })
}
