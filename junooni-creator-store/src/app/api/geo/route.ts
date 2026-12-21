import { NextRequest, NextResponse } from "next/server"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  // Vercel attaches geo directly to the request
  const vercelCountry = (req as any).geo?.country
  if (vercelCountry) return NextResponse.json({ country: vercelCountry })

  // Cloudflare sets this header if you're proxied through it
  const cfCountry = req.headers.get("cf-ipcountry")
  if (cfCountry && cfCountry !== "XX") return NextResponse.json({ country: cfCountry })

  // Fallback: resolve the client IP via a free geo-IP service
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") || ""

  if (!ip) return NextResponse.json({ country: null })

  try {
    const res = await fetch(`https://ipapi.co/${ip}/json/`)
    const data = await res.json()
    return NextResponse.json({ country: data?.country_code ?? null })
  } catch {
    return NextResponse.json({ country: null })
  }
}