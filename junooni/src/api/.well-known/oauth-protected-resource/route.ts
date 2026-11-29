/**
 * GET /.well-known/oauth-protected-resource   (RFC 9728)
 * Tells ChatGPT / Claude which authorization server protects /mcp.
 * REQUIRED by ChatGPT — without it the connector never starts the login.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { OAUTH_BASE, MCP_RESOURCE, CORS_HEADERS } from "../../../lib/mcp/oauthPending"

export async function OPTIONS(_req: MedusaRequest, res: MedusaResponse) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v))
  return res.status(204).send("")
}

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  Object.entries(CORS_HEADERS).forEach(([k, v]) => res.setHeader(k, v))
  return res.json({
    resource:                 MCP_RESOURCE,
    authorization_servers:    [OAUTH_BASE],
    scopes_supported:         ["read", "read+write"],
    bearer_methods_supported: ["header"],
    resource_name:            "JUNOONI Creator Store",
    resource_documentation:   "https://junooni.com",
  })
}
