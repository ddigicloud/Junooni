import { useState, useRef,useEffect } from "react"
import { createPortal } from "react-dom"
import JUNI from "../assets/JUNI.png"
import JUNI2 from "../assets/JUNI-video.mp4"
import EnhancedCanvas from '../features/designer/components/Canvas'
import GalleryPickerModal from '../features/designer/components/GalleryPickerModal'
import type { PayloadProductData } from '../features/designer/components/types'
import { generateJuniMockupsAllColors, generateJuniCanvasLayout, generateJuniMockupsAllAreasAllColors, generateJuniMockupsCombined, generateJuniPrintArtworkAllAreas } from '../features/designer/components/JuniMockupBridge'

// ── Types ─────────────────────────────────────────────────────────────────────

interface ActionButton { label: string; url: string; icon?: string }
interface ColorOption  { name: string; hex: string }
interface SizeOption   { name: string }

interface MockupSlide {
  base64?:    string
  sessionId?: string
  url?:       string
  colorHex:   string
  colorName:  string
  area:       string
  loading?:   boolean
}

interface ProductSession {
  selectedColors:        ColorOption[]
  selectedSizes:         string[]
  designSessionId?:      string
  blankName?:            string
  blankId?:              string
  technologyId?:         string
  area?:                 string
  position?:             string
  blankData?:            any
  designBase64?:         string
  designsByArea?:        Record<string, { sessionId: string; base64: string; filename: string }>
  selectedAreas?:        string[]
  pendingAreaUploads?:   string[]
  sameDesignForAllAreas?: boolean
  calculatedPrice?:      number
  priceBreakdown?:       any
  canvasLayoutSessionIds?: string[]
  artworkByArea?: Record<string, {
    url: string; filename: string
    widthInch: number; heightInch: number
    pixelWidth: number; pixelHeight: number
  }>
  confirmedTitle?:       string
  _awaitingTitle?:       boolean
  _confirmedTitle?:      string
}

interface Message {
  role:              "user" | "assistant"
  content:           string
  actions?:          ActionButton[]
  suggestions?:      string[]
  showEditCTA?:      boolean
  showUpload?:       boolean
  showColorPicker?:      { colors: ColorOption[]; multiSelect: boolean }
  showSizePicker?:       { sizes: SizeOption[] }
  showColorSizePicker?:  { colors: ColorOption[]; sizes: SizeOption[] }
  showAreaPicker?:       { areas: string[] }
  showSameOrDifferent?:  { areas: string[] }
  showAreaUpload?:       { area: string; areaIndex: number; totalAreas: number }
  showPositionPicker?:   { area: string }
  showTechPicker?:       { technologies: Array<{ id: string; name: string; description?: string }> }
  productCards?:     ProductCard[]
  mockupPreview?:    string
  mockupSlides?:     MockupSlide[]
  createdProduct?:   CreatedProduct
}

interface ProductCard {
  id: string; name: string; product_type: string
  base_cost: number; color_count: number
  colors: ColorOption[]; sizes: string[]
  first_mockup_url: string | null; technology_id: string | null
}

interface CreatedProduct {
  product_id: string; title: string
  dashboard_url: string; variant_count: number
}

type TicketState = "idle" | "confirm" | "collect" | "sending"
interface Props {
  vendorId:       string
  vendorPlan?:    string
  totalProducts?: number
}

// ── Constants ─────────────────────────────────────────────────────────────────

const API_URL = import.meta.env.VITE_MEDUSA_BACKEND_URL
  ? `${import.meta.env.VITE_MEDUSA_BACKEND_URL}/vendors/ai-assistant`
  : "http://localhost:9000/vendors/ai-assistant"

const UPLOAD_URL = import.meta.env.VITE_MEDUSA_BACKEND_URL
? `${import.meta.env.VITE_MEDUSA_BACKEND_URL}/vendors/uploads`
: "http://localhost:9000/vendors/uploads"

const BRAND = "#E8621A"

const PLAN_LIMITS: Record<string, number | null> = {
  free: 30,
  starter: 50,
  growth: null,
  pro: null,
  enterprise: null,
}

// ── Mockup pre-upload helper ──────────────────────────────────────────────────
// Converts a base64 PNG to a Blob, uploads it to /vendors/uploads,
// and returns the S3 URL — so store_mockup never carries base64 in JSON.
async function preUploadMockup(base64: string, filename: string, token: string): Promise<string> {
  const raw   = base64.includes(',') ? base64.split(',')[1] : base64
  const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0))
  const blob  = new Blob([bytes], { type: 'image/png' })
  const fd    = new FormData()
  fd.append('files', blob, filename)
  const r = await fetch(UPLOAD_URL, {
    method:      'POST',
    headers:     { Authorization: `Bearer ${token}` },
    credentials: 'include',
    body:        fd,
  })
  if (!r.ok) throw new Error(`Pre-upload failed: ${r.status}`)
  const data = await r.json()
  const url  = data.files?.[0]?.url
  if (!url) throw new Error('No URL in pre-upload response')
  return url
}

const isCylindricalBlank = (blankData: any): boolean => {
  if (!blankData) return false
  for (const tech of (blankData?.printT ?? [])) {
    for (const photo of (tech?.mockupPhotos ?? [])) {
      if (photo?.render?.pfEngine === 'pixi') return true
    }
  }
  return false
}

async function urlToBase64(url: string): Promise<string> {
  const BACKEND = import.meta.env.VITE_MEDUSA_BACKEND_URL || 'http://localhost:9000'
  const proxyUrl = url.startsWith(BACKEND)
    ? window.location.origin + url.slice(BACKEND.length)
    : url
  const res = await fetch(proxyUrl)
  const blob = await res.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result as string)
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}


const TOOL_LABELS: Record<string, string> = {
  get_store_overview:    "Checking your store...",
  get_orders:            "Fetching your orders...",
  get_earnings:          "Looking up your earnings...",
  get_products:          "Checking your products...",
  get_order_detail:      "Finding that order...",
  get_own_store:         "Checking your storefront...",
  get_pending_actions:   "Reviewing what needs attention...",
  detect_product_intent: "Understanding what you want...",
  search_blanks:         "Searching product catalog...",
  get_blank_details:     "Getting product details...",
  generate_inline_mockup:"Generating your preview...",
  calculate_real_price:  "Calculating exact pricing...",
  remove_background:     "Cleaning up your design...",
  create_product_from_chat: "Creating your product...",
}

const SUPPORT_TRIGGERS = [
  "talk to support","contact support","human support","speak to someone","talk to a person",
  "talk to human","real person","connect me to","raise a ticket","support ticket","email support",
  "need help from","i want to contact","talk to someone","speak with a human","speak with support",
  "support@junooni.com","not received my payment","not received my payout","payout not received",
  "payment not received","where is my payout","where is my payment","my payout is pending",
  "payout pending","payment pending","not credited","money not received",
  "baat karni hai","support chahiye","insaan se baat","human se baat","paise nahi aaye",
  "payment nahi aaya","payout nahi aaya","mujhe baat karni","kisi se baat",
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function detectsSupportIntent(msg: string) {
  return SUPPORT_TRIGGERS.some(t => msg.toLowerCase().includes(t))
}

const CREATE_PRODUCT_TRIGGERS = [
  "create a product", "create another product", "create product",
  "make a product", "add a product", "new product", "design a product",
  "start a product", "build a product", "another product",
  "naya product", "product banao", "product banana hai",
]

// Known blank/product nouns — covers "create a hoodie", "make a tote bag", etc.
// where the person names the item instead of saying the word "product".
const PRODUCT_NOUN_PATTERN =
  /\b(product|hoodie|hoody|t-?shirt|tee|shirt|sweatshirt|jacket|mug|cup|bottle|cap|hat|bag|tote|case|cover|sticker|poster|pillow|cushion|frame|notebook|diary|keychain|mask|hat)\b/i

const CREATE_VERB_PATTERN = /\b(create|make|design|build|add|start|sell|list)\b/i

function detectsCreateProductIntent(msg: string) {
  const lower = msg.trim().toLowerCase()
  if (CREATE_PRODUCT_TRIGGERS.some(t => lower.includes(t))) return true
  return CREATE_VERB_PATTERN.test(lower) && PRODUCT_NOUN_PATTERN.test(lower)
}
function isYes(msg: string) {
  return ["yes","y","haan","ha","han","haa","ok","okay","sure","yeah","yep"].includes(msg.trim().toLowerCase())
}
function isNo(msg: string) {
  return ["no","n","nahi","nope","nah","na","not now","cancel"].includes(msg.trim().toLowerCase())
}

// ── Extract area from conversation history ────────────────────────────────────
// Only matches EXPLICIT placement language — never product names
function extractAreaFromMessages(msgs: Message[]): string | null {
  const fullText = msgs
    .filter(m => m.role === "user")
    .map(m => m.content)
    .join(" ")
    .toLowerCase()

  if (
    fullText.includes("on the chest") || fullText.includes("center chest") ||
    fullText.includes("on the front") || fullText.includes("on front of") ||
    fullText.includes("front of the") || fullText.includes("front side") ||
    fullText.includes("chest area") || fullText.includes("front pocket")
  ) return "Front"

  if (
    fullText.includes("on the back") || fullText.includes("on back") ||
    fullText.includes("back of the") || fullText.includes("back side") ||
    fullText.includes("back area")
  ) return "Back"

  if (
    fullText.includes("left sleeve") || fullText.includes("left arm") ||
    fullText.includes("on the left sleeve") || fullText.includes("left sleeves")
  ) return "Left_sleeves"

  if (
    fullText.includes("right sleeve") || fullText.includes("right arm") ||
    fullText.includes("on the right sleeve") || fullText.includes("right sleeves")
  ) return "Right_sleeves"

  return null
}

function parseMessageMarkers(text: string): {
  clean: string; showUpload: boolean
  showColorPicker?:     { colors: ColorOption[]; multiSelect: boolean }
  showSizePicker?:      { sizes: SizeOption[] }
  showAreaPicker?:      { areas: string[] }
  showPositionPicker?:  { area: string }
  showColorSizePicker?: { colors: ColorOption[]; sizes: SizeOption[] }
  showSameOrDifferent?: { areas: string[] }
  showAreaUpload?:      { area: string; areaIndex: number; totalAreas: number }
} {
  let clean = text, showUpload = false
  let showColorPicker: any, showSizePicker: any, showAreaPicker: any,
      showSameOrDifferent: any, showAreaUpload: any, showPositionPicker: any

  if (clean.includes("[SHOW_UPLOAD]")) {
    showUpload = true; clean = clean.replace(/\[SHOW_UPLOAD\]/g, "")
  }

  const colorSizeMatch = clean.match(/\[SHOW_COLOR_SIZE:([^\]]+)\]/)
  if (colorSizeMatch) {
    const inner = colorSizeMatch[1]
    const colorPairs = [...inner.matchAll(/([A-Za-z][A-Za-z\s]+):#([0-9a-fA-F]{3,6})/g)]
    if (colorPairs.length > 0) {
      const colors: ColorOption[] = colorPairs.map(m => ({ name: m[1].trim(), hex: `#${m[2]}` }))
      if (colors.length > 0) showColorPicker = { colors, multiSelect: true }
    }
    const sizesSection = inner.match(/sizes=([^,\]]+(?:,[^,\]]+)*)/)
    if (sizesSection) {
      const sizes: SizeOption[] = sizesSection[1].split(",").map(s => ({ name: s.trim() })).filter(s => s.name)
      if (sizes.length > 0) showSizePicker = { sizes }
    }
    clean = clean.replace(/\[SHOW_COLOR_SIZE:[^\]]+\]/g, "")
  }

  const colorMatch = clean.match(/\[SHOW_COLORS(_MULTI)?:([^\]]+)\]/)
  if (colorMatch) {
    const colors: ColorOption[] = colorMatch[2].split(",").map(s => s.trim()).map(raw => {
      const parts = raw.split(":"); return { name: parts[0]?.trim() || raw, hex: parts[1]?.trim() || "#cccccc" }
    }).filter(c => c.name)
    if (colors.length > 0) showColorPicker = { colors, multiSelect: !!colorMatch[1] }
    clean = clean.replace(/\[SHOW_COLORS(_MULTI)?:[^\]]+\]/g, "")
  }

  const sizeMatch = clean.match(/\[SHOW_SIZES:([^\]]+)\]/)
  if (sizeMatch) {
    const sizes: SizeOption[] = sizeMatch[1].split(",").map(s => ({ name: s.trim() })).filter(s => s.name)
    if (sizes.length > 0) showSizePicker = { sizes }
    clean = clean.replace(/\[SHOW_SIZES:[^\]]+\]/g, "")
  }

  const areaMatch = clean.match(/\[SHOW_AREAS:([^\]]+)\]/)
  if (areaMatch) {
    const areas = areaMatch[1].split(",").map(s => s.trim()).filter(Boolean)
    if (areas.length > 0) showAreaPicker = { areas }
    clean = clean.replace(/\[SHOW_AREAS:[^\]]+\]/g, "")
  }

  const posMatch = clean.match(/\[SHOW_POSITION:([^\]]+)\]/)
  if (posMatch) {
    showPositionPicker = { area: posMatch[1].trim() }
    clean = clean.replace(/\[SHOW_POSITION:[^\]]+\]/g, "")
  }

  // Strip any remaining unknown markers
  clean = clean.replace(/\[SHOW_[A-Z_]+:[^\]]*\]/g, "")

  const sodMatch = clean.match(/\[SHOW_SAME_OR_DIFFERENT:([^\]]+)\]/)
  if (sodMatch) {
    const areas = sodMatch[1].split(",").map(s => s.trim()).filter(Boolean)
    if (areas.length > 0) showSameOrDifferent = { areas }
    clean = clean.replace(/\[SHOW_SAME_OR_DIFFERENT:[^\]]+\]/g, "")
  }

  const aupMatch = clean.match(/\[SHOW_AREA_UPLOAD:([^:]+):(\d+):(\d+)\]/)
  if (aupMatch) {
    showAreaUpload = { area: aupMatch[1].trim(), areaIndex: parseInt(aupMatch[2]), totalAreas: parseInt(aupMatch[3]) }
    clean = clean.replace(/\[SHOW_AREA_UPLOAD:[^\]]+\]/g, "")
  }

  const showColorSizePicker = (showColorPicker && showSizePicker)
    ? { colors: showColorPicker.colors, sizes: showSizePicker.sizes }
    : undefined

  return {
    clean: clean.trim(), showUpload,
    showColorPicker:     showColorSizePicker ? undefined : showColorPicker,
    showSizePicker:      showColorSizePicker ? undefined : showSizePicker,
    showColorSizePicker, showAreaPicker, showSameOrDifferent, showAreaUpload, showPositionPicker,
  }
}

function parseActions(text: string): ActionButton[] {
  const actions: ActionButton[] = []
  text.replace(/\[ACTION:([^\]:]+):([^\]]+)\]/g, (_: string, label: string, url: string) => {
    actions.push({ label: label.trim(), url: url.trim() }); return ""
  })
  return actions
}

function detectRelevantActions(_text: string): ActionButton[] { return [] }

function detectSuggestions(text: string): string[] {
  const lower = text.toLowerCase()
  if (lower.includes("product") || lower.includes("design"))
    return ["How do I set the price?", "What file format for designs?", "How long is product review?"]
  if (lower.includes("order") || lower.includes("fulfillment"))
    return ["How do I track orders?", "What is COD fee?", "What if customer returns?"]
  if (lower.includes("payout") || lower.includes("wallet") || lower.includes("earning"))
    return ["Minimum withdrawal amount?", "When do I get paid?", "How is GST handled?"]
  return ["Create a product", "Track my orders", "When will I get paid?"]
}

function isLightColor(hex: string): boolean {
  const r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16)
  return (0.299*r + 0.587*g + 0.114*b) > 160
}

// ── Markdown renderer ─────────────────────────────────────────────────────────

function renderMarkdown(text: string, isUser: boolean): React.ReactNode {
  const lines = text.split("\n")
  const elements: React.ReactNode[] = []
  let i = 0
  const parseInline = (line: string): React.ReactNode => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g)
    return (<>{parts.map((part, idx) => {
      if (part.startsWith("**") && part.endsWith("**"))
        return <strong key={idx} style={{ fontWeight:700, color: isUser?"#fff":"#1a1a1a" }}>{part.slice(2,-2)}</strong>
      return <span key={idx}>{part}</span>
    })}</>)
  }
  while (i < lines.length) {
    const line = lines[i]
    if (/^---+$/.test(line.trim())) { i++; continue }
    if (line.startsWith("## ")) {
      elements.push(<div key={i} style={{ fontWeight:700, fontSize:"14px", color: isUser?"#fff":"#1a1a1a", marginTop:"8px", marginBottom:"3px" }}>{line.replace(/^## /,"")}</div>)
      i++; continue
    }
    if (/^\d+\.\s/.test(line)) {
      const num = line.match(/^(\d+)\.\s(.*)/)
      if (num) elements.push(
        <div key={i} style={{ display:"flex", gap:"8px", marginBottom:"4px", alignItems:"flex-start" }}>
          <span style={{ color: isUser?"rgba(255,255,255,0.75)":BRAND, fontWeight:700, fontSize:"12px", minWidth:"18px", flexShrink:0 }}>{num[1]}.</span>
          <span style={{ flex:1, fontSize:"13.5px", lineHeight:"1.55" }}>{parseInline(num[2])}</span>
        </div>
      )
      i++; continue
    }
    if (line.startsWith("- ") || line.startsWith("• ")) {
      const txt = line.replace(/^[-•]\s/,"")
      elements.push(
        <div key={i} style={{ display:"flex", gap:"8px", marginBottom:"4px", alignItems:"flex-start" }}>
          <span style={{ color: isUser?"rgba(255,255,255,0.75)":BRAND, fontSize:"18px", lineHeight:"1", minWidth:"14px", flexShrink:0 }}>·</span>
          <span style={{ flex:1, fontSize:"13.5px", lineHeight:"1.55" }}>{parseInline(txt)}</span>
        </div>
      )
      i++; continue
    }
    if (line.trim() === "") { elements.push(<div key={i} style={{ height:"5px" }} />); i++; continue }
    elements.push(<div key={i} style={{ fontSize:"13.5px", lineHeight:"1.6", marginBottom:"1px" }}>{parseInline(line)}</div>)
    i++
  }
  return <>{elements}</>
}

function GeminiStar({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ flexShrink:0 }}>
      <defs>
        <linearGradient id="gstar" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FF9A5C"/>
          <stop offset="50%" stopColor="#E8621A"/>
          <stop offset="100%" stopColor="#c94e10"/>
        </linearGradient>
      </defs>
      <path d="M12 2C12 2 13.2 9.5 17 12C13.2 14.5 12 22 12 22C12 22 10.8 14.5 7 12C10.8 9.5 12 2 12 2Z" fill="url(#gstar)"/>
      <path d="M5 5C5 5 5.8 8.5 8 10C5.8 11.5 5 15 5 15C5 15 4.2 11.5 2 10C4.2 8.5 5 5 5 5Z" fill="url(#gstar)" opacity="0.55"/>
    </svg>
  )
}

function TypingIndicator({ toolName }: { toolName?: string }) {
  const label = toolName ? (TOOL_LABELS[toolName] ?? "Working on it...") : "JUNI is thinking..."
  return (
    <div style={{ display:"flex", alignItems:"flex-end", gap:"8px" }}>
      <div style={{ width:"28px", height:"28px", borderRadius:"50%", background:"linear-gradient(135deg,#fff5f0,#ffe0cc)", border:"1.5px solid #f0c8b0", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, overflow:"hidden" }}>
        <img src={JUNI} alt="JUNI" style={{ width:"100%", height:"100%", objectFit:"cover" }}
          onError={e=>{ e.currentTarget.style.display="none"; e.currentTarget.parentElement!.innerHTML='<span style="color:#E8621A;font-size:11px;font-weight:700">J</span>' }} />
      </div>
      <div style={{ background:"#fff", border:"1px solid #f0f0f0", borderRadius:"18px 18px 18px 4px", padding:"10px 16px", display:"flex", alignItems:"center", gap:"8px", boxShadow:"0 1px 4px rgba(0,0,0,0.07)" }}>
        <style>{`.juni-dot{width:7px;height:7px;border-radius:50%;background:${BRAND};animation:juni-bounce 1.2s infinite}.juni-dot:nth-child(2){animation-delay:.2s}.juni-dot:nth-child(3){animation-delay:.4s}@keyframes juni-bounce{0%,80%,100%{transform:translateY(0)}40%{transform:translateY(-6px)}}`}</style>
        <div className="juni-dot" /><div className="juni-dot" /><div className="juni-dot" />
        <span style={{ fontSize:"12px", color:"#aaa", marginLeft:"4px" }}>{label}</span>
      </div>
    </div>
  )
}

// ── ColorSizePicker ───────────────────────────────────────────────────────────

function ColorSizePicker({ colors, sizes, onConfirm }: {
  colors: ColorOption[]; sizes: SizeOption[]
  onConfirm: (colors: ColorOption[], sizes: string[]) => void
}) {
  const colorsOnly = sizes.length === 0
  const [selColors, setSelColors] = useState<Set<string>>(new Set())
  const [selSizes, setSelSizes]   = useState<Set<string>>(new Set())
  const [done, setDone]           = useState(false)
  if (done) return null
  const toggleColor = (c: ColorOption) => {
    const n = new Set(selColors)
    if (n.has(c.name)) { if (n.size > 1) n.delete(c.name) } else n.add(c.name)
    setSelColors(n)
  }
  const toggleSize = (s: string) => {
    const n = new Set(selSizes)
    if (n.has(s)) { if (n.size > 1) n.delete(s) } else n.add(s)
    setSelSizes(n)
  }
  const canConfirm = selColors.size > 0 && (colorsOnly || selSizes.size > 0)
  const confirm = () => {
    if (!canConfirm) return
    setDone(true)
    onConfirm(colors.filter(c => selColors.has(c.name)), [...selSizes])
  }
  return (
    <div style={{ background:"#fff", border:"1.5px solid #f0f0f0", borderRadius:"14px", padding:"12px", marginTop:"4px" }}>
      <div style={{ marginBottom:"14px" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"8px" }}>
          <p style={{ margin:0, fontSize:"12px", fontWeight:600, color:"#444" }}>🎨 Colors</p>
          <span style={{ fontSize:"11px", color:"#aaa" }}>{selColors.size} selected</span>
        </div>
        <div style={{ display:"flex", flexWrap:"wrap", gap:"8px" }}>
          {colors.map(color => {
            const isSelected = selColors.has(color.name)
            const isLight    = isLightColor(color.hex)
            return (
              <button key={color.name} onClick={() => toggleColor(color)} title={color.name}
                style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:"4px", background:"none", border:"none", cursor:"pointer", padding:"4px" }}>
                <div style={{ width:"38px", height:"38px", borderRadius:"50%", background:color.hex,
                  border: isSelected ? `3px solid ${BRAND}` : isLight ? "2px solid #ddd" : "2px solid #eee",
                  boxShadow: isSelected ? `0 0 0 3px rgba(232,98,26,0.25)` : "none",
                  transform: isSelected ? "scale(1.15)" : "scale(1)", transition:"all 0.15s ease",
                  display:"flex", alignItems:"center", justifyContent:"center" }}>
                  {isSelected && <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={isLight?"#333":"#fff"} strokeWidth="3" strokeLinecap="round"><path d="M20 6L9 17l-5-5"/></svg>}
                </div>
                <span style={{ fontSize:"9.5px", color:"#666", maxWidth:"42px", textAlign:"center", lineHeight:"1.2", wordBreak:"break-word" }}>{color.name}</span>
              </button>
            )
          })}
        </div>
      </div>
      {!colorsOnly && <div style={{ height:"1px", background:"#f0f0f0", margin:"0 -12px 14px" }} />}
      {!colorsOnly && (
        <div style={{ marginBottom:"12px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"8px" }}>
            <p style={{ margin:0, fontSize:"12px", fontWeight:600, color:"#444" }}>📐 Sizes</p>
            <button onClick={() => setSelSizes(new Set(sizes.map(s => s.name)))}
              style={{ fontSize:"11px", color:BRAND, background:"none", border:"none", cursor:"pointer", fontWeight:600 }}>Select all</button>
          </div>
          <div style={{ display:"flex", flexWrap:"wrap", gap:"7px" }}>
            {sizes.map(size => {
              const isSel = selSizes.has(size.name)
              return (
                <button key={size.name} onClick={() => toggleSize(size.name)}
                  style={{ minWidth:"42px", padding:"7px 11px",
                    background: isSel ? BRAND : "#f5f5f5",
                    color: isSel ? "#fff" : "#444",
                    border: isSel ? `2px solid ${BRAND}` : "2px solid #e8e8e8",
                    borderRadius:"10px", fontWeight:600, fontSize:"13px", cursor:"pointer",
                    transform: isSel ? "scale(1.05)" : "scale(1)", transition:"all 0.15s ease" }}>{size.name}</button>
              )
            })}
          </div>
        </div>
      )}
      <button onClick={confirm} disabled={!canConfirm}
        style={{ width:"100%", padding:"10px", background: canConfirm ? BRAND : "#e0e0e0",
          color:"#fff", border:"none", borderRadius:"20px", fontWeight:600, fontSize:"13px",
          cursor: canConfirm ? "pointer" : "not-allowed", transition:"background 0.2s" }}>
        {canConfirm
          ? colorsOnly
            ? `Confirm ${selColors.size} color${selColors.size>1?"s":""}`
            : `Confirm — ${selColors.size} color${selColors.size>1?"s":""}, ${selSizes.size} size${selSizes.size>1?"s":""}`
          : `Select ${selColors.size===0?"colors":"sizes"} to continue`}
      </button>
    </div>
  )
}

