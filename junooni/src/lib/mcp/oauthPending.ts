/**
 * Short-lived OAuth state for the MCP connector login (Claude.ai / ChatGPT).
 *
 *  /authorize (GET)  → savePending(state, {...})      — PKCE challenge, resource, redirect_uri
 *  /authorize (POST) → bindCodeToPending(code, state) — after the creator approves in Studio
 *  /token     (POST) → takeCodeBinding(code)          — verify PKCE + redirect_uri, once
 *
 * In-memory, like the other MCP stores. Fine for one backend process;
 * move to Redis if you run several instances.
 */
import crypto from "crypto"

export const OAUTH_BASE = (process.env.BACKEND_URL ?? "https://api.junooni.com").replace(/\/$/, "")
export const MCP_RESOURCE = `${OAUTH_BASE}/mcp`

type Pending = {
  client_id:             string
  redirect_uri:          string
  code_challenge?:       string
  code_challenge_method?: string
  resource?:             string
  createdAt:             number
}

const TTL_MS = 10 * 60 * 1000
const pendingByState = new Map<string, Pending>()
const pendingByCode  = new Map<string, Pending>()

function sweep() {
  const now = Date.now()
  for (const [k, v] of pendingByState) if (now - v.createdAt > TTL_MS) pendingByState.delete(k)
  for (const [k, v] of pendingByCode)  if (now - v.createdAt > TTL_MS) pendingByCode.delete(k)
}

export function savePending(state: string, p: Omit<Pending, "createdAt">) {
  sweep()
  if (state) pendingByState.set(state, { ...p, createdAt: Date.now() })
}

export function bindCodeToPending(code: string, state: string): Pending | null {
  const p = state ? pendingByState.get(state) : undefined
  if (!p) return null
  pendingByState.delete(state)
  pendingByCode.set(code, { ...p, createdAt: Date.now() })
  return p
}

export function takeCodeBinding(code: string): Pending | null {
  const p = pendingByCode.get(code) ?? null
  pendingByCode.delete(code)
  return p
}

export function verifyPkce(verifier: string, challenge: string, method = "S256"): boolean {
  if (!verifier || !challenge) return false
  if (method === "plain") return verifier === challenge
  const hashed = crypto.createHash("sha256").update(verifier).digest("base64url")
  return hashed === challenge
}

// Only send login codes back to known MCP hosts (plus localhost for dev).
const ALLOWED_REDIRECT_HOSTS = (process.env.MCP_ALLOWED_REDIRECT_HOSTS ??
  "claude.ai,claude.com,anthropic.com,chatgpt.com,openai.com,localhost,127.0.0.1")
  .split(",").map((h) => h.trim().toLowerCase()).filter(Boolean)

export function isAllowedRedirect(uri: string): boolean {
  try {
    const u = new URL(uri)
    const host = u.hostname.toLowerCase()
    const hostOk = ALLOWED_REDIRECT_HOSTS.some((h) => host === h || host.endsWith("." + h))
    const schemeOk = u.protocol === "https:" || host === "localhost" || host === "127.0.0.1"
    return hostOk && schemeOk
  } catch {
    return false
  }
}

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin":   "*",
  "Access-Control-Allow-Methods":  "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":  "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
}