function SizePicker({ sizes, onSelect }: { sizes: SizeOption[]; onSelect: (selected: string[]) => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  if (confirmed) return null
  const toggle = (s: string) => {
    const n = new Set(selected)
    if (n.has(s)) { if (n.size > 1) n.delete(s) } else n.add(s)
    setSelected(n)
  }
  return (
    <div style={{ background:"#fff", border:"1.5px solid #f0f0f0", borderRadius:"14px", padding:"12px", marginTop:"4px" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"8px" }}>
        <p style={{ margin:0, fontSize:"12px", fontWeight:600, color:"#444" }}>📐 Sizes</p>
        <button onClick={() => setSelected(new Set(sizes.map(s=>s.name)))}
          style={{ fontSize:"11px", color:BRAND, background:"none", border:"none", cursor:"pointer", fontWeight:600 }}>Select all</button>
      </div>
      <div style={{ display:"flex", flexWrap:"wrap", gap:"7px", marginBottom:"12px" }}>
        {sizes.map(size => {
          const isSel = selected.has(size.name)
          return (
            <button key={size.name} onClick={() => toggle(size.name)}
              style={{ minWidth:"42px", padding:"7px 11px",
                background: isSel ? BRAND : "#f5f5f5", color: isSel ? "#fff" : "#444",
                border: isSel ? `2px solid ${BRAND}` : "2px solid #e8e8e8",
                borderRadius:"10px", fontWeight:600, fontSize:"13px", cursor:"pointer", transition:"all 0.15s" }}>{size.name}</button>
          )
        })}
      </div>
      <button onClick={() => { if(selected.size>0){setConfirmed(true); onSelect([...selected])} }}
        disabled={selected.size===0}
        style={{ width:"100%", padding:"9px", background: selected.size>0 ? BRAND : "#e0e0e0",
          color:"#fff", border:"none", borderRadius:"20px", fontWeight:600, fontSize:"13px",
          cursor: selected.size>0 ? "pointer" : "not-allowed" }}>
        Confirm sizes {selected.size>0 ? `(${selected.size} selected)` : ""}
      </button>
    </div>
  )
}

const AREA_ICONS: Record<string, string> = {
  front:"👕", back:"👘", "left-chest":"📌", sleeve:"💪",
  "right-chest":"📌", hood:"🧢", pocket:"🔲",
  front_sleeves:"💪", left_sleeves:"💪", right_sleeves:"💪",
}

function AreaPicker({ areas, onSelect }: { areas: string[]; onSelect: (areas: string[]) => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  if (confirmed) return null
  const toggle = (area: string) => {
    const n = new Set(selected)
    if (n.has(area)) { if (n.size > 1) n.delete(area) } else n.add(area)
    setSelected(n)
  }
  return (
    <div style={{ background:"#fff", border:"1.5px solid #f0f0f0", borderRadius:"14px", padding:"12px", marginTop:"4px" }}>
      <p style={{ margin:"0 0 10px", fontSize:"12px", color:"#888" }}>Where do you want to print? (select all that apply)</p>
      <div style={{ display:"flex", flexWrap:"wrap", gap:"8px", marginBottom:"12px" }}>
        {areas.map(area => {
          const isSel = selected.has(area)
          return (
            <button key={area} onClick={() => toggle(area)}
              style={{ display:"flex", alignItems:"center", gap:"6px", padding:"10px 14px",
                background: isSel ? "#fff5f0" : "#f8f8f8",
                border: isSel ? `2px solid ${BRAND}` : "1.5px solid #e8e8e8",
                borderRadius:"12px", cursor:"pointer", fontSize:"13px", fontWeight:600,
                color: isSel ? BRAND : "#333",
                transform: isSel ? "scale(1.03)" : "scale(1)", transition:"all 0.15s ease" }}>
              <span>{AREA_ICONS[area.toLowerCase().replace(/_/g,"-")] ?? "🖨️"}</span>
              <span style={{ textTransform:"capitalize" }}>{area.replace(/_/g," ").replace(/-/g," ")}</span>
              {isSel && <span style={{ fontSize:"10px" }}>✓</span>}
            </button>
          )
        })}
      </div>
      <button onClick={() => { if(selected.size>0){setConfirmed(true); onSelect([...selected])} }}
        disabled={selected.size===0}
        style={{ width:"100%", padding:"9px", background: selected.size>0 ? BRAND : "#e0e0e0",
          color:"#fff", border:"none", borderRadius:"20px", fontWeight:600, fontSize:"13px",
          cursor: selected.size>0 ? "pointer" : "not-allowed" }}>
        Confirm {selected.size > 0 ? `(${[...selected].map(a=>a.replace(/_/g," ")).join(", ")})` : "selection"}
      </button>
    </div>
  )
}

const POSITIONS = [
  { label:"Top Left",     value:"top-left" },    { label:"Top Center",    value:"top-center" },    { label:"Top Right",    value:"top-right" },
  { label:"Center Left",  value:"center-left" }, { label:"Center",        value:"center" },         { label:"Center Right", value:"center-right" },
  { label:"Bottom Left",  value:"bottom-left" }, { label:"Bottom Center", value:"bottom-center" }, { label:"Bottom Right", value:"bottom-right" },
]

function PositionPicker({ area, onSelect }: { area: string; onSelect: (position: string) => void }) {
  const [selected, setSelected] = useState<string|null>(null)
  const [confirmed, setConfirmed] = useState(false)
  if (confirmed) return null
  const pick = (val: string) => { setSelected(val); setTimeout(() => { setConfirmed(true); onSelect(val) }, 200) }
  return (
    <div style={{ background:"#fff", border:"1.5px solid #f0f0f0", borderRadius:"14px", padding:"12px", marginTop:"4px" }}>
      <p style={{ margin:"0 0 10px", fontSize:"12px", color:"#888" }}>
        Where on the <strong style={{color:"#1a1a1a",textTransform:"capitalize"}}>{area.replace(/-/g," ")}</strong> should the design go?
      </p>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:"6px", background:"#f8f5ff", borderRadius:"12px", padding:"10px", border:"1.5px dashed #d0b8f0" }}>
        {POSITIONS.map(pos => {
          const isSel = selected === pos.value
          return (
            <button key={pos.value} onClick={() => pick(pos.value)}
              style={{ aspectRatio:"1", borderRadius:"8px", border:"none", cursor:"pointer",
                background: isSel ? BRAND : "rgba(255,255,255,0.8)", transition:"all 0.15s ease",
                display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:"2px",
                boxShadow: isSel ? `0 2px 8px rgba(232,98,26,0.4)` : "none",
                transform: isSel ? "scale(1.05)" : "scale(1)" }} title={pos.label}>
              <div style={{ width:"16px", height:"16px", borderRadius:"4px",
                background: isSel ? "rgba(255,255,255,0.9)" : "rgba(0,0,0,0.12)" }} />
              <span style={{ fontSize:"8px", color: isSel?"#fff":"#888", fontWeight:600, lineHeight:1.2, textAlign:"center", maxWidth:"40px" }}>{pos.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function TechPicker({ technologies, onSelect }: {
  technologies: Array<{ id: string; name: string; description?: string }>
  onSelect: (techId: string, techName: string) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  if (confirmed) return null

  return (
    <div style={{ background: '#fff', border: '1.5px solid #f0f0f0', borderRadius: '14px', padding: '12px', marginTop: '4px' }}>
      <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#888' }}>
        Select your preferred print technology:
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
        {technologies.map(tech => {
          const isSel = selected === tech.id
          return (
            <button key={tech.id} onClick={() => setSelected(tech.id)}
              style={{
                padding: '10px 14px', textAlign: 'left',
                background: isSel ? '#fff5f0' : '#f8f8f8',
                border: isSel ? `2px solid ${BRAND}` : '1.5px solid #e8e8e8',
                borderRadius: '10px', cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}>
              <div style={{ fontWeight: 600, fontSize: '13px', color: isSel ? BRAND : '#1a1a1a' }}>
                {tech.name}
              </div>
              {tech.description && (
                <div style={{ fontSize: '11px', color: '#888', marginTop: '3px' }}>
                  {tech.description}
                </div>
              )}
            </button>
          )
        })}
      </div>
      <button
        onClick={() => {
          if (!selected) return
          const tech = technologies.find(t => t.id === selected)!
          setConfirmed(true)
          onSelect(tech.id, tech.name)
        }}
        disabled={!selected}
        style={{
          width: '100%', padding: '9px',
          background: selected ? BRAND : '#e0e0e0',
          color: '#fff', border: 'none', borderRadius: '20px',
          fontWeight: 600, fontSize: '13px',
          cursor: selected ? 'pointer' : 'not-allowed',
        }}>
        Confirm Technology
      </button>
    </div>
  )
}



function SameOrDifferentPicker({ areas, onSelect }: { areas: string[]; onSelect: (same: boolean) => void }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:"8px", padding:"4px 0" }}>
      <div style={{ fontSize:"13px", color:"#555", marginBottom:"4px" }}>
        You selected {areas.length} areas: <strong>{areas.join(", ")}</strong>
      </div>
      <button onClick={() => onSelect(true)}
        style={{ padding:"10px 16px", background:BRAND, color:"#fff", border:"none", borderRadius:"20px", fontWeight:600, fontSize:"13px", cursor:"pointer", textAlign:"left" }}>
        🖼️ Same design for all areas
      </button>
      <button onClick={() => onSelect(false)}
        style={{ padding:"10px 16px", background:"#f5f5f5", color:"#333", border:"1.5px solid #e0e0e0", borderRadius:"20px", fontWeight:600, fontSize:"13px", cursor:"pointer", textAlign:"left" }}>
        🎨 Different design for each area
      </button>
    </div>
  )
}

function DesignUploader({ vendorId, onUploadComplete, onSkip }: {
  vendorId: string
  onUploadComplete: (sessionId: string, filename: string, base64: string) => void
  onSkip: () => void
}) {
  const [state, setState]         = useState<"idle"|"uploading"|"done"|"error">("idle")
  const [progress, setProgress]   = useState(0)
  const [preview, setPreview]     = useState<string|null>(null)
  const [showGallery, setShowGallery] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const handleGallerySelect = async (image: { url: string; filename: string; size?: number | null }) => {
    setShowGallery(false)
    setState("uploading"); setProgress(20)
    try {
      const base64 = await urlToBase64(image.url)
      setPreview(base64); setProgress(60)
      const token = localStorage.getItem("vendorToken") ?? ""
      const resp = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        credentials: "include",
        body: JSON.stringify({
          action: "upload_design", vendorId,
          fileUrl:  image.url,       // ← live URL, no re-upload needed
          filename: image.filename,
          mimeType: "image/*",
          messages: [],
        }),
      })
      if (!resp.ok) throw new Error("Registration failed")
      const data = await resp.json()
      setProgress(100); setState("done")
      onUploadComplete(data.sessionId, image.filename, base64)
    } catch { setState("error") }
  }

  const handleFile = async (file: File) => {
    if (!file.type.startsWith("image/")) { setState("error"); return }
    if (file.size > 30 * 1024 * 1024)   { setState("error"); return }
    setState("uploading"); setProgress(20)
    const base64 = await new Promise<string>((res, rej) => {
      const r = new FileReader()
      r.onload = e => res(e.target!.result as string)
      r.onerror = rej
      r.readAsDataURL(file)
    })
    setPreview(base64); setProgress(60)
    try {
      const token = localStorage.getItem("vendorToken") ?? ""

      // Step 1 — upload binary to /vendors/uploads (small multipart, no base64 in JSON)
      const formData = new FormData()
      formData.append("files", file, file.name)
      const uploadResp = await fetch(UPLOAD_URL, {
        method:      "POST",
        headers:     { Authorization: `Bearer ${token}` },
        credentials: "include",
        body:        formData,
      })
      if (!uploadResp.ok) throw new Error("Upload failed")
      const uploadData = await uploadResp.json()
      const fileUrl    = uploadData.files?.[0]?.url as string
      if (!fileUrl) throw new Error("No fileUrl in upload response")
      setProgress(70)

      // Step 2 — register with ai-assistant using the URL only, never the base64
      const resp = await fetch(API_URL, {
        method:  "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        credentials: "include",
        body: JSON.stringify({
          action:   "upload_design",
          vendorId,
          fileUrl,                   // ← URL only
          filename: file.name,
          mimeType: file.type,
          messages: [],
        }),
      })
      if (!resp.ok) throw new Error("Upload failed")
      const data = await resp.json()
      setProgress(100); setState("done")
      onUploadComplete(data.sessionId, file.name, base64)   // base64 stays local for preview only
    } catch { setState("error") }
  }

  return (
    <div style={{ background:"#fff", border:`1.5px dashed ${state==="error"?"#e53e3e":BRAND}`, borderRadius:"14px", padding:"14px", marginTop:"4px" }}>
        {state === "idle" && (<>
        <p style={{ margin:"0 0 4px", fontSize:"13px", fontWeight:600, color:"#1a1a1a" }}>Upload your design</p>
        <p style={{ margin:"0 0 10px", fontSize:"12px", color:"#888" }}>PNG or JPG · max 30MB · transparent background recommended</p>
        <div style={{ display:"flex", gap:"8px" }}>
          <button onClick={() => setShowGallery(true)}
            style={{ display:"inline-flex", alignItems:"center", gap:"6px", padding:"9px 16px", background:BRAND, color:"#fff", borderRadius:"20px", fontSize:"13px", fontWeight:600, cursor:"pointer", border:"none" }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
            Choose file
          </button>
          <button onClick={onSkip} style={{ padding:"9px 14px", background:"#f5f5f5", color:"#888", border:"none", borderRadius:"20px", fontSize:"13px", cursor:"pointer" }}>Skip for now</button>
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/jpg,image/webp"
          style={{ display:"none" }} onChange={e => { const f=e.target.files?.[0]; if(f) handleFile(f) }} />
         {showGallery && createPortal(
          <GalleryPickerModal
            isOpen={showGallery}
            onClose={() => setShowGallery(false)}
            addImageToCanvas={() => {}}
            activeArea="front"
            onUploadFromDevice={() => { setShowGallery(false); fileRef.current?.click() }}
            onImageSelected={handleGallerySelect}
          />,
          document.body
        )}
      </>)}
      {state === "uploading" && (<div>
        {preview && <img src={preview} alt="preview" style={{ width:"52px", height:"52px", objectFit:"cover", borderRadius:"8px", marginBottom:"8px" }} />}
        <p style={{ margin:"0 0 6px", fontSize:"13px", color:"#555" }}>Uploading...</p>
        <div style={{ height:"4px", background:"#f0f0f0", borderRadius:"99px", overflow:"hidden" }}>
          <div style={{ height:"100%", width:`${progress}%`, background:BRAND, borderRadius:"99px", transition:"width 0.3s ease" }} />
        </div>
      </div>)}
      {state === "done" && (<div style={{ display:"flex", alignItems:"center", gap:"8px" }}>
        {preview && <img src={preview} alt="preview" style={{ width:"48px", height:"48px", objectFit:"cover", borderRadius:"8px", flexShrink:0 }} />}
        <div>
          <p style={{ margin:0, fontSize:"13px", color:"#1a1a1a", fontWeight:600 }}>✅ Design uploaded!</p>
          <p style={{ margin:"2px 0 0", fontSize:"12px", color:"#888" }}>Generating your preview...</p>
        </div>
      </div>)}
      {state === "error" && (<div>
        <p style={{ margin:"0 0 8px", fontSize:"13px", color:"#e53e3e" }}>❌ Upload failed — please try again.</p>
        <button onClick={() => setState("idle")} style={{ padding:"6px 14px", background:BRAND, color:"#fff", border:"none", borderRadius:"16px", fontSize:"12px", cursor:"pointer" }}>Try again</button>
      </div>)}
    </div>
  )
}

function AreaDesignUploader({ area, areaIndex, totalAreas, vendorId, onUploadComplete }: {
  area: string; areaIndex: number; totalAreas: number
  vendorId: string
  onUploadComplete: (sessionId: string, filename: string, base64: string) => void
}) {
  return (
    <div>
      <div style={{ fontSize:"13px", fontWeight:600, color:BRAND, marginBottom:"8px" }}>
        📐 Area {areaIndex + 1}/{totalAreas}: <span style={{ textTransform:"capitalize" }}>{area.replace(/_/g," ")}</span>
      </div>
      <DesignUploader vendorId={vendorId} onUploadComplete={onUploadComplete} onSkip={() => {}} />
    </div>
  )
}

function ProductCardList({ products, onSelect, isLockedByParent }: {
  products: ProductCard[]
  onSelect: (index: number, product: ProductCard) => void
  isLockedByParent?: boolean
}) {
  const [selected, setSelected] = useState<number|null>(null)
  const [locked, setLocked]     = useState(false)
  const isLocked = locked || !!isLockedByParent
  const handleSelect = (i: number, product: ProductCard) => {
    if (isLocked) return; setSelected(i); setLocked(true); onSelect(i+1, product)
  }
  return (
    <div style={{ marginTop:"4px" }}>
      <div style={{ display:"flex", flexDirection:"row", gap:"10px", overflowX:"auto", paddingBottom:"6px", scrollbarWidth:"thin", scrollbarColor:"#e0d0c8 transparent" }}>
        {products.map((product, i) => (
          <button key={product.id} onClick={() => handleSelect(i, product)} disabled={isLocked}
            style={{ flexShrink:0, width:"148px", display:"flex", flexDirection:"column", alignItems:"stretch",
              padding:0, background: selected===i?"#fff5f0":"#fff",
              border: selected===i?`2px solid ${BRAND}`:"1.5px solid #f0f0f0",
              borderRadius:"12px", cursor: isLocked?"default":"pointer",
              textAlign:"left", transition:"all 0.15s", overflow:"hidden",
              opacity: isLocked && selected!==i ? 0.4 : 1 }}>
            <div style={{ width:"100%", height:"118px", background:"#f5f5f5", flexShrink:0, overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center" }}>
              {product.first_mockup_url
                ? <img src={product.first_mockup_url} alt={product.name} style={{ width:"100%", height:"100%", objectFit:"cover" }} />
                : <span style={{ fontSize:"32px" }}>📦</span>}
            </div>
            <div style={{ padding:"8px 10px", flex:1 }}>
              <div style={{ fontWeight:600, fontSize:"12px", color:"#1a1a1a", marginBottom:"3px", lineHeight:"1.3" }}>{product.name}</div>
              <div style={{ fontSize:"11px", color:"#888", marginBottom:"4px" }}>₹{product.base_cost} base · {product.sizes.slice(0,3).join(",")}{product.sizes.length>3?"+":""}</div>
              <div style={{ display:"flex", gap:"3px", flexWrap:"wrap" }}>
                {product.colors.slice(0,7).map((c,ci) => (
                  <div key={ci} title={c.name} style={{ width:"11px", height:"11px", borderRadius:"50%", background:c.hex, border:"1px solid rgba(0,0,0,0.12)", flexShrink:0 }} />
                ))}
                {product.colors.length > 7 && <span style={{ fontSize:"9px", color:"#aaa", alignSelf:"center" }}>+{product.colors.length-7}</span>}
              </div>
            </div>
            {selected === i && <div style={{ background:BRAND, color:"#fff", textAlign:"center", fontSize:"11px", fontWeight:700, padding:"5px" }}>✓ Selected</div>}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── MockupSlider ──────────────────────────────────────────────────────────────

function MockupSlider({ slides, onApprove, onEdit }: {
  slides:    MockupSlide[]
  onApprove: (approvedSessionId: string) => void
  onEdit:    () => void
}) {
  const [activeIdx, setActiveIdx]     = useState(0)
  const [fetchedUrls, setFetchedUrls] = useState<Record<number, string>>({})
  const [fetching, setFetching]       = useState<Record<number, boolean>>({})

  const fetchSlide = async (idx: number, slide: MockupSlide) => {
    if (fetchedUrls[idx] || fetching[idx]) return
    if (slide.base64) { setFetchedUrls(prev => ({ ...prev, [idx]: slide.base64! })); return }
    if (slide.url)    { setFetchedUrls(prev => ({ ...prev, [idx]: slide.url! }));    return }
    if (!slide.sessionId) return
    setFetching(prev => ({ ...prev, [idx]: true }))
    try {
      const token = localStorage.getItem("vendorToken") ?? ""
      const resp  = await fetch(`${API_URL}/mockup?session=${encodeURIComponent(slide.sessionId)}`, {
        headers: { Authorization: `Bearer ${token}` }, credentials:"include",
      })
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const blob   = await resp.blob()
      const objUrl = URL.createObjectURL(blob)
      setFetchedUrls(prev => ({ ...prev, [idx]: objUrl }))
    } catch (err) {
      console.error(`[MockupSlider] Failed to fetch slide ${idx}:`, err)
    } finally {
      setFetching(prev => ({ ...prev, [idx]: false }))
    }
  }

  useEffect(() => { slides.forEach((slide, idx) => fetchSlide(idx, slide)) }, [slides])
  useEffect(() => { if (slides[activeIdx]) fetchSlide(activeIdx, slides[activeIdx]) }, [activeIdx])

  const activeUrl   = fetchedUrls[activeIdx]
  const activeSlide = slides[activeIdx]
  const isLoading   = !activeUrl && (fetching[activeIdx] || !fetchedUrls[activeIdx])

  return (
    <div style={{ background:"#fff", border:"1.5px solid #f0f0f0", borderRadius:"14px", overflow:"hidden", marginTop:"4px", maxWidth:"300px" }}>
      <div style={{ position:"relative", background:"#f8f8f8", minHeight:"200px", display:"flex", alignItems:"center", justifyContent:"center" }}>
        {isLoading ? (
          <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:"8px", padding:"24px" }}>
            <div style={{ width:"32px", height:"32px", border:`3px solid ${BRAND}`, borderTop:"3px solid transparent", borderRadius:"50%", animation:"spin 0.8s linear infinite" }} />
            <span style={{ fontSize:"12px", color:"#aaa" }}>Loading {activeSlide?.colorName} preview...</span>
            <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
          </div>
        ) : activeUrl ? (
          <>
            <img src={activeUrl} alt={`${activeSlide?.colorName} mockup`} style={{ width:"100%", display:"block" }} />
            <div style={{ position:"absolute", top:"8px", right:"8px", background:"rgba(255,255,255,0.92)", borderRadius:"20px", padding:"4px 8px", fontSize:"11px", color:"#555", display:"flex", alignItems:"center", gap:"4px", boxShadow:"0 1px 4px rgba(0,0,0,0.12)" }}>
              <div style={{ width:"10px", height:"10px", borderRadius:"50%", background:activeSlide?.colorHex, border:"1px solid rgba(0,0,0,0.15)", flexShrink:0 }} />
              <span>{activeSlide?.colorName}</span>
            </div>
          </>
        ) : (
          <div style={{ padding:"24px", color:"#aaa", fontSize:"12px" }}>Preview unavailable</div>
        )}
        {slides.length > 1 && (
          <div style={{ position:"absolute", bottom:"8px", left:"50%", transform:"translateX(-50%)", display:"flex", gap:"5px" }}>
            {slides.map((_,i) => (
              <div key={i} onClick={() => setActiveIdx(i)}
                style={{ width:i===activeIdx?"18px":"6px", height:"6px", borderRadius:"3px",
                  background:i===activeIdx?BRAND:"rgba(255,255,255,0.75)", cursor:"pointer",
                  transition:"all 0.2s", border:"1px solid rgba(0,0,0,0.15)" }} />
            ))}
          </div>
        )}
      </div>
      {slides.length > 1 && (
        <div style={{ display:"flex", gap:"6px", padding:"10px 10px 4px", overflowX:"auto", scrollbarWidth:"none" }}>
          {slides.map((slide, i) => (
            <button key={i} onClick={() => setActiveIdx(i)} title={slide.colorName}
              style={{ flexShrink:0, width:"48px", height:"48px", borderRadius:"8px", overflow:"hidden",
                border: i===activeIdx?`2px solid ${BRAND}`:"2px solid #f0f0f0",
                cursor:"pointer", padding:0, background:"#f5f5f5", transition:"border 0.15s",
                display:"flex", alignItems:"center", justifyContent:"center" }}>
              {fetchedUrls[i]
                ? <img src={fetchedUrls[i]} alt={slide.colorName} style={{ width:"100%", height:"100%", objectFit:"cover" }} />
                : <div style={{ width:"20px", height:"20px", borderRadius:"50%", background:slide.colorHex, border:"1px solid rgba(0,0,0,0.1)" }} />}
            </button>
          ))}
        </div>
      )}
      <div style={{ display:"flex", gap:"8px", padding:"10px 12px" }}>
        <button onClick={() => onApprove(slides[0]?.sessionId ?? "")}
          style={{ flex:1, padding:"8px", background:BRAND, color:"#fff", border:"none", borderRadius:"20px", fontWeight:600, fontSize:"13px", cursor:"pointer" }}>✅ Looks good!</button>
        <button onClick={onEdit}
          style={{ padding:"8px 12px", background:"#f0f0f0", color:"#333", border:"none", borderRadius:"20px", fontSize:"13px", fontWeight:600, cursor:"pointer" }}>✏️ Edit</button>
      </div>
    </div>
  )
}

function ProductCreatedCard({ product, onView, onCreateAnother }: {
  product: CreatedProduct; onView: () => void; onCreateAnother: () => void
}) {
  return (
    <div style={{ background:"linear-gradient(135deg,#f0fff4,#e6ffec)", border:"1.5px solid #9ae6b4", borderRadius:"14px", padding:"14px", marginTop:"4px", maxWidth:"260px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:"8px", marginBottom:"10px" }}>
        <div style={{ width:"32px", height:"32px", borderRadius:"50%", background:"#38a169", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round"><path d="M20 6L9 17l-5-5"/></svg>
        </div>
        <div>
          <p style={{ margin:0, fontSize:"13.5px", fontWeight:700, color:"#1a4731" }}>Product created! 🎉</p>
          <p style={{ margin:"1px 0 0", fontSize:"12px", color:"#276749" }}>{product.title}</p>
        </div>
      </div>
      <div style={{ background:"rgba(255,255,255,0.6)", borderRadius:"8px", padding:"8px 10px", marginBottom:"10px", fontSize:"12px", color:"#555" }}>
        <div>📦 {product.variant_count} variants created</div>
        <div style={{ marginTop:"2px" }}>📝 Saved as Draft — publish from Products tab</div>
      </div>
      <div style={{ display:"flex", gap:"8px" }}>
        <button onClick={onView} style={{ flex:1, padding:"8px", background:"#38a169", color:"#fff", border:"none", borderRadius:"20px", fontWeight:600, fontSize:"13px", cursor:"pointer" }}>View product</button>
        <button onClick={onCreateAnother} style={{ padding:"8px 12px", background:"#f5f5f5", color:"#666", border:"none", borderRadius:"20px", fontSize:"13px", cursor:"pointer" }}>Make another</button>
      </div>
    </div>
  )
}


function JuniCanvasEditModal({
  open,
  blankData,
  session,
  lastEditLayout,
  onClose,
  onSave,
}: {
  open:            boolean
  blankData:       PayloadProductData | null
  session:         ProductSession
  lastEditLayout?: { x: number; y: number; width: number; height: number; rotation?: number }
  onClose:         () => void
  onSave: (result: {
    designBase64:        string
    area:                string
    colorHex:            string
    designLayout?:       { x: number; y: number; width: number; height: number; rotation?: number }
    designsByArea?:      Record<string, { base64: string; filename: string }>
    selectedColors?:     Array<{ name: string; value: string }>
    selectedSizes?:      string[]
    preGeneratedMockups?: Array<{
      colorName: string
      colorHex:  string
      base64:    string
      pricing?:  any
    }>
    canvasLayoutsByArea?: Record<string, string>
  }) => void
}) {
  if (!open || !blankData) return null

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position:        'fixed',
          inset:           0,
          background:      'rgba(0,0,0,0.7)',
          zIndex:          9998,
          backdropFilter:  'blur(3px)',
        }}
      />

      {/* Full-screen modal */}
      <div style={{
        position:     'fixed',
        top:          '12px',
        left:         '12px',
        right:        '12px',
        bottom:       '12px',
        background:   '#f3f4f6',
        borderRadius: '16px',
        zIndex:       9999,
        overflow:     'hidden',
        boxShadow:    '0 32px 80px rgba(0,0,0,0.5)',
        display:      'flex',
        flexDirection:'column',
      }}>
        <EnhancedCanvas
          productData={blankData}
          juniEditMode={{
            initialDesignBase64:   session.designBase64,
            initialArea:           session.area ?? 'front',
            initialColorHex:       session.selectedColors?.[0]?.hex,
            initialSelectedColors: session.selectedColors.map(c => ({ name: c.name, value: c.hex })),
            initialSelectedSizes:  session.selectedSizes,
            initialTechnologyId:   session.technologyId,
            initialLayout:         lastEditLayout,
            designsByArea:         session.designsByArea
              ? Object.fromEntries(
                  Object.entries(session.designsByArea).map(([area, d]) => [
                    area,
                    { base64: d.base64, filename: d.filename, layout: (d as any).layout },
                  ])
                )
              : undefined,
            onSaveToJuni: onSave,
            onClose,
          }}
        />
      </div>
    </>
  )
}


// ── Main Component ────────────────────────────────────────────────────────────

export default function AIAssistant({ vendorId, vendorPlan: vendorPlanProp, totalProducts: totalProductsProp }: Props) {
  const [open, setOpen]         = useState(false)
  const [vendorPlan, setVendorPlan]       = useState<string>(vendorPlanProp ?? "free")
  const [totalProducts, setTotalProducts] = useState<number>(totalProductsProp ?? 0)
  const [planLoading, setPlanLoading]     = useState<boolean>(vendorPlanProp === undefined || totalProductsProp === undefined)
  const [editorOpen, setEditorOpen]         = useState(false)
  const [editorBlankData, setEditorBlankData] = useState<PayloadProductData | null>(null)
  const [messages, setMessages] = useState<Message[]>([{
    role: "assistant",
    content: "Hey! I'm JUNI ✦\nYour JUNOONI store assistant. Ask me anything about your store, orders, earnings — or say **create a product** to build one right here in chat!",
    suggestions: ["Create a product", "What are my pending orders?", "How do payouts work?", "How to promote my store?"],
  }])
  const [input, setInput]             = useState("")
  const [loading, setLoading]         = useState(false)
  const [ticketState, setTicketState] = useState<TicketState>("idle")
  const [activeTool, setActiveTool]   = useState<string|undefined>(undefined)
  const [mockupRefreshKey, setMockupRefreshKey] = useState(0)

  const approvedMockupSessionIdRef = useRef<string>("")
  const productSessionRef          = useRef<ProductSession>({ selectedColors: [], selectedSizes: [] })
  const productSelectedRef         = useRef<boolean>(false)

  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef  = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior:"smooth" })
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [messages, loading, open])

    // Expose a global opener so other components (e.g. Help Center's "Start Chat") can open JUNI
  useEffect(() => {
    ;(window as any).openJuni = () => setOpen(true)
    return () => { delete (window as any).openJuni }
  }, [])

  // ── Plan + product count — needed to gate product creation at the limit ──
  useEffect(() => {
    if (vendorPlanProp !== undefined && totalProductsProp !== undefined) return
    const fetchPlanInfo = async () => {
      const token = localStorage.getItem("vendorToken") ?? ""
      try {
        const [vendorRes, productsRes] = await Promise.all([
          fetch(`${API_URL.replace('/vendors/ai-assistant','')}/vendors/me`,       { headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${API_URL.replace('/vendors/ai-assistant','')}/vendors/products`, { headers: { Authorization: `Bearer ${token}` } }),
        ])
        if (vendorRes.ok)   setVendorPlan((await vendorRes.json()).vendor?.plan ?? "free")
        if (productsRes.ok) setTotalProducts((await productsRes.json()).products?.length ?? 0)
      } catch (err) {
        console.warn("[JUNI] Failed to fetch plan info:", err)
      } finally {
        setPlanLoading(false)
      }
    }
    fetchPlanInfo()
  }, [vendorId])

  const planKey          = vendorPlan.toLowerCase()
  const planLimit        = PLAN_LIMITS[planKey] ?? null
  const isAtProductLimit = !planLoading && planLimit !== null && totalProducts >= planLimit
  const planLabel        = planKey.charAt(0).toUpperCase() + planKey.slice(1)
  const nextPlanLabel    = planKey === "free" ? "Starter" : "Growth"

  const addAssistantMessage = (content: string, extra?: Partial<Message>) => {
  const markers    = parseMessageMarkers(content)

  // If awaiting tech selection — strip color/size pickers from Gemini's reply
  // so they don't show before creator picks a technology
  if ((productSessionRef.current as any)._awaitingTechSelection) {
    markers.showColorPicker     = undefined
    markers.showSizePicker      = undefined
    markers.showColorSizePicker = undefined
    markers.showAreaPicker      = undefined
    markers.showUpload          = false
    markers.showAreaUpload      = undefined
  }

  // Product just got created in this turn — override Gemini's unreliable
  // narration text (sometimes still says "Creating your product...") with
  // a deterministic success line, since the card already shows the details.
  if (extra?.createdProduct) {
    markers.clean = `Your product **${extra.createdProduct.title}** is ready! 🎉`
  }

  
    const parsedActs = parseActions(markers.clean)
    const autoActs   = parsedActs.length > 0 ? parsedActs : detectRelevantActions(markers.clean)
    const baseMsg: Message = {
      role: "assistant", content: "", actions: autoActs,
      suggestions: detectSuggestions(markers.clean),
      showUpload:          markers.showUpload,
      showColorPicker:     markers.showColorPicker,
      showSizePicker:      markers.showSizePicker,
      showColorSizePicker: markers.showColorSizePicker,
      showAreaPicker:      markers.showAreaPicker,
      showSameOrDifferent: markers.showSameOrDifferent,
      showAreaUpload:      markers.showAreaUpload,
      showPositionPicker:  markers.showPositionPicker,
      ...extra,
    }

    // Auto-resolve a color/size "picker" that only has one option each — nothing
    // for the creator to actually choose, so skip straight to the next step.
    if (baseMsg.showColorSizePicker &&
        baseMsg.showColorSizePicker.colors.length === 1 &&
        baseMsg.showColorSizePicker.sizes.length <= 1) {
      const color = baseMsg.showColorSizePicker.colors[0]
      const size  = baseMsg.showColorSizePicker.sizes[0]
      productSessionRef.current.selectedColors = [{ name: color.name, hex: color.hex }]
      productSessionRef.current.selectedSizes  = size ? [size.name] : []
      baseMsg.showColorSizePicker = undefined
      baseMsg.showColorPicker     = undefined
      baseMsg.showSizePicker      = undefined

      const areaFromConversation = extractAreaFromMessages(messages)
      const tech         = productSessionRef.current.blankData?.printT?.[0]
      const dynamicAreas = (tech?.custAreas ?? []).map((a: any) => a.areaName).filter(Boolean)
      const resolvedArea = areaFromConversation || (dynamicAreas.length === 1 ? dynamicAreas[0] : null)

      if (resolvedArea) {
        productSessionRef.current.area = resolvedArea.toLowerCase()
        baseMsg.showAreaUpload = { area: resolvedArea.toLowerCase(), areaIndex: 0, totalAreas: 1 }
      } else {
        baseMsg.showAreaPicker = { areas: dynamicAreas.length > 0 ? dynamicAreas : ["Front"] }
      }
    }

    // Same idea for a single-option area picker
    if (baseMsg.showAreaPicker && baseMsg.showAreaPicker.areas.length === 1 && !productSessionRef.current.area) {
      const onlyArea = baseMsg.showAreaPicker.areas[0]
      productSessionRef.current.area = onlyArea.toLowerCase()
      baseMsg.showAreaPicker = undefined
      baseMsg.showAreaUpload = { area: onlyArea.toLowerCase(), areaIndex: 0, totalAreas: 1 }
    }

    const msgIndex  = Date.now()
    const fullText  = markers.clean
    // content is authoritative from the moment the message exists — sendToBackend reads
    // it, and an empty assistant turn makes Gemini merge the user turns around it into
    // one, which reads as a brand-new request and restarts the whole flow.
    // _shown drives the typing animation at render time only.
    setMessages(prev => [...prev, { ...baseMsg, content: fullText, _streamId: msgIndex, _shown: 0 } as any])
    const chunkSize = 1
    const delay     = 22
    let i = 0
    const tick = () => {
      i += chunkSize
      setMessages(prev => prev.map(m => (m as any)._streamId === msgIndex ? { ...m, _shown: i } as any : m))
      if (i < fullText.length) setTimeout(tick, delay)
    }
    if (fullText.length > 0) setTimeout(tick, delay)
  }

  const sendToBackend = async (msgs: Message[], extra?: Record<string, any>) => {
  const token   = localStorage.getItem("vendorToken") ?? ""
  const session = productSessionRef.current
  const { blankData: _bd, designBase64: _d64, designsByArea: _dba, ...sessionForBackend } = session
  //const { blankData: _bd, designBase64: _d64, designsByArea: _dba, priceBreakdown: _pb, ...sessionForBackend } = session

  // Derive current stage so backend can tell Gemini not to re-run earlier steps
  const sessionStage =
    session.designSessionId                        ? "design_uploaded" :
    session.blankId && session.selectedColors.length > 0 ? "colors_selected" :
    session.blankId                                ? "blank_selected"  :
    "initial"

  const res = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    credentials: "include",
    body: JSON.stringify({
      messages: msgs.map(m => ({ role: m.role, content: m.content })),
      vendorId,
      currentPage: window.location.pathname,
      sessionStage,                                             // ← ADD THIS
      approvedMockupSessionId: approvedMockupSessionIdRef.current || undefined,
      productSession: {
        ...sessionForBackend,
        confirmedTitle: (session as any)._confirmedTitle || undefined,
        artworkByArea:  (session as any).artworkByArea   || undefined,
      },
      designContext: session.designSessionId ? {
        sessionId: session.designSessionId,
        area:      session.area,
        position:  session.position ?? "center",
      } : undefined,
      ...extra,
    }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

  const storeApprovedMockup = async (sessionId: string) => {
    if (!sessionId) return
    approvedMockupSessionIdRef.current = sessionId
    console.log(`[AIAssistant] Approved mockup session: ${sessionId}`)
  }

  const processRenderData = (renderData: any[]): Partial<Message> => {
    const extra: Partial<Message> = {}
    const mockupSlides: MockupSlide[] = []

    // First pass — capture blankData and fix technologyId
    for (const rd of renderData) {
      if (rd.render_type === "BLANK_DETAILS" && rd.blankData) {
        // A late response for a different blank must not clobber the session. Two
        // overlapping POSTs resolved blank 14 and blank 26 in the same second.
        const incomingBlankId = String(rd.id ?? rd.blankData?.id ?? "")
        const lockedBlankId   = productSessionRef.current.blankId
        if (lockedBlankId && incomingBlankId && incomingBlankId !== lockedBlankId) {
          console.warn('[AIAssistant] Ignoring BLANK_DETAILS for', incomingBlankId, '— session locked to', lockedBlankId)
          continue
        }

        productSessionRef.current.blankData = rd.blankData

        // blankId is otherwise only set by a product-card click, and that card is
        // suppressed whenever BLANK_DETAILS arrives in the same response (it sets
        // blankData, which the render condition checks). Without this the backend's
        // blank_id guard has nothing to compare against and Gemini's guess wins.
        const resolvedBlankId = rd.id ?? rd.blankData?.id
        if (resolvedBlankId != null) {
          productSessionRef.current.blankId   = String(resolvedBlankId)
          productSessionRef.current.blankName = rd.name ?? rd.blankData?.name
          console.log('[AIAssistant] blankId from BLANK_DETAILS:', resolvedBlankId, rd.name)
        }

        console.log('🔵 [TechDebug] BLANK_DETAILS received:', {
          productName:      rd.blankData?.name,
          printTCount:      rd.blankData?.printT?.length,
          existingTechId:   productSessionRef.current.technologyId,
          awaitingTech:     (productSessionRef.current as any)._awaitingTechSelection,
        })

        {
          const technologies = rd.blankData?.printT ?? []

          console.log('🔵 [TechDebug] printT from blankData:', {
            count: technologies.length,
            names: technologies.map((t: any) => t.technologyName),
            ids:   technologies.map((t: any) => t.id),
            rawPrintT: rd.blankData?.printT,
          })

          if (technologies.length > 1 && !productSessionRef.current.technologyId) {
            console.log('🟢 [TechDebug] Multiple techs — should show picker')
            console.log('[AIAssistant] Multiple technologies found:', technologies.map((t: any) => t.technologyName))
            // Flag to suppress color/size picker from Gemini's reply
            ;(productSessionRef.current as any)._awaitingTechSelection = true
            // Add tech picker directly to extra so it works in ALL paths
            // (both addAssistantMessage and sendMessageWithCleanHistory)
            ;(extra as any).showTechPicker = {
              technologies: technologies.map((t: any) => ({
                id:          t.id ?? t.technologyName,
                name:        t.technologyName,
                description: t.description ?? '',
              }))
            }
          } else {
            // Single tech — only set if not already set
            if (!productSessionRef.current.technologyId) {
              const firstTech = technologies[0]
              if (firstTech?.id) {
                productSessionRef.current.technologyId = firstTech.id
              }
            }
          }
        }

        // Extract area from conversation now — so area picker is suppressed later
        if (!productSessionRef.current.area) {
          const areaFromConv = extractAreaFromMessages(messages)
          if (areaFromConv) {
            productSessionRef.current.area = areaFromConv
            console.log('[AIAssistant] Area extracted from conversation:', areaFromConv)
          }
        }
      }
    }

    // Second pass — build render output
    for (const rd of renderData) {
      if (rd.render_type === "PRODUCT_CARD_LIST" && rd.products?.length > 0) {
        extra.productCards = rd.products
      }
      if (rd.render_type === "MOCKUP_PREVIEW") {
        mockupSlides.push({
          sessionId: rd.mockup_session_id,
          base64:    rd.preview_base64,
          colorHex:  rd.color_hex  ?? "#cccccc",
          colorName: rd.color_name ?? rd.color_hex ?? "Preview",
          area:      rd.area       ?? "front",
        })
      }
      if (rd.render_type === "PRODUCT_CREATED") {
        approvedMockupSessionIdRef.current = ""
        extra.createdProduct = {
          product_id:    rd.product_id,
          title:         rd.title,
          dashboard_url: rd.dashboard_url,
          variant_count: rd.variant_count,
        }
        setTotalProducts(prev => prev + 1)
      }
    }

    if (mockupSlides.length > 0) {
      extra.mockupSlides  = mockupSlides
      extra.mockupPreview = mockupSlides[0].base64
    }

    return extra
  }

  // ── Client-side mockup generation ─────────────────────────────────────────
  const generateClientMockups = async () => {
    const session = productSessionRef.current
    if (isCylindricalBlank(session.blankData)) {
      ;(session as any)._cylindricalPendingEdit = true
      addAssistantMessage(
        `✅ Design uploaded! Since this is a **${session.blankData?.productType ?? 'curved product'}**, the best way to see how it looks is inside the designer.\n\nOpen the editor to position your design — then tap **Preview** to see the final result, and **Save to JUNI** to continue. 🎨`,
        { showEditCTA: true }
      )
      return false
    }

    if (!session.blankData || !session.technologyId || !session.selectedColors?.length || !session.designBase64 || !session.area) {
      console.warn("[JUNI] Cannot generate client mockups — missing session data:", {
        hasBlankData: !!session.blankData,
        technologyId: session.technologyId,
        colorsCount:  session.selectedColors?.length,
        hasDesign:    !!session.designBase64,
        area:         session.area,
      })
      return false
    }

    setLoading(true)
    setActiveTool("generate_inline_mockup")

    try {
      const designsByArea = session.designsByArea ?? {}
      const isMultiArea   = Object.keys(designsByArea).length > 1

      const results = isMultiArea
        ? await generateJuniMockupsCombined({
            blankData:           session.blankData,
            technologyId:        session.technologyId!,
            selectedColors:      session.selectedColors,
            designsByArea,
            defaultDesignBase64: session.designBase64!,
            targetResolution:    1000,
            onProgress: (_d, _t, label) => { if (label !== "done") setActiveTool("generate_inline_mockup") },
          })
        : await generateJuniMockupsAllColors({
            blankData:      session.blankData,
            technologyId:   session.technologyId!,
            selectedColors: session.selectedColors,
            designBase64:   session.designBase64!,
            area:           session.area!,
            position:       session.position ?? "center",
            targetResolution: 1000,
            onProgress: (_d, _t, name) => { if (name !== "done") setActiveTool("generate_inline_mockup") },
          })

      if (!results.length) return false

      const token  = localStorage.getItem("vendorToken") ?? ""
      const slides: MockupSlide[] = []

      for (const result of results) {
        try {
          const isFirstMockup = slides.length === 0
          const mockupUrl = await preUploadMockup(result.base64, `mockup-${result.colorName}.png`, token)
          const res = await fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            credentials: "include",
            body: JSON.stringify({
              action:    "store_mockup",
              vendorId,
              mockupUrl,
              area:      (result as any).area ?? session.area ?? "front",
              colorName: result.colorName,
              clearOld:  isFirstMockup,
              messages:  [],
            }),
          })
          if (res.ok) {
            const data = await res.json()
            slides.push({
              sessionId: data.mockupSessionId,
              url:       mockupUrl,
              colorHex:  result.colorHex,
              colorName: (result as any).area
                ? `${result.colorName} / ${(result as any).area}`
                : result.colorName,
              area: (result as any).area ?? session.area ?? "front",
            })
          }
        } catch (err) {
          console.error("[JUNI] Failed to upload mockup:", err)
        }
      }

      if (!slides.length) return false

      // Store approved + pricing
      approvedMockupSessionIdRef.current = slides[0].sessionId ?? ""
      const firstPricing = results[0]?.pricing
      if (firstPricing) {
        productSessionRef.current.calculatedPrice = firstPricing.suggestedSellingPrice
        productSessionRef.current.priceBreakdown  = firstPricing
      }

      // Canvas layout
      const canvasLayoutSessionIds: string[] = []
      const areasToLayout = Object.keys(session.designsByArea ?? {}).length > 1
        ? Object.keys(session.designsByArea ?? {})
        : [session.area ?? "front"]

      for (const layoutArea of areasToLayout) {
        try {
          const areaDesign   = session.designsByArea?.[layoutArea]?.base64 ?? session.designBase64!
          const lastLayout = (productSessionRef.current as any)._lastEditLayout
            console.log('[JuniLayout] _lastEditLayout being passed:', lastLayout)
            console.log('[JuniLayout] designBase64 length:', areaDesign?.length)
          const layoutBase64 = await generateJuniCanvasLayout({
            blankData:        session.blankData,
            technologyId:     session.technologyId!,
            selectedColorHex: session.selectedColors[0].hex,
            designBase64:     areaDesign,
            area:             layoutArea,
            designLayout:     lastLayout,
          })
          console.log(`[JuniLayout] ${layoutArea}:`, layoutBase64 ? `${layoutBase64.length} chars` : "NULL")
          if (layoutBase64 && layoutBase64.length > 100) {
            const layoutUrl = await preUploadMockup(layoutBase64, `layout-${layoutArea}.png`, token)
            const lr = await fetch(API_URL, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              credentials: "include",
              body: JSON.stringify({ action:"store_mockup", vendorId, mockupUrl: layoutUrl, area: layoutArea, colorName:"canvas-layout", messages:[] }),
            })
            if (lr.ok) {
              const ld = await lr.json()
              canvasLayoutSessionIds.push(ld.mockupSessionId)
              console.log(`[JuniLayout] ✅ stored: ${ld.mockupSessionId}`)
            }
          }
        } catch (err: any) {
          console.warn(`[JuniLayout] failed for ${layoutArea}:`, err.message)
        }
      }

      if (canvasLayoutSessionIds.length === 0 && slides.length > 0) {
        canvasLayoutSessionIds.push(...slides.map(s => s.sessionId).filter(Boolean) as string[])
      }
      productSessionRef.current.canvasLayoutSessionIds = canvasLayoutSessionIds

      addAssistantMessage(
        `Here's your preview! Swipe to see all ${slides.length > 1 ? `${slides.length} color variants` : "options"} 👆\n\nDoes this look good?`,
        { mockupSlides: slides }
      )
      return true
    } catch (err: any) {
      console.error("[JUNI] Client-side mockup generation failed:", err.message)
      return false
    } finally {
      setLoading(false)
      setActiveTool(undefined)
    }
  }

  // ── Print-ready artwork, one file per designed area ───────────────────────
  const buildPrintArtworks = async () => {
    const session = productSessionRef.current
    if (!session.blankData || !session.technologyId) return

    const byArea: Record<string, any> =
      (session.designsByArea && Object.keys(session.designsByArea).length > 0)
        ? session.designsByArea
        : (session.designBase64
            ? { [session.area ?? 'front']: { base64: session.designBase64, filename: 'design.png' } }
            : {})
    if (!Object.keys(byArea).length) return

    const singleArea = Object.keys(byArea).length === 1
    const input: Record<string, { base64: string; filename?: string; layout?: any }> = {}
    for (const [area, d] of Object.entries(byArea)) {
      const base64 = (d as any).artworkBase64 ?? (d as any).base64
      if (!base64 || base64.length < 100) continue
      input[area] = {
        base64,
        filename: (d as any).filename,
        layout: (d as any).layout ?? (singleArea ? (session as any)._lastEditLayout : undefined),
      }
    }
    if (!Object.keys(input).length) return

    try {
      const artworks = await generateJuniPrintArtworkAllAreas({
        blankData:     session.blankData,
        technologyId:  session.technologyId!,
        designsByArea: input,
      })

      const token = localStorage.getItem('vendorToken') ?? ''
      const map: Record<string, any> = {}
      for (const art of artworks) {
        try {
          const url = await preUploadMockup(art.base64, `print-artwork-${art.area}.png`, token)
          map[art.area] = {
            url,
            filename:    `${art.area}-print-artwork.png`,
            widthInch:   art.widthInch,
            heightInch:  art.heightInch,
            pixelWidth:  art.pixelWidth,
            pixelHeight: art.pixelHeight,
          }
        } catch (err: any) {
          console.error(`[JUNI artwork] upload failed for ${art.area}:`, err?.message)
        }
      }

      if (Object.keys(map).length) {
        session.artworkByArea = map
        console.log('[JUNI artwork] print artwork ready:', Object.keys(map).join(', '))
      }
    } catch (err: any) {
      console.error('[JUNI artwork] generation failed:', err?.message)
    }
  }

  const sendMessage = async (overrideText?: string) => {
    const userText = (overrideText ?? input).trim()
    if (!userText || loading) return
    setInput(""); setLoading(true); setActiveTool(undefined)
    const newMessages = [...messages, { role:"user" as const, content: userText }]
    setMessages(newMessages)

    // ── Plan limit gate — block starting a new product when at the limit ──
    if (isAtProductLimit && detectsCreateProductIntent(userText) && !productSessionRef.current.blankId) {
      addAssistantMessage(
        `You've reached your limit on the current plan. Upgrade to add more products.`
      )
      setLoading(false)
      return
    }

    try {
      // ── Title interception — frontend captures title, never trusts Gemini ──
      if ((productSessionRef.current as any)._awaitingTitle) {
        ;(productSessionRef.current as any)._awaitingTitle  = false
        ;(productSessionRef.current as any)._confirmedTitle = userText
        productSessionRef.current.confirmedTitle = userText
        console.log(`[AIAssistant] Title confirmed: "${userText}"`)

        const session = productSessionRef.current
        const p       = session.priceBreakdown
        const pricingContext = p
          ? ` CONTEXT_PRICING: blank=${p.blankProductCost} printing=${p.basePrintingCost} gst=${p.printingGSTAmount} shipping=${p.shippingCharges} cost=${p.finalPrice} suggested=${p.suggestedSellingPrice}`
          : ""

        const pricingMessages = [
          ...newMessages.slice(0, -1),
          { role: "user" as const, content: `Product title is "${userText}". Now show the cost breakdown and ask for selling price.${pricingContext}` }
        ]
        const data  = await sendToBackend(pricingMessages)
        const extra = data.renderData?.length > 0 ? processRenderData(data.renderData) : {}
        addAssistantMessage(data.reply, extra)
        setLoading(false); setActiveTool(undefined)
        return
      }
      // ── End title interception ────────────────────────────────────────────

      if (ticketState === "confirm") {
        if (isYes(userText))      { setTicketState("collect"); addAssistantMessage("Please describe your issue below in detail ✍️") }
        else if (isNo(userText))  { setTicketState("idle");    addAssistantMessage("No problem! Anything else I can help with? 😊") }
        else                        addAssistantMessage("Please reply with Yes or No.")
        setLoading(false); return
      }
      if (ticketState === "collect") {
        setTicketState("sending"); addAssistantMessage("Got it! Sending to support team... ⏳")
        try {
          await sendToBackend(newMessages, { action:"send_support_email", supportMessage: userText })
          setTicketState("idle"); addAssistantMessage("✅ Sent to support@junooni.com!\n\nThey'll get back to you within 24–48 hours.")
        } catch { setTicketState("idle"); addAssistantMessage("Sorry, issue sending email. Please contact support@junooni.com directly 🙏") }
        setLoading(false); return
      }
      if (ticketState === "idle" && detectsSupportIntent(userText)) {
        setTicketState("confirm"); addAssistantMessage("I can connect you with our support team! 🙋\n\nWould you like to raise a support ticket?\n\nReply **Yes** or **No**.")
        setLoading(false); return
      }

      const data  = await sendToBackend(newMessages)
      if (data.toolCalled) setActiveTool(data.toolCalled)
      const extra = data.renderData?.length > 0 ? processRenderData(data.renderData) : {}
      addAssistantMessage(data.reply, extra)
    } catch {
      addAssistantMessage("Sorry, kuch issue ho gaya. Please try again ya support@junooni.com pe reach out karo!")
      setTicketState("idle")
    } finally { setLoading(false); setActiveTool(undefined) }
  }

  const sendMessageWithCleanHistory = async (userText: string, selectedProduct: ProductCard) => {
    if (loading) return
    setLoading(true); setActiveTool(undefined)
    productSessionRef.current = {
      selectedColors: [], selectedSizes: [],
      blankName:    selectedProduct.name,
      blankId:      selectedProduct.id,
      technologyId: selectedProduct.technology_id ?? "",
    }
    approvedMockupSessionIdRef.current = ""
    productSelectedRef.current = true
    const freshMessages: Message[] = [{ role:"user", content: userText }]
    setMessages([{ role:"assistant", content: `Getting details for **${selectedProduct.name}**...` }])
    try {
      const token = localStorage.getItem("vendorToken") ?? ""
      const res   = await fetch(API_URL, {
        method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
        credentials:"include",
        body: JSON.stringify({
          messages: freshMessages, vendorId,
          currentPage: window.location.pathname,
          freshProductSession: true,
          productSession: productSessionRef.current,
        }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data    = await res.json()
      const extra   = data.renderData?.length > 0 ? processRenderData(data.renderData) : {}
      const markers = parseMessageMarkers(data.reply ?? "")
      const awaitingTech = (productSessionRef.current as any)._awaitingTechSelection

      setMessages([
        { role:"user", content: userText },
        {
          role:"assistant", content: markers.clean,
          actions:             detectRelevantActions(markers.clean),
          suggestions:         detectSuggestions(markers.clean),
          // Suppress color/size/area pickers if waiting for tech selection
          showUpload:          awaitingTech ? false : markers.showUpload,
          showColorPicker:     awaitingTech ? undefined : markers.showColorPicker,
          showSizePicker:      awaitingTech ? undefined : markers.showSizePicker,
          showColorSizePicker: awaitingTech ? undefined : markers.showColorSizePicker,
          showAreaPicker:      awaitingTech ? undefined : markers.showAreaPicker,
          showSameOrDifferent: markers.showSameOrDifferent,
          showAreaUpload:      awaitingTech ? undefined : markers.showAreaUpload,
          showPositionPicker:  markers.showPositionPicker,
          ...extra
        }
      ])
    } catch {
      setMessages([
        { role:"user", content: userText },
        { role:"assistant", content: "Sorry, kuch issue ho gaya. Please try again!" }
      ])
    } finally { setLoading(false); setActiveTool(undefined) }
  }

  const getPlaceholder = () => {
    if (ticketState === "confirm") return "Type 'yes' to raise a ticket or 'no' to cancel..."
    if (ticketState === "collect") return "Describe your issue in detail..."
    if ((productSessionRef.current as any)._awaitingTitle) return "Enter your product name..."
    return "Ask JUNI anything..."
  }

  return (
    <>
      <style>{`
        @keyframes juni-panel-in{0%{opacity:0;transform:scale(0.88) translateY(18px)}100%{opacity:1;transform:scale(1) translateY(0)}}
        @keyframes juni-msg-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
        .juni-panel{animation:juni-panel-in 0.22s cubic-bezier(0.34,1.5,0.64,1) forwards}
        .juni-msg{animation:juni-msg-in 0.16s ease forwards}
        .juni-action-btn:hover{background:#fff5f0 !important;border-color:#E8621A !important;color:#E8621A !important}
        .juni-suggest-btn:hover{background:#fff5f0 !important;border-color:#f0c8b0 !important;color:#E8621A !important}
        .juni-send:hover:not(:disabled){filter:brightness(1.1);transform:scale(1.06)}
        ::-webkit-scrollbar{width:4px}::-webkit-scrollbar-thumb{background:#e0d0c8;border-radius:4px}
        .juni-cloud-fab:hover{transform:scale(1.04) translateY(-2px) !important}
      `}</style>

      {!open && (
        <div onClick={() => setOpen(true)} style={{ position:"fixed", bottom:"24px", right:"24px", zIndex:9999, display:"flex", flexDirection:"column", alignItems:"center", gap:"6px", cursor:"pointer" }}>
          <div style={{ position:"relative", width:"100%", height:"26px" }}>
            <div style={{ position:"absolute", bottom:"6px", left:"-14px", background:"#fff", borderRadius:"16px", padding:"6px 13px", boxShadow:"0 3px 16px rgba(0,0,0,0.12)", border:"1px solid rgba(232,98,26,0.15)", whiteSpace:"nowrap" }}>
              <span style={{ color:BRAND, fontWeight:700, fontSize:"13px" }}>Ask JUNI</span>
            </div>
            <div style={{ position:"absolute", bottom:"-6px", left:"8px", width:"10px", height:"10px", borderRadius:"50%", background:"#fff", border:"1px solid rgba(232,98,26,0.15)" }} />
            <div style={{ position:"absolute", bottom:"-13px", left:"20px", width:"6px", height:"6px", borderRadius:"50%", background:"#fff", border:"1px solid rgba(232,98,26,0.15)" }} />
          </div>
          <div className="juni-cloud-fab" style={{ width:"56px", height:"56px", borderRadius:"50%", background:"linear-gradient(135deg,#fff5f0,#ffe0cc)", overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center", transition:"transform 0.2s ease" }}>
            <video src={JUNI2} autoPlay loop muted playsInline style={{ width:"100%", height:"100%", objectFit:"cover" }} />
          </div>
        </div>
      )}

      {open && (
        <div onClick={() => setOpen(false)} style={{ position:"fixed", bottom:"24px", right:"24px", width:"52px", height:"52px", borderRadius:"50%", background:"#1a1a1a", boxShadow:"0 4px 20px rgba(0,0,0,0.25)", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", zIndex:9999 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </div>
      )}

      {open && (
        <div className="juni-panel" style={{ position:"fixed", bottom:"88px", right:"24px", width:"340px", height:"460px", background:"#fff", borderRadius:"20px", boxShadow:"0 12px 48px rgba(0,0,0,0.16)", zIndex:9998, display:"flex", flexDirection:"column", overflow:"hidden", fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif", border:"1px solid rgba(0,0,0,0.06)" }}>

          {/* Header */}
          <div style={{ background:"linear-gradient(135deg,#FF7A35 0%,#E8621A 60%,#c94e10 100%)", padding:"14px 16px", display:"flex", alignItems:"center", gap:"12px", flexShrink:0, position:"relative", overflow:"hidden" }}>
            <div style={{ position:"absolute", top:"-40px", right:"-20px", width:"120px", height:"120px", background:"radial-gradient(circle,rgba(255,255,255,0.12) 0%,transparent 70%)", pointerEvents:"none" }} />
            <div style={{ width:"40px", height:"40px", borderRadius:"50%", background:"rgba(255,255,255,0.2)", border:"2px solid rgba(255,255,255,0.45)", overflow:"hidden", flexShrink:0 }}>
              <video src={JUNI2} autoPlay muted playsInline style={{ width:"100%", height:"100%", objectFit:"cover" }} />
            </div>
            <div style={{ flex:1 }}>
              <div style={{ color:"#fff", fontWeight:700, fontSize:"15px", display:"flex", alignItems:"center", gap:"6px" }}>JUNI <GeminiStar size={14} /></div>
              <div style={{ color:"rgba(255,255,255,0.8)", fontSize:"11.5px", marginTop:"2px", display:"flex", alignItems:"center", gap:"5px" }}>
                <span style={{ width:"6px", height:"6px", borderRadius:"50%", background:"#7dff9a", boxShadow:"0 0 6px #7dff9a", display:"inline-block" }} />
                Your JUNOONI store assistant
              </div>
            </div>
            <button onClick={() => setOpen(false)} style={{ background:"rgba(255,255,255,0.2)", border:"none", borderRadius:"50%", width:"28px", height:"28px", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", flexShrink:0 }}
              onMouseEnter={e=>(e.currentTarget.style.background="rgba(255,255,255,0.35)")}
              onMouseLeave={e=>(e.currentTarget.style.background="rgba(255,255,255,0.2)")}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </div>

          {/* Messages */}
          <div style={{ flex:1, overflowY:"auto", padding:"16px 14px", display:"flex", flexDirection:"column", gap:"12px", background:"#fafafa" }}>
            {messages.map((msg, i) => (
              <div key={i} className="juni-msg" style={{ display:"flex", flexDirection: msg.role==="user"?"row-reverse":"row", alignItems:"flex-end", gap:"8px" }}>
                {msg.role === "assistant" && (
                  <div style={{ width:"28px", height:"28px", borderRadius:"50%", background:"linear-gradient(135deg,#fff5f0,#ffe0cc)", flexShrink:0, overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center" }}>
                    <img src={JUNI} alt="JUNI" style={{ width:"100%", height:"100%", objectFit:"cover" }}
                      onError={e=>{ e.currentTarget.style.display="none"; e.currentTarget.parentElement!.innerHTML='<span style="color:#E8621A;font-size:11px;font-weight:700">J</span>' }} />
                  </div>
                )}
                <div style={{ maxWidth:"84%", display:"flex", flexDirection:"column", gap:"6px" }}>
                  {/* <div style={{
                    padding:"10px 14px",
                    borderRadius: msg.role==="user"?"18px 18px 4px 18px":"18px 18px 18px 4px",
                    background: msg.role==="user"?"linear-gradient(135deg,#FF7A35,#E8621A)":"#fff",
                    color: msg.role==="user"?"#fff":"#1a1a1a",
                    fontSize:"13.5px", lineHeight:"1.6",
                    boxShadow: msg.role==="user"?"0 2px 12px rgba(232,98,26,0.3)":"0 1px 4px rgba(0,0,0,0.08)",
                    border: msg.role==="assistant"?"1px solid #f0f0f0":"none",
                  }}>
                    {renderMarkdown(msg.content, msg.role==="user")}
                  </div> */}

                  {/* Color + Size picker */}
                  {msg.showColorSizePicker && (
                    <ColorSizePicker
                      colors={msg.showColorSizePicker.colors}
                      sizes={msg.showColorSizePicker.sizes}
                      onConfirm={(colors, sizes) => {
                        productSessionRef.current.selectedColors = colors
                        productSessionRef.current.selectedSizes  = sizes

                        // Check if area already known from conversation
                        const areaFromConversation = extractAreaFromMessages(messages)
                        if (areaFromConversation) {
                          // Area known — go straight to upload
                          productSessionRef.current.area = areaFromConversation
                          addAssistantMessage(
                            `Great choices! Now upload your design for the **${areaFromConversation}** area:`,
                            { showAreaUpload: { area: areaFromConversation.toLowerCase(), areaIndex: 0, totalAreas: 1 } } as any
                          )
                        } else {
                          // Area not known — ask area BEFORE upload
                          // Get areas dynamically from blankData custAreas
                          const session     = productSessionRef.current
                          const tech        = session.blankData?.printT?.[0]
                          const dynamicAreas = (tech?.custAreas ?? [])
                            .map((a: any) => a.areaName)
                            .filter(Boolean)
                          const areasToShow = dynamicAreas.length > 0
                            ? dynamicAreas
                            : ["Front"]  // fallback if blankData not loaded yet

                          if (areasToShow.length === 1) {
                            // Only one print area — skip the picker, go straight to upload
                            session.area = areasToShow[0].toLowerCase()
                            addAssistantMessage(
                              `Great choices! Now upload your design for the **${areasToShow[0]}** area:`,
                              { showAreaUpload: { area: areasToShow[0].toLowerCase(), areaIndex: 0, totalAreas: 1 } } as any
                            )
                          } else {
                            addAssistantMessage(
                              `Great choices! Now, where do you want the design printed?`,
                              { showAreaPicker: { areas: areasToShow } } as any
                            )
                          }
                        }
                        // No backend call here. Colors and sizes already travel on every
                        // request inside productSession. This fire-and-forget message
                        // discarded its own response, cost a 19-39s round trip, restarted
                        // Gemini's discovery flow, and raced the design upload.
                      }}
                    />
                  )}

                  {/* Color picker only */}
                  {msg.showColorPicker && !msg.showColorSizePicker && (
                    <ColorSizePicker colors={msg.showColorPicker.colors} sizes={[]}
                      onConfirm={(colors) => {
                        productSessionRef.current.selectedColors = colors
                        const colorStr = colors.map(c => `${c.name}:${c.hex}`).join(", ")
                        sendMessage(`I want these colors: ${colors.map(c=>c.name).join(", ")} (${colorStr})`)
                      }}
                    />
                  )}

                  {/* Size picker only */}
                  {msg.showSizePicker && !msg.showColorSizePicker && (
                    <SizePicker sizes={msg.showSizePicker.sizes}
                      onSelect={(selected) => {
                        productSessionRef.current.selectedSizes = selected
                        sendMessage(`I want these sizes: ${selected.join(", ")}`)
                      }}
                    />
                  )}

                  {/* Area picker */}
                  {msg.showAreaPicker && !productSessionRef.current.area && (
                    <AreaPicker areas={msg.showAreaPicker.areas}
                      onSelect={(areas) => {
                        productSessionRef.current.selectedAreas       = areas.map(a => a.toLowerCase())
                        productSessionRef.current.area                = areas[0]?.toLowerCase()
                        productSessionRef.current.designsByArea       = {}
                        productSessionRef.current.pendingAreaUploads  = areas.map(a => a.toLowerCase())

                        if (areas.length > 1) {
                          addAssistantMessage(
                            `You selected **${areas.length} areas**: ${areas.join(", ")}.\n\nDo you want to use the same design for all areas, or a different design for each?`,
                            { showSameOrDifferent: { areas } } as any
                          )
                        } else {
                          // Single area confirmed — show uploader
                          addAssistantMessage(
                            `Got it! Upload your design for the **${areas[0]}** area:`,
                            { showAreaUpload: { area: areas[0].toLowerCase(), areaIndex: 0, totalAreas: 1 } } as any
                          )
                        }
                      }}
                    />
                  )}

                  {/* Same or different design for multi-area */}
                  {msg.showSameOrDifferent && (
                    <SameOrDifferentPicker
                      areas={msg.showSameOrDifferent.areas}
                      onSelect={(same) => {
                        productSessionRef.current.sameDesignForAllAreas = same
                        const areas = productSessionRef.current.selectedAreas ?? []
                        if (same) {
                          addAssistantMessage(
                            `Got it! Upload your design once — it'll be placed on all ${areas.length} areas.`,
                            { showAreaUpload: { area: areas[0] ?? "front", areaIndex: 0, totalAreas: 1 } } as any
                          )
                        } else {
                          addAssistantMessage(
                            `Got it! Let's upload designs one by one. Starting with **${areas[0]}**:`,
                            { showAreaUpload: { area: areas[0] ?? "front", areaIndex: 0, totalAreas: areas.length } } as any
                          )
                        }
                      }}
                    />
                  )}

                  {/* Per-area design uploader */}
                  {msg.showAreaUpload && (
                    <AreaDesignUploader
                      area={msg.showAreaUpload.area}
                      areaIndex={msg.showAreaUpload.areaIndex}
                      totalAreas={msg.showAreaUpload.totalAreas}
                      vendorId={vendorId}
                      onUploadComplete={async (sessionId, filename, base64) => {
                        const session = productSessionRef.current
                        const area    = msg.showAreaUpload!.area
                        const areas   = session.selectedAreas ?? [area]

                        if (!session.designsByArea) session.designsByArea = {}
                        session.designsByArea[area] = { sessionId, base64, filename }

                        if (!session.designBase64) {
                          session.designBase64    = base64
                          session.designSessionId = sessionId
                        }

                        if (session.sameDesignForAllAreas) {
                          for (const a of areas) {
                            session.designsByArea[a] = { sessionId, base64, filename }
                          }
                          session.pendingAreaUploads = []
                          // All areas ready — generate mockups client-side
                          const success = await generateClientMockups()
                          if (!success && !(session as any)._cylindricalPendingEdit) {
                            // Fallback to Gemini only for non-cylindrical failures
                            sendMessage(`Design ready for all areas. Area: ${session.area ?? "front"}. Ready to generate preview.`)
                          }
                        } else {
                          session.pendingAreaUploads = (session.pendingAreaUploads ?? []).filter(a => a !== area)

                          if (session.pendingAreaUploads.length > 0) {
                            const nextArea = session.pendingAreaUploads[0]
                            const nextIdx  = areas.indexOf(nextArea)
                            addAssistantMessage(
                              `✅ Got the ${area} design! Now upload for **${nextArea}**:`,
                              { showAreaUpload: { area: nextArea, areaIndex: nextIdx, totalAreas: areas.length } } as any
                            )
                          } else {
                            // All per-area uploads done — generate mockups
                            const success = await generateClientMockups()
                            if (!success && !(session as any)._cylindricalPendingEdit) {
                              sendMessage(`All area designs uploaded. Areas: ${areas.join(", ")}. Ready to generate preview.`)
                            }
                          }
                        }
                      }}
                    />
                  )}

                  {/* Edit CTA for cylindrical/pixi products */}
                  {msg.showEditCTA && (
                    <button
                      onClick={() => setEditorOpen(true)}
                      style={{
                        display: "flex", alignItems: "center", gap: "8px",
                        padding: "10px 18px", background: BRAND, color: "#fff",
                        border: "none", borderRadius: "20px", fontWeight: 600,
                        fontSize: "13px", cursor: "pointer", marginTop: "4px",
                        boxShadow: "0 2px 10px rgba(232,98,26,0.35)",
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      ✏️ Edit Design
                    </button>
                  )}

                  {/* Gemini-triggered upload (fallback — should rarely appear with new flow) */}
                  {msg.showUpload && msg.role === "assistant" && (
                    <DesignUploader vendorId={vendorId}
                      onUploadComplete={async (sessionId, filename, base64) => {
                        productSessionRef.current.designSessionId = sessionId
                        productSessionRef.current.designBase64    = base64

                        const session              = productSessionRef.current
                        const areaFromSession      = session.area
                        const areaFromConversation = extractAreaFromMessages(messages)
                        const resolvedArea         = areaFromSession || areaFromConversation

                        if (resolvedArea) {
                          productSessionRef.current.area = resolvedArea
                          // Try client-side generation first
                          const success = await generateClientMockups()
                          if (!success && !(productSessionRef.current as any)._cylindricalPendingEdit) {
                            sendMessage(`Design uploaded for ${resolvedArea}. Ready to generate preview.`)
                          }
                        } else {
                          // Area still unknown — show area picker
                          addAssistantMessage(
                            `Design uploaded! ✅ Where do you want it printed?`,
                            { showAreaPicker: { areas: ["Front", "Back", "Left_sleeves", "Right_sleeves"] } } as any
                          )
                        }
                      }}
                      onSkip={() => sendMessage("I will skip the design for now, just create the product")}
                    />
                  )}

                  

                  {/* Technology picker */}
                  {msg.showTechPicker && (
                    <TechPicker
                      technologies={msg.showTechPicker.technologies}
                      onSelect={(techId, techName) => {
                        productSessionRef.current.technologyId = techId
                        ;(productSessionRef.current as any)._awaitingTechSelection = false
                        console.log('[AIAssistant] Technology selected:', techName, techId)

                        const tech = productSessionRef.current.blankData?.printT?.find(
                          (t: any) => t.id === techId || t.technologyName === techName
                        )
                        const dynamicAreas = (tech?.custAreas ?? [])
                          .map((a: any) => a.areaName)
                          .filter(Boolean)

                        // Get colors and sizes directly from blankData — no need to call Gemini again
                        const blankData = productSessionRef.current.blankData
                        const colors: ColorOption[] = (blankData?.colorOptions ?? []).map((c: any) => ({
                          name: c.colorName,
                          hex:  c.colorHex,
                        }))
                        const sizes: SizeOption[] = (blankData?.sizeOptions ?? []).map((s: any) => ({
                          name: s.sizeName,
                        }))

                        if (colors.length === 1 && sizes.length <= 1) {
                          // Only one color (and at most one size) — nothing to pick, auto-select and move on
                          productSessionRef.current.selectedColors = [{ name: colors[0].name, hex: colors[0].hex }]
                          productSessionRef.current.selectedSizes  = sizes.length === 1 ? [sizes[0].name] : []
                          const dynamicAreas = (tech?.custAreas ?? []).map((a: any) => a.areaName).filter(Boolean)
                          const areasToShow  = dynamicAreas.length > 0 ? dynamicAreas : ["Front"]
                          const label = sizes.length === 1 ? `**${colors[0].name} / ${sizes[0].name}**` : `**${colors[0].name}**`
                          if (areasToShow.length === 1) {
                            productSessionRef.current.area = areasToShow[0].toLowerCase()
                            addAssistantMessage(
                              `Got it! Using **${techName}** with ${label}. Now upload your design for the **${areasToShow[0]}** area:`,
                              { showAreaUpload: { area: areasToShow[0].toLowerCase(), areaIndex: 0, totalAreas: 1 } } as any
                            )
                          } else {
                            addAssistantMessage(
                              `Got it! Using **${techName}** with ${label}. Now, where do you want the design printed?`,
                              { showAreaPicker: { areas: areasToShow } } as any
                            )
                          }
                        } else if (colors.length > 0 && sizes.length > 0) {
                          addAssistantMessage(
                            `Got it! Using **${techName}** for printing. Now pick your colors and sizes.`,
                            { showColorSizePicker: { colors, sizes } }
                          )
                        } else if (colors.length > 0) {
                          addAssistantMessage(
                            `Got it! Using **${techName}** for printing. Now pick your colors.`,
                            { showColorSizePicker: { colors, sizes: [] } }
                          )
                        } else {
                          // Fallback to Gemini if blankData doesn't have colors
                          addAssistantMessage(
                            `Got it! Using **${techName}** for printing. Now pick your colors and sizes.`
                          )
                          sendToBackend([
                            ...messages,
                            { role: 'user' as const, content: `I selected ${techName} technology. Please show all available color and size options.` }
                          ]).then(data => {
                            const extra = data.renderData?.length > 0 ? processRenderData(data.renderData) : {}
                            addAssistantMessage(data.reply, extra)
                          }).catch(() => {})
                        }
                      }}
                    />
                  )}

                  {/* Position picker (rarely shown) */}
                  {msg.showPositionPicker && (
                    <PositionPicker area={msg.showPositionPicker.area}
                      onSelect={async (position) => {
                        productSessionRef.current.position = position
                        const success = await generateClientMockups()
                        if (!success) {
                          sendMessage(`Place the design at ${position}`)
                        }
                      }}
                    />
                  )}

                  {/* Product cards — only show while no product selected yet */}
                  {msg.productCards && msg.productCards.length > 1 && !productSelectedRef.current && !productSessionRef.current?.blankData && (
                    <ProductCardList
                      products={msg.productCards}
                      isLockedByParent={false}
                      onSelect={(index, product) => {
                        productSelectedRef.current = true
                        sendMessageWithCleanHistory(`I want option ${index}: ${product.name}`, product)
                      }}
                    />
                  )}

                  {/* Mockup slider with frontend-controlled title ask */}
                  {msg.mockupSlides && msg.mockupSlides.length > 0 && (
                    <MockupSlider
                      key={`mockup-${i}-${mockupRefreshKey}`}
                      slides={msg.mockupSlides}
                      onApprove={async (approvedSessionId) => {
                        storeApprovedMockup(approvedSessionId)

                        // Canvas layout on approval (in case position picker was skipped)
                        const session = productSessionRef.current
                        if (session.blankData && session.technologyId && session.designBase64
                          && !(session.canvasLayoutSessionIds?.length)) {
                          const token        = localStorage.getItem("vendorToken") ?? ""
                          const areasToLayout = Object.keys(session.designsByArea ?? {}).length > 1
                            ? Object.keys(session.designsByArea ?? {})
                            : [session.area ?? "front"]
                          const ids: string[] = []
                          for (const layoutArea of areasToLayout) {
                            try {
                              const areaDesign   = session.designsByArea?.[layoutArea]?.base64 ?? session.designBase64!
                              const layoutBase64 = await generateJuniCanvasLayout({
                                  blankData:        session.blankData,
                                  technologyId:     session.technologyId!,
                                  selectedColorHex: session.selectedColors[0].hex,
                                  designBase64:     areaDesign,
                                  area:             layoutArea,
                                  designLayout:     (session as any)._lastEditLayout ?? undefined,
                                })
                              if (layoutBase64 && layoutBase64.length > 100) {
                                const layoutUrl = await preUploadMockup(layoutBase64, `layout-${layoutArea}.png`, token)
                                const lr = await fetch(API_URL, {
                                  method:"POST",
                                  headers:{"Content-Type":"application/json", Authorization:`Bearer ${token}`},
                                  credentials:"include",
                                  body: JSON.stringify({ action:"store_mockup", vendorId, mockupUrl: layoutUrl, area: layoutArea, colorName:"canvas-layout", messages:[] }),
                                })
                                if (lr.ok) { const ld = await lr.json(); ids.push(ld.mockupSessionId) }
                              }
                            } catch (err: any) {
                              console.warn(`[JuniLayout] approval fallback failed for ${layoutArea}:`, err.message)
                            }
                          }
                          if (ids.length > 0) productSessionRef.current.canvasLayoutSessionIds = ids
                        }

                        await buildPrintArtworks()

                        // Frontend forces title question — never trust Gemini for this
                        productSessionRef.current._awaitingTitle = true
                        addAssistantMessage(`Looks great! What would you like to name this product? 🏷️`)
                      }}
                      //onRetry={() => sendMessage("Please regenerate the mockup preview.")}
                      onEdit={() => {
                        console.log('[JuniEdit] session at edit click:', {
                          colorsCount: productSessionRef.current.selectedColors?.length,
                          colors: productSessionRef.current.selectedColors,
                          sizes: productSessionRef.current.selectedSizes,
                          area: productSessionRef.current.area,
                          hasBlankData: !!productSessionRef.current.blankData,
                          technologyId: productSessionRef.current.technologyId,
                        })
                        setEditorOpen(true)
                      }}
                    />
                  )}

                  {/* Product created card */}
                  {msg.createdProduct && (
                    <ProductCreatedCard product={msg.createdProduct}
                      onView={() => { window.location.href = msg.createdProduct!.dashboard_url }}
                      onCreateAnother={() => {
                        productSessionRef.current  = { selectedColors:[], selectedSizes:[] }
                        approvedMockupSessionIdRef.current = ""
                        productSelectedRef.current = false
                        sendMessage("I want to create another product")
                      }}
                    />
                  )}

                  {/* Action buttons */}
                  {msg.role==="assistant" && msg.actions && msg.actions.length > 0 && (
                    <div style={{ display:"flex", flexWrap:"wrap", gap:"6px", paddingLeft:"2px" }}>
                      {msg.actions.map((action, ai) => (
                        <a key={ai} href={action.url} className="juni-action-btn"
                          style={{ display:"inline-flex", alignItems:"center", gap:"5px", padding:"6px 12px", background:"#fff", border:"1.5px solid #f0d0c0", borderRadius:"20px", color:BRAND, fontSize:"12.5px", fontWeight:600, textDecoration:"none", boxShadow:"0 1px 4px rgba(232,98,26,0.12)", transition:"all 0.15s ease" }}>
                          {action.icon && <span>{action.icon}</span>}<span>{action.label}</span>
                        </a>
                      ))}
                    </div>
                  )}

                  {(() => {
                    const visibleText = msg.role === "assistant" && (msg as any)._shown != null
                      ? msg.content.slice(0, (msg as any)._shown)
                      : msg.content
                    if (!visibleText || !visibleText.trim()) return null
                    return (
                      <div style={{
                        padding:"10px 14px",
                        borderRadius: msg.role==="user"?"18px 18px 4px 18px":"18px 18px 18px 4px",
                        background: msg.role==="user"?"linear-gradient(135deg,#FF7A35,#E8621A)":"#fff",
                        color: msg.role==="user"?"#fff":"#1a1a1a",
                        fontSize:"13.5px", lineHeight:"1.6",
                        boxShadow: msg.role==="user"?"0 2px 12px rgba(232,98,26,0.3)":"0 1px 4px rgba(0,0,0,0.08)",
                        border: msg.role==="assistant"?"1px solid #f0f0f0":"none",
                      }}>
                        {renderMarkdown(visibleText, msg.role === "user")}
                      </div>
                    )
                  })()}

                  {/* Suggestion chips */}
                  {msg.role==="assistant" && i===messages.length-1
                    && msg.suggestions && msg.suggestions.length>0
                    && !loading && ticketState==="idle"
                    && !msg.showColorPicker && !msg.showSizePicker && !msg.showColorSizePicker
                    && !msg.showAreaPicker && !msg.showPositionPicker && !msg.showUpload
                    && !(productSessionRef.current as any)._awaitingTitle && (
                    <div style={{ display:"flex", flexWrap:"wrap", gap:"5px", paddingLeft:"2px", marginTop:"2px" }}>
                      {msg.suggestions.map((s,si) => (
                        <button key={si} onClick={() => sendMessage(s)} className="juni-suggest-btn"
                          style={{ padding:"5px 11px", background:"#fafafa", border:"1px solid #e8e8e8", borderRadius:"16px", color:"#666", fontSize:"12px", cursor:"pointer", transition:"all 0.15s ease", fontFamily:"inherit" }}>{s}</button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {ticketState==="confirm" && !loading && (
              <div style={{ display:"flex", gap:"8px", paddingLeft:"36px" }}>
                <button onMouseDown={() => sendMessage("yes")}
                  style={{ padding:"8px 16px", background:`linear-gradient(135deg,#FF7A35,${BRAND})`, color:"#fff", border:"none", borderRadius:"20px", cursor:"pointer", fontSize:"13px", fontWeight:600 }}>✅ Yes, raise a ticket</button>
                <button onMouseDown={() => sendMessage("no")}
                  style={{ padding:"8px 16px", background:"#f0f0f0", color:"#555", border:"none", borderRadius:"20px", cursor:"pointer", fontSize:"13px", fontWeight:600 }}>✕ No thanks</button>
              </div>
            )}

            {loading && <TypingIndicator toolName={activeTool} />}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div style={{ padding:"10px 12px", borderTop:"1px solid #efefef", display:"flex", gap:"8px", flexShrink:0, background:"#fff" }}>
            <input ref={inputRef} value={input} onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key==="Enter" && !e.shiftKey) { e.preventDefault(); sendMessage() } }}
              placeholder={getPlaceholder()}
              style={{ flex:1, padding:"10px 14px", borderRadius:"22px", border:"1.5px solid #e8e8e8", fontSize:"13.5px", outline:"none", background:"#fafafa", color:"#1a1a1a", fontFamily:"inherit" }}
              onFocus={e => e.currentTarget.style.borderColor=BRAND}
              onBlur={e  => e.currentTarget.style.borderColor="#e8e8e8"}
            />
            <button className="juni-send" onClick={() => sendMessage()} disabled={loading || !input.trim()}
              style={{ background: loading||!input.trim()?"#e0e0e0":`linear-gradient(135deg,#FF7A35,${BRAND})`, color:"#fff", border:"none", borderRadius:"50%", width:"38px", height:"38px", cursor: loading||!input.trim()?"not-allowed":"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, boxShadow: loading||!input.trim()?"none":"0 2px 10px rgba(232,98,26,0.35)", transition:"all 0.15s ease" }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
            </button>
          </div>
          <div style={{ padding:"5px 12px 8px", textAlign:"center", fontSize:"10.5px", color:"#ccc", background:"#fff", flexShrink:0 }}>Powered by JUNOONI</div>
        </div>
      )}

      {/* JUNI Canvas Edit Modal */}
      <JuniCanvasEditModal
        open={editorOpen}
        blankData={productSessionRef.current.blankData as PayloadProductData ?? null}
        session={productSessionRef.current}
        lastEditLayout={(productSessionRef.current as any)._lastEditLayout ?? undefined}
        onClose={() => setEditorOpen(false)}
        onSave={async (result) => {
          console.log('[JUNI onSave] result.designBase64 length:', result.designBase64?.length)
          console.log('[JUNI onSave] current session.designBase64 length:', productSessionRef.current.designBase64?.length)
        setEditorOpen(false)
          productSessionRef.current.designBase64 = result.designBase64
          productSessionRef.current.area         = result.area

          // Save last edited layout so reopening Edit restores same position
          if (result.designLayout) {
            ;(productSessionRef.current as any)._lastEditLayout = result.designLayout
            console.log('[JuniLayout] Saved _lastEditLayout:', result.designLayout)
          }

          // Save ground-truth design dimensions from captureCanvasImageForArea
          // (same values shown in the blue badge on the canvas layout image)
          if (result.designInchWidth && result.designInchWidth > 0) {
            ;(productSessionRef.current as any).designInchWidth  = result.designInchWidth
            ;(productSessionRef.current as any).designInchHeight = result.designInchHeight
            console.log(`[JuniLayout] Saved design dimensions: ${result.designInchWidth}" × ${result.designInchHeight}"`)
          }

        if (result.designsByArea && Object.keys(result.designsByArea).length > 0) {
          productSessionRef.current.designsByArea = Object.fromEntries(
            Object.entries(result.designsByArea)
              .filter(([, d]) => d.base64 && d.base64.length > 100)  // skip empty/deleted areas
              .map(([area, d]) => [
                area,
                {
                  sessionId:       '',
                  base64:          d.base64,
                  filename:        d.filename,
                  layout:          (d as any).layout,
                  artworkBase64:   (d as any).artworkBase64   ?? d.base64,
                  artworkFilename: (d as any).artworkFilename ?? d.filename,
                }
              ])
          )
        }

        if (result.selectedColors?.length) {
          productSessionRef.current.selectedColors = result.selectedColors.map(c => ({
            name: c.name, hex: c.value,
          }))
        }

        if (result.selectedSizes?.length) {
          productSessionRef.current.selectedSizes = result.selectedSizes
        }

        // Increment refresh key to force MockupSlider remount
        setMockupRefreshKey(prev => prev + 1)

        // Clear old mockup slides
        setMessages(prev => prev.map(msg => ({
          ...msg,
          mockupSlides:  undefined,
          mockupPreview: undefined,
        })))

        const token = localStorage.getItem('vendorToken') ?? ''

        if (result.preGeneratedMockups?.length) {
          // ── Use the mockups already generated inside the canvas editor ──────
          // These are EXACTLY what the creator saw in Preview — no regeneration needed
          setLoading(true)
          setActiveTool('generate_inline_mockup')
          addAssistantMessage('Design updated! Saving your preview... ✨')

          await new Promise(resolve => setTimeout(resolve, 150))

          const slides: MockupSlide[] = []

          // Carry the computed pricing through — same as generateClientMockups() does.
          // Without this, calculatedPrice/priceBreakdown stay unset and the backend
          // falls back to a default cost price instead of the real computed one.
          const firstPricing = result.preGeneratedMockups.find(m => m.pricing)?.pricing
          if (firstPricing) {
            productSessionRef.current.calculatedPrice = firstPricing.suggestedSellingPrice
            productSessionRef.current.priceBreakdown  = firstPricing
          }

          console.log('[JUNI onSave] preGeneratedMockups:', {
            count: result.preGeneratedMockups?.length,
            firstBase64Length: result.preGeneratedMockups?.[0]?.base64?.length,
            firstColorName: result.preGeneratedMockups?.[0]?.colorName,
          })

          for (const mockup of result.preGeneratedMockups) {
            if (!mockup.base64) continue

            // Push immediately — MockupSlider uses slide.base64 directly,
            // so the preview shows without waiting for the backend at all.
            const tempId = `preview-${Date.now()}-${mockup.colorName}`
            // Convert to Blob URL — keeps React state small (avoids 500KB string in state)
            let displaySrc = mockup.base64
            try {
              const raw = mockup.base64.includes(',') ? mockup.base64.split(',')[1] : mockup.base64
              const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0))
              displaySrc = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }))
            } catch { /* keep raw base64 as fallback */ }
            slides.push({
              sessionId: tempId,
              base64:    displaySrc,
              colorHex:  mockup.colorHex,
              colorName: mockup.colorName,
              area:      (mockup as any).area ?? result.area ?? 'front',
            })

            // Fire-and-forget: store in backend for later publishing (don't await)
            const slideIndex = slides.length - 1
            preUploadMockup(mockup.base64, `mockup-${mockup.colorName}.png`, token)
              .then(mockupUrl => fetch(API_URL, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                credentials: 'include',
                body: JSON.stringify({
                  action:    'store_mockup',
                  vendorId,
                  mockupUrl,
                  area:      (mockup as any).area ?? result.area ?? 'front',
                  colorName: mockup.colorName,
                  clearOld:  slideIndex === 0,
                  messages:  [],
                }),
              }))
              .then(r => r.ok ? r.json() : null)
              .then(data => {
                if (data?.mockupSessionId) {
                  slides[slideIndex].sessionId = data.mockupSessionId
                  if (slideIndex === 0) approvedMockupSessionIdRef.current = data.mockupSessionId
                  console.log('[JUNI Edit] stored session (bg):', data.mockupSessionId)
                }
              })
              .catch(() => {})
          }

        console.log('[JUNI Edit] Final slides array:', slides.length, slides.map(s => s.colorName))

                if (slides.length > 0) {
          console.log('[JUNI Edit] About to show slides in chat:', slides.length)
          approvedMockupSessionIdRef.current = slides[0].sessionId ?? ''

          // Store canvas layouts in background — don't await (layout base64 can be large)
          if (result.canvasLayoutsByArea && Object.keys(result.canvasLayoutsByArea).length > 0) {
            const layoutEntries = Object.entries(result.canvasLayoutsByArea)
            const layoutIds: string[] = new Array(layoutEntries.length).fill('')
            layoutEntries.forEach(([area, layoutBase64], i) => {
               preUploadMockup(layoutBase64 as string, `layout-${area}.png`, token)
                .then(layoutUrl => fetch(API_URL, {
                  method:  'POST',
                  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                  credentials: 'include',
                  body: JSON.stringify({
                    action:    'store_mockup',
                    vendorId,
                    mockupUrl: layoutUrl,
                    area,
                    colorName: 'canvas-layout',
                    messages:  [],
                  }),
                }))
                .then(r => r.ok ? r.json() : null)
                .then(data => {
                  if (data?.mockupSessionId) {
                    layoutIds[i] = data.mockupSessionId
                    console.log(`[JuniLayout] ✅ stored (bg): ${data.mockupSessionId} area=${area}`)
                    const filled = layoutIds.filter(Boolean)
                    if (filled.length === layoutEntries.length) {
                      productSessionRef.current.canvasLayoutSessionIds = filled
                    }
                  }
                })
                .catch(() => {})
            })
          }

          addAssistantMessage(
            `Here's your updated preview! ${slides.length > 1 ? `Swipe to see all ${slides.length} variants 👆` : ''}\n\nDoes this look good?`,
            { mockupSlides: slides }
          )
        } else {
          console.error('[JUNI Edit] NO slides to show — falling back to regeneration')
          const success = await generateClientMockups()
          if (!success) addAssistantMessage('Preview updated! Tap "Looks good!" to continue.')
        }

          setLoading(false)
          setActiveTool(undefined)

        } else {
          // ── Fallback: regenerate if no pre-generated mockups ─────────────────
          // Upload new design first
          try {
            try {
              // Convert base64 → Blob for multipart upload (no base64 in JSON body)
              const raw   = result.designBase64.includes(',') ? result.designBase64.split(',')[1] : result.designBase64
              const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0))
              const blob  = new Blob([bytes], { type: 'image/png' })

              const editFormData = new FormData()
              editFormData.append('files', blob, 'juni-edited-design.png')
              const preUploadRes = await fetch(UPLOAD_URL, {
                method:      'POST',
                headers:     { Authorization: `Bearer ${token}` },
                credentials: 'include',
                body:        editFormData,
              })
              if (preUploadRes.ok) {
                const preUploadData = await preUploadRes.json()
                const editFileUrl   = preUploadData.files?.[0]?.url as string
                if (editFileUrl) {
                  const uploadRes = await fetch(API_URL, {
                    method:      'POST',
                    headers:     { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                    credentials: 'include',
                    body: JSON.stringify({
                      action:   'upload_design',
                      vendorId,
                      fileUrl:  editFileUrl,          // ← URL only
                      filename: 'juni-edited-design.png',
                      mimeType: 'image/png',
                      messages: [],
                    }),
                  })
                  if (uploadRes.ok) {
                    const uploadData = await uploadRes.json()
                    productSessionRef.current.designSessionId = uploadData.sessionId
                  }
                }
              }
            } catch (err) {
              console.error('[JUNI Edit] Pre-upload failed:', err)
            }
          } catch (err) {
            console.error('[JUNI Edit] Upload failed:', err)
          }

          setLoading(true)
          setActiveTool('generate_inline_mockup')
          addAssistantMessage('Design updated! Regenerating your preview... ✨')

          await new Promise(resolve => setTimeout(resolve, 150))

          const success = await generateClientMockups()
          if (!success) addAssistantMessage('Could not regenerate preview. Please retry.')
        }
      }}
      />
      
    </>
  )
}