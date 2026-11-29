// ─── JuniMockupBridge.ts ──────────────────────────────────────────────────────
// Bridges JUNI AI chat to the Canvas designer's existing functions.
// Three responsibilities:
//   1. buildDesignElementFromBase64() — same image processing as useDesignElements.ts addImageToCanvas()
//   2. calculateJuniPricing()         — exact same pricing as usePricing.ts calculateTotalPricing()
//   3. generateJuniMockup()           — calls renderMockupDirectly() from MockupGeneratorClass.ts
//
// ALL logic is ported directly from existing hooks — zero new logic.
// ─────────────────────────────────────────────────────────────────────────────

import { renderMockupDirectly, EnhancedMockupGenerator } from './MockupGeneratorClass'
import type { DesignElement, TotalPricingBreakdown, AreaPricingInfo } from './types'
import { optimizeImage, cropTransparentPixels } from './utils'
import { captureCanvasImageForArea } from './canvas-export-utils'

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 1: Data helpers (same as Canvas.tsx getCanvasConfig / getPrintableAreaFromPhoto)
// ─────────────────────────────────────────────────────────────────────────────

function buildCanvasConfig(custArea: any) {
  const dims = custArea?.canvasDim
  return {
    width:           dims?.canvasPixWid    ?? 800,
    height:          dims?.canvasPixHeight ?? 800,
    realWorldWidth:  dims?.widthInch       ?? 8,
    realWorldHeight: dims?.heightInch      ?? 8,
  }
}

function buildPrintableArea(
  custArea: any,
  canvasConfig: ReturnType<typeof buildCanvasConfig>
) {
  const fallback = { x: 0, y: 0, width: canvasConfig.width, height: canvasConfig.height }
  const photos: any[] = custArea?.designCanvasPhotos ?? []
  if (!photos.length) return fallback

  const photo = photos.find((p: any) =>
    ['#ffffff', 'white'].includes(p?.photoColor?.toLowerCase() ?? '')
  ) ?? photos[0]

  if (!photo?.printAreaCoord) return fallback
  const coord = photo.printAreaCoord
  const isNorm = coord.x <= 1 && coord.y <= 1 && coord.width <= 1 && coord.height <= 1

  return {
    x:      (isNorm ? coord.x      : coord.x / canvasConfig.width)  * canvasConfig.width,
    y:      (isNorm ? coord.y      : coord.y / canvasConfig.height) * canvasConfig.height,
    width:  (isNorm ? coord.width  : coord.width)  * canvasConfig.width,
    height: (isNorm ? coord.height : coord.height) * canvasConfig.height,
  }
}

function findMockupPhoto(mockupPhotos: any[], areaName: string, colorHex: string): any | null {
  const colorLower = colorHex.toLowerCase()
  const areaNorm   = areaName.toLowerCase().replace(/_/g, '').replace(/-/g, '')

  const matchesArea = (p: any) => {
    const va = (p.viewAngle ?? '').toLowerCase().replace(/_/g, '').replace(/-/g, '')
    const an = (p.area?.[0]?.areaName ?? '').toLowerCase().replace(/_/g, '').replace(/-/g, '')
    const exactOrBounded = (a: string, b: string) => {
      if (a === b) return true
      if (a.startsWith(b) && (a.length === b.length || !/[a-z]/.test(a[b.length]))) return true
      if (b.startsWith(a) && (b.length === a.length || !/[a-z]/.test(b[a.length]))) return true
      return false
    }
    return exactOrBounded(va, areaNorm) || exactOrBounded(an, areaNorm)
  }

  const pool = mockupPhotos.filter(matchesArea)
  const src  = pool.length > 0 ? pool : mockupPhotos

  return (
    src.find((p: any) => p.photoColor?.toLowerCase() === colorLower) ??
    src.find((p: any) => p.photoColor === '#00000000' || !p.photoColor) ??
    src[0] ?? null
  )
}

function getCustArea(tech: any, areaName: string): any | null {
  const norm = areaName.toLowerCase().replace(/_/g, '').replace(/-/g, '')
  return tech?.custAreas?.find((a: any) => {
    const cn = (a.areaName ?? '').toLowerCase().replace(/_/g, '').replace(/-/g, '')
    return cn === norm || cn.startsWith(norm) || norm.startsWith(cn)
  }) ?? tech?.custAreas?.[0] ?? null
}

function getAllConfigs(tech: any) {
  const canvasConfigs:  Record<string, any> = {}
  const printableAreas: Record<string, any> = {}
  ;(tech?.custAreas ?? []).forEach((ca: any) => {
    const key = (ca.areaName ?? '').toLowerCase().trim()
    if (!key) return
    const cfg = buildCanvasConfig(ca)
    canvasConfigs[key]  = cfg
    printableAreas[key] = buildPrintableArea(ca, cfg)
  })
  return { canvasConfigs, printableAreas }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 2: Design element creation
// Ported directly from useDesignElements.ts → addImageToCanvas()
// Same pipeline: load → optimize if large → crop transparent pixels → center in printable area
//
// Optional designLayout: when provided (from canvas editor edits), overrides
// the default centering so the element appears at the creator's chosen position/size.
// ─────────────────────────────────────────────────────────────────────────────

interface DesignLayout {
  x:         number
  y:         number
  width:     number
  height:    number
  rotation?: number
  opacity?:  number
}

async function buildDesignElementFromBase64(
  designBase64: string,
  printableArea: { x: number; y: number; width: number; height: number },
  designLayout?: DesignLayout  // optional: from canvas editor to preserve edits
): Promise<DesignElement> {
  // Load image (same as useDesignElements img.onload)
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.crossOrigin = 'anonymous'
    i.onload  = () => resolve(i)
    i.onerror = () => reject(new Error('Failed to load design image'))
    i.src = designBase64
  })

  let finalImage  = img
  let finalBase64 = designBase64

  // Optimize if large (same threshold as useDesignElements: 2_000_000 pixels)
  const imageSize = (img.naturalWidth || img.width) * (img.naturalHeight || img.height)
  if (imageSize > 2_000_000) {
    try {
      const result = await Promise.race([
        optimizeImage(img, 1500, 0.85),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timeout')), 12000)),
      ])
      finalImage  = result.optimizedImage
      finalBase64 = result.optimizedBase64
    } catch { /* keep original */ }
  }

  // Crop transparent pixels (same as useDesignElements: only if reduction > 5%)
  try {
    const cropResult = cropTransparentPixels(finalImage)
    const origArea   = (finalImage.naturalWidth || finalImage.width) * (finalImage.naturalHeight || finalImage.height)
    const reduction  = 1 - (cropResult.bounds.width * cropResult.bounds.height) / origArea
    if (reduction > 0.05) {
      const croppedImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const ci = new Image()
        ci.onload  = () => resolve(ci)
        ci.onerror = () => reject(new Error('Crop failed'))
        ci.src = cropResult.croppedBase64
      })
      finalImage  = croppedImg
      finalBase64 = cropResult.croppedBase64
    }
  } catch { /* keep original */ }

  let elX: number, elY: number, elW: number, elH: number, elRotation: number, elOpacity: number

  if (designLayout) {
    // Use exact position/size from canvas editor — preserves creator's edits
    elX        = designLayout.x
    elY        = designLayout.y
    elW        = designLayout.width
    elH        = designLayout.height
    elRotation = designLayout.rotation ?? 0
    elOpacity  = designLayout.opacity  ?? 1
  } else {
    // Default: fit within 80% of printable area preserving aspect ratio
    // (same as useDesignElements: maxWidth = printableArea.width * 0.8)
    const aspectRatio = (finalImage.naturalWidth || finalImage.width) / (finalImage.naturalHeight || finalImage.height)
    const maxWidth    = printableArea.width  * 0.8
    const maxHeight   = printableArea.height * 0.8
    elW = maxWidth; elH = maxWidth / aspectRatio
    if (elH > maxHeight) { elH = maxHeight; elW = maxHeight * aspectRatio }
    // Center in printable area (same as useDesignElements)
    elX        = printableArea.x + (printableArea.width  - elW) / 2
    elY        = printableArea.y + (printableArea.height - elH) / 2
    elRotation = 0
    elOpacity  = 1
  }

  return {
    id:       `juni-${Date.now()}-${Math.random()}`,
    type:     'image',
    x: elX, y: elY, width: elW, height: elH,
    rotation: elRotation, scaleX: 1, scaleY: 1,
    draggable: false, selected: false, zIndex: 1,
    image:     finalImage,
    imageName: 'JUNI Design',
    imageBase64: finalBase64,
    src: finalBase64,
    originalImageWidth:  finalImage.naturalWidth  || finalImage.width,
    originalImageHeight: finalImage.naturalHeight || finalImage.height,
    opacity: elOpacity, visible: true, locked: false,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 3: Pricing calculation
// Ported directly from usePricing.ts → calculateTotalPricing()
// Every field reads from the same PayloadCMS blank data fields.
// ─────────────────────────────────────────────────────────────────────────────

export interface JuniPricingResult {
  basePrintingCost: number
  blankProductCost: number
  printingGSTAmount: number
  productGSTAmount: number
  setupFee: number
  technologyFee: number
  shippingCharges: number
  finalPrice: number
  suggestedSellingPrice: number
  breakdown: TotalPricingBreakdown
}

export function calculateJuniPricing(
  blankData:     any,
  tech:          any,
  designElement: DesignElement,
  area:          string,
  colorHex:      string,
): JuniPricingResult {
  const custArea      = getCustArea(tech, area)
  const canvasConfig  = buildCanvasConfig(custArea)
  const printableArea = buildPrintableArea(custArea, canvasConfig)

  const minimumPrice = parseFloat(custArea?.['Minimum printing price'] ?? '0')
  const pricePerSqIn = parseFloat(custArea?.['Per sq inch printing price'] ?? '0')
  const isFixedPrice = !!(minimumPrice && !pricePerSqIn)

  const el = designElement
  const ew = el.width  * (el.scaleX || 1)
  const eh = el.height * (el.scaleY || 1)

  let minX = el.x, minY = el.y, maxX = el.x + ew, maxY = el.y + eh
  minX = Math.max(minX, printableArea.x)
  minY = Math.max(minY, printableArea.y)
  maxX = Math.min(maxX, printableArea.x + printableArea.width)
  maxY = Math.min(maxY, printableArea.y + printableArea.height)

  let basePrintingCost = 0
  if (minX < maxX && minY < maxY) {
    const avgPPI = (
      (printableArea.width  / canvasConfig.realWorldWidth) +
      (printableArea.height / canvasConfig.realWorldHeight)
    ) / 2
    const consumedW     = Math.min((maxX - minX) / avgPPI, canvasConfig.realWorldWidth)
    const consumedH     = Math.min((maxY - minY) / avgPPI, canvasConfig.realWorldHeight)
    const consumedSqIn  = consumedW * consumedH
    basePrintingCost    = isFixedPrice
      ? minimumPrice
      : Math.max(minimumPrice, consumedSqIn * pricePerSqIn)
  }

  const blankProductCost   = blankData?.cost ?? 0
  const additionalCosts    = blankData?.additionalCosts ?? {}
  const setupFee           = parseFloat(additionalCosts.setupFee      ?? '0')
  const technologyFee      = parseFloat(additionalCosts.rushSurcharge ?? '0')
  const printingGSTPercent = parseFloat(additionalCosts.printingGST   ?? '0')
  const productGSTPercent  = parseFloat(blankData?.['GST Cost']       ?? '0')
  const shippingCharges    = parseFloat(blankData?.shippingInfo?.shippingCharges ?? '0')

  const printingGSTAmount = printingGSTPercent > 0 ? basePrintingCost * printingGSTPercent / 100 : 0
  const productGSTAmount  = productGSTPercent  > 0 ? blankProductCost * productGSTPercent  / 100 : 0

  const finalPrice = Number((
    basePrintingCost + printingGSTAmount +
    blankProductCost + productGSTAmount  +
    setupFee + technologyFee + shippingCharges
  ).toFixed(2))

  const suggestedSellingPrice = Math.ceil(finalPrice * 2.2 / 10) * 10

  const areaKey  = area.toLowerCase()
  // Calculate actual consumed dimensions in inches
  // Same logic as usePricing.ts — clamp element to printable area then convert to inches
  const avgPPI      = ((printableArea.width / canvasConfig.realWorldWidth) +
                       (printableArea.height / canvasConfig.realWorldHeight)) / 2
  const clampedMinX = Math.max(el.x, printableArea.x)
  const clampedMinY = Math.max(el.y, printableArea.y)
  const clampedMaxX = Math.min(el.x + el.width  * (el.scaleX || 1), printableArea.x + printableArea.width)
  const clampedMaxY = Math.min(el.y + el.height * (el.scaleY || 1), printableArea.y + printableArea.height)
  const consumedPxW = Math.max(0, clampedMaxX - clampedMinX)
  const consumedPxH = Math.max(0, clampedMaxY - clampedMinY)
  const consumedInW = Number((consumedPxW / avgPPI).toFixed(2))
  const consumedInH = Number((consumedPxH / avgPPI).toFixed(2))

  const areaInfo: AreaPricingInfo = {
    areaId: areaKey,
    areaName: custArea?.areaName ?? area,
    minimumPrice, pricePerSquareInch: pricePerSqIn,
    designAreaSquareInches: canvasConfig.realWorldWidth * canvasConfig.realWorldHeight,
    currentImageArea: consumedPxW * consumedPxH, calculatedPrice: basePrintingCost, finalPrice: basePrintingCost,
    consumedWidth: consumedInW, consumedHeight: consumedInH, elements: [],
  }

  const breakdown: TotalPricingBreakdown = {
    areas: { [areaKey]: areaInfo },
    calculation: {
      subtotal: basePrintingCost, setupFee, technologyFee,
      printingGSTAmount: Number(printingGSTAmount.toFixed(2)),
      productGSTAmount:  Number(productGSTAmount.toFixed(2)),
      shippingCharges:   Number(shippingCharges.toFixed(2)),
      totalBeforeMarkup: finalPrice, markup: 0,
      finalTotal: finalPrice,
    },
    technology: tech?.technologyName ?? '',
    totalElements: 1,
    totalDesignArea: canvasConfig.realWorldWidth * canvasConfig.realWorldHeight,
    priceBreakdown: {
      basePrintingCost: Number(basePrintingCost.toFixed(2)),
      blankProductCost: Number(blankProductCost.toFixed(2)),
      printingGSTAmount: Number(printingGSTAmount.toFixed(2)),
      productGSTAmount:  Number(productGSTAmount.toFixed(2)),
      setupFees: setupFee, additionalCosts: technologyFee,
      shippingCharges: Number(shippingCharges.toFixed(2)),
      markup: 0, finalPrice,
    },
  }

  return {
    basePrintingCost: Number(basePrintingCost.toFixed(2)),
    blankProductCost: Number(blankProductCost.toFixed(2)),
    printingGSTAmount: Number(printingGSTAmount.toFixed(2)),
    productGSTAmount:  Number(productGSTAmount.toFixed(2)),
    setupFee, technologyFee,
    shippingCharges: Number(shippingCharges.toFixed(2)),
    finalPrice, suggestedSellingPrice,
    breakdown,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 4: Mockup generation
// Calls renderMockupDirectly() — same function Canvas.tsx uses for store import
// Optional designLayout: when provided, places design at creator's edited position
// ─────────────────────────────────────────────────────────────────────────────

export interface JuniMockupOptions {
  blankData:         any
  technologyId:      string
  selectedColorHex:  string
  designBase64:      string
  area:              string
  position:          string
  targetResolution?: number
  designLayout?:     DesignLayout
}

export interface JuniMockupResult {
  base64:   string
  pricing:  JuniPricingResult
  element:  DesignElement
}

export async function generateJuniMockup(opts: JuniMockupOptions): Promise<JuniMockupResult> {
  const { blankData, technologyId, selectedColorHex, designBase64, area, targetResolution = 1000, designLayout } = opts

  const tech = blankData?.printT?.find((t: any) =>
    t.id === technologyId || t.technologyName === technologyId
  ) ?? blankData?.printT?.[0]
  if (!tech) throw new Error(`Technology "${technologyId}" not found`)

  const custArea = getCustArea(tech, area)
  if (!custArea) throw new Error(`Area "${area}" not found in custAreas`)

  const canvasConfig  = buildCanvasConfig(custArea)
  const printableArea = buildPrintableArea(custArea, canvasConfig)

  const mockupPhoto = findMockupPhoto(tech.mockupPhotos ?? [], area, selectedColorHex)
  if (!mockupPhoto?.photo?.url && typeof mockupPhoto?.photo !== 'object') {
    throw new Error(`No mockup photo URL for area "${area}". Ensure blank fetched with depth=2.`)
  }

  const designElement = await buildDesignElementFromBase64(designBase64, printableArea, designLayout)

  const { canvasConfigs, printableAreas } = getAllConfigs(tech)

  const areaKey = area.toLowerCase().trim()
  const designElements: Record<string, DesignElement[]> = { [areaKey]: [designElement] }
  // EnhancedMockupGenerator keys design elements by the mockup photo's exact area name
  // (e.g. 'Front' not 'front'). Add both variants so the renderer always finds the design.
  const photoAreaName = mockupPhoto?.area?.[0]?.areaName
  if (photoAreaName) {
    designElements[photoAreaName] = [designElement]
    designElements[photoAreaName.toLowerCase().trim()] = [designElement]
  }

  // Use EnhancedMockupGenerator for pixi/cylindrical products (mugs, bottles, tumblers)
    // renderMockupDirectly handles alpha masks (mug shape) + design compositing correctly.
  // The pixi/displacement path (EnhancedMockupGenerator) adds cylindrical warping but
  // has an internal issue preventing design rendering in JUNI's context.
  // For JUNI chat previews, flat composite with alpha mask is correct and sufficient.
  // REVERT — replace the entire isCylindrical block back to this:
  const base64 = await renderMockupDirectly(
    mockupPhoto, designElements, canvasConfigs, printableAreas, selectedColorHex, targetResolution
  )

  const pricing = calculateJuniPricing(blankData, tech, designElement, area, selectedColorHex)

  return { base64, pricing, element: designElement }
}
// ─────────────────────────────────────────────────────────────────────────────
// SECTION 5: Generate all color variants (for MockupSlider)
// ─────────────────────────────────────────────────────────────────────────────

export async function generateJuniMockupsAllColors(opts: {
  blankData:         any
  technologyId:      string
  selectedColors:    Array<{ name: string; hex: string }>
  designBase64:      string
  area:              string
  position:          string
  targetResolution?: number
  onProgress?:       (done: number, total: number, colorName: string) => void
  designLayout?:     DesignLayout  // optional: from canvas editor edits
}): Promise<Array<{ colorName: string; colorHex: string; base64: string; pricing: JuniPricingResult }>> {
  const results: Array<{ colorName: string; colorHex: string; base64: string; pricing: JuniPricingResult }> = []

  for (let i = 0; i < opts.selectedColors.length; i++) {
    const color = opts.selectedColors[i]
    opts.onProgress?.(i, opts.selectedColors.length, color.name)

    try {
      const result = await generateJuniMockup({
        blankData:        opts.blankData,
        technologyId:     opts.technologyId,
        selectedColorHex: color.hex,
        designBase64:     opts.designBase64,
        area:             opts.area,
        position:         opts.position,
        targetResolution: opts.targetResolution ?? 1000,
        designLayout:     opts.designLayout,
      })
      results.push({ colorName: color.name, colorHex: color.hex, base64: result.base64, pricing: result.pricing })
    } catch (err: any) {
      console.error(`[JuniMockupBridge] Failed for ${color.name}:`, err.message)
    }
  }

  opts.onProgress?.(opts.selectedColors.length, opts.selectedColors.length, 'done')
  return results
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 7: Generate mockups for multiple areas with per-area designs
// Used when creator uploads different designs for front/back/sleeves
// ─────────────────────────────────────────────────────────────────────────────

export interface AreaDesignMap {
  [area: string]: {
    sessionId: string
    base64:    string
    filename:  string
    elements?: DesignLayout[]  // optional: per-area layout from canvas editor
  }
}

export async function generateJuniMockupsAllAreasAllColors(opts: {
  blankData:           any
  technologyId:        string
  selectedColors:      Array<{ name: string; hex: string }>
  designsByArea:       AreaDesignMap
  defaultDesignBase64: string
  targetResolution?:   number
  onProgress?:         (done: number, total: number, label: string) => void
}): Promise<Array<{ colorName: string; colorHex: string; area: string; base64: string; pricing?: JuniPricingResult }>> {
  const results: Array<{ colorName: string; colorHex: string; area: string; base64: string; pricing?: JuniPricingResult }> = []
  const areas = Object.keys(opts.designsByArea)
  const total = areas.length * opts.selectedColors.length
  let   done  = 0

  for (const area of areas) {
    const areaData   = opts.designsByArea[area]
    const areaDesign = areaData?.base64 ?? opts.defaultDesignBase64
    // Use first element's layout if provided
    const areaLayout = areaData?.elements?.[0]

    for (const color of opts.selectedColors) {
      opts.onProgress?.(done, total, `${color.name} / ${area}`)
      try {
        const result = await generateJuniMockup({
          blankData:        opts.blankData,
          technologyId:     opts.technologyId,
          selectedColorHex: color.hex,
          designBase64:     areaDesign,
          area,
          position:         'center',
          targetResolution: opts.targetResolution ?? 1000,
          designLayout:     areaLayout,
        })
        results.push({ colorName: color.name, colorHex: color.hex, area, base64: result.base64, pricing: result.pricing })
      } catch (err: any) {
        console.error(`[JuniMockupBridge] Failed for ${color.name}/${area}:`, err.message)
      }
      done++
    }
  }

  opts.onProgress?.(total, total, 'done')
  return results
}

export async function generateJuniMockupsCombined(opts: {
  blankData:           any
  technologyId:        string
  selectedColors:      Array<{ name: string; hex: string }>
  designsByArea:       AreaDesignMap
  defaultDesignBase64: string
  targetResolution?:   number
  onProgress?:         (done: number, total: number, label: string) => void
}): Promise<Array<{ colorName: string; colorHex: string; base64: string }>> {
  const results: Array<{ colorName: string; colorHex: string; base64: string }> = []

  const tech = opts.blankData?.printT?.find((t: any) =>
    t.id === opts.technologyId || t.technologyName === opts.technologyId
  ) ?? opts.blankData?.printT?.[0]
  if (!tech) return results

  const { canvasConfigs, printableAreas } = getAllConfigs(tech)
  const areas = Object.keys(opts.designsByArea)

  for (let i = 0; i < opts.selectedColors.length; i++) {
    const color = opts.selectedColors[i]
    opts.onProgress?.(i, opts.selectedColors.length, color.name)

    try {
      // Build design elements for ALL areas combined
      const allDesignElements: Record<string, DesignElement[]> = {}

      for (const area of areas) {
        const areaData   = opts.designsByArea[area]
        const areaDesign = areaData?.base64 ?? opts.defaultDesignBase64
        const areaLayout = areaData?.elements?.[0]
        const areaKey    = area.toLowerCase().trim()
        const custArea   = getCustArea(tech, area)
        if (!custArea) continue
        const canvasConfig  = buildCanvasConfig(custArea)
        const printableArea = buildPrintableArea(custArea, canvasConfig)
        const element = await buildDesignElementFromBase64(areaDesign, printableArea, areaLayout)
        allDesignElements[areaKey] = [element]
      }

      // Use front/first area's mockup photo (it shows full garment)
      const primaryArea = areas[0]
      const mockupPhoto = findMockupPhoto(tech.mockupPhotos ?? [], primaryArea, color.hex)
      if (!mockupPhoto) continue

      // Only combine if all areas share the same mockup photo (e.g. front + left_pocket)
      // Areas like "back" need their own separate photo — don't combine those
      // Areas that are visible on the front-view photo — combine these
      const frontViewAreas = ['front', 'leftpocket', 'rightpocket', 'leftchest', 'rightchest', 'chest', 'pocket']
      const allFrontFacing = areas.every(area =>
        frontViewAreas.includes(area.toLowerCase().replace(/[_\-\s]/g, ''))
      )
      if (!allFrontFacing) {
        // Fall back to separate mockups per area
        for (const area of areas) {
          const areaData   = opts.designsByArea[area]
          const areaDesign = areaData?.base64 ?? opts.defaultDesignBase64
          const areaLayout = areaData?.elements?.[0]
          try {
            const result = await generateJuniMockup({
              blankData: opts.blankData, technologyId: opts.technologyId,
              selectedColorHex: color.hex, designBase64: areaDesign,
              area, position: 'center', targetResolution: opts.targetResolution ?? 1000,
              designLayout: areaLayout,
            })
            results.push({ colorName: `${color.name} / ${area}`, colorHex: color.hex, base64: result.base64 })
          } catch (err: any) {
            console.error(`[JuniMockupBridge] Fallback failed for ${color.name}/${area}:`, err.message)
          }
        }
        continue
      }

      // Render ALL areas' elements onto ONE mockup image
      const { renderMockupDirectly } = await import('./MockupGeneratorClass')
      const base64 = await renderMockupDirectly(
        mockupPhoto, allDesignElements, canvasConfigs, printableAreas,
        color.hex, opts.targetResolution ?? 1000
      )

      results.push({ colorName: color.name, colorHex: color.hex, base64 })
    } catch (err: any) {
      console.error(`[JuniMockupBridge] Combined failed for ${color.name}:`, err.message)
    }
  }

  opts.onProgress?.(opts.selectedColors.length, opts.selectedColors.length, 'done')
  return results
}
// ─────────────────────────────────────────────────────────────────────────────
// SECTION 6: Canvas layout screenshot for manufacturer
// Calls captureCanvasImageForArea from canvas-export-utils.ts
// Generates the same side-by-side "For Manufacturer / Internal Reference" PNG
// that the Canvas designer creates when exporting artwork.
//
// When designLayout is provided (after canvas editor edits), the layout image
// reflects the creator's final edited position/size — not the default centered one.
// ─────────────────────────────────────────────────────────────────────────────

export async function generateJuniCanvasLayout(opts: {
  blankData:        any
  technologyId:     string
  selectedColorHex: string
  designBase64:     string
  area:             string
  designLayout?:    DesignLayout  // optional: from canvas editor — shows final edited position
}): Promise<string | null> {
  const { blankData, technologyId, selectedColorHex, designBase64, area, designLayout } = opts
  console.log('[JuniLayout] ① function entered', { technologyId, area, selectedColorHex })

  const tech = blankData?.printT?.find((t: any) =>
    t.id === technologyId || t.technologyName === technologyId
  ) ?? blankData?.printT?.[0]
  console.log('[JuniLayout] ② tech found:', tech ? tech.technologyName : 'NULL ← FAILING HERE')
  if (!tech) return null

  const custArea = getCustArea(tech, area)
  console.log('[JuniLayout] ③ custArea found:', custArea ? custArea.areaName : 'NULL ← FAILING HERE')
  if (!custArea) return null

  const canvasConfig  = buildCanvasConfig(custArea)
  const printableArea = buildPrintableArea(custArea, canvasConfig)
  console.log('[JuniLayout] ④ canvasConfig:', canvasConfig)
  console.log('[JuniLayout] ⑤ printableArea:', printableArea)

  // Build design element — uses designLayout if provided so layout image shows
  // the final edited position/size, not the default centered one
  const designElement = await buildDesignElementFromBase64(designBase64, printableArea, designLayout)
    .then(el => { console.log('[JuniLayout] ⑥ designElement built OK'); return el })
    .catch(err => { console.error('[JuniLayout] ⑥ designElement FAILED:', err.message); return null })
  if (!designElement) return null

  const areaKey = area.toLowerCase().trim()
  const designElements: Record<string, DesignElement[]> = { [areaKey]: [designElement] }

  const mockupPhoto = findMockupPhoto(tech.mockupPhotos ?? [], area, selectedColorHex)
  console.log('[JuniLayout] ⑦ mockupPhoto found:', mockupPhoto ? 'YES' : 'NULL ← FAILING HERE')
  console.log('[JUNI Debug] mockupArea.design:', JSON.stringify(mockupPhoto?.area?.[0]?.design))
  console.log('[JUNI Debug] designElements keys:', Object.keys(designElements))
  console.log('[JUNI Debug] element.image naturalWidth:', (designElements[Object.keys(designElements)[0]]?.[0]?.image as any)?.naturalWidth)

  const canvasImages: Record<string, HTMLImageElement | null> = {}
  if (mockupPhoto?.photo?.url) {
    try {
      const base = (window as any).__ENV__?.NEXT_PUBLIC_PAYLOAD_URL ?? 'http://localhost:3000'
      const url  = mockupPhoto.photo.url.startsWith('http')
        ? mockupPhoto.photo.url
        : `${base}${mockupPhoto.photo.url}`
      console.log('[JuniLayout] ⑧ loading mockup image from:', url)
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image()
        i.crossOrigin = 'anonymous'
        i.onload  = () => resolve(i)
        i.onerror = () => reject(new Error('Failed to load mockup'))
        i.src = url
      })
      canvasImages[areaKey]                           = img
      canvasImages[`${areaKey}_${selectedColorHex}`] = img
      console.log('[JuniLayout] ⑧ mockup image loaded OK')
    } catch (err: any) {
      console.warn('[JuniLayout] ⑧ mockup image load FAILED (continuing):', err.message)
    }
  } else {
    console.warn('[JuniLayout] ⑧ no mockup photo URL — skipping canvasImages')
  }

  const { canvasConfigs, printableAreas } = getAllConfigs(tech)
  console.log('[JuniLayout] ⑨ getAllConfigs keys:', Object.keys(canvasConfigs))

  const getCanvasConfig = (areaId: string) =>
    canvasConfigs[areaId.toLowerCase().trim()] ?? canvasConfig

  const getPrintableAreaFromPhoto = (areaId: string) =>
    printableAreas[areaId.toLowerCase().trim()] ?? printableArea

  const getCustomizationAreaByName = (areaId: string) =>
    getCustArea(tech, areaId)

    console.log('[JuniLayout] ⑩ calling captureCanvasImageForArea...')
  try {
    const captureResult = await Promise.race([
      captureCanvasImageForArea(areaKey, designElements, selectedColorHex, canvasImages, getCanvasConfig, getPrintableAreaFromPhoto, getCustomizationAreaByName),
      new Promise<null>((resolve) => setTimeout(() => { resolve(null) }, 10000)),
    ])
    const result = captureResult?.base64 ?? null
    console.log('[JuniLayout] ⑪ captureCanvasImageForArea result:', result ? `${result.length} chars` : 'NULL/timeout')
    return result
  } catch (err: any) {
    console.error('[JuniLayout] ⑪ captureCanvasImageForArea THREW:', err.message)
    return null
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 8: Print-ready artwork per area  ← APPEND THIS TO JuniMockupBridge.ts
//
// What the manufacturer gets today is the creator's ORIGINAL uploaded PNG, and
// only for one area. That is wrong on both counts:
//   - if the creator stretched the design (non-uniform scale) or rotated it, the
//     original file no longer describes what has to be printed;
//   - every area the creator designed needs its own file.
//
// generateJuniPrintArtwork() rasterises ONE area's design at its FINAL layout —
// the same DesignElement geometry the mockup and the canvas layout were built
// from — onto a transparent canvas at print resolution. Stretch, rotation and
// opacity are baked in. No mockup, no garment, no margins: just the artwork as
// it will be printed, plus its physical size in inches.
// ─────────────────────────────────────────────────────────────────────────────

const PRINT_DPI    = 300
const MAX_PRINT_PX = 6000

export interface JuniPrintArtwork {
  area:        string
  base64:      string
  widthInch:   number
  heightInch:  number
  pixelWidth:  number
  pixelHeight: number
  rotation:    number
}

export async function generateJuniPrintArtwork(opts: {
  blankData:     any
  technologyId:  string
  area:          string
  designBase64:  string
  designLayout?: DesignLayout      // from the canvas editor — the creator's final state
}): Promise<JuniPrintArtwork | null> {
  const { blankData, technologyId, area, designBase64, designLayout } = opts
  if (!designBase64 || designBase64.length < 100) return null

  const tech = blankData?.printT?.find((t: any) =>
    t.id === technologyId || t.technologyName === technologyId
  ) ?? blankData?.printT?.[0]
  if (!tech) { console.warn(`[JuniPrintArtwork] no tech for ${area}`); return null }

  const custArea = getCustArea(tech, area)
  if (!custArea) { console.warn(`[JuniPrintArtwork] no custArea for ${area}`); return null }

  const canvasConfig  = buildCanvasConfig(custArea)
  const printableArea = buildPrintableArea(custArea, canvasConfig)

  // Exact same pipeline the mockup used: optimize → crop transparent pixels →
  // apply the creator's layout (or centre it, if they never touched the editor).
  const el = await buildDesignElementFromBase64(designBase64, printableArea, designLayout)

  const elW = el.width  * (el.scaleX || 1)
  const elH = el.height * (el.scaleY || 1)
  if (elW <= 0 || elH <= 0) return null

  // Canvas px → real inches. Same conversion as calculateJuniPricing().
  const avgPPI = (
    (printableArea.width  / canvasConfig.realWorldWidth) +
    (printableArea.height / canvasConfig.realWorldHeight)
  ) / 2
  const widthInch  = elW / avgPPI
  const heightInch = elH / avgPPI

  // Raster size: at least PRINT_DPI across the printed width, never below the
  // source resolution (don't throw detail away), never above MAX_PRINT_PX.
  const srcW = (el as any).originalImageWidth || (el.image as any)?.naturalWidth || elW
  let pxW = Math.min(Math.max(Math.round(Math.max(widthInch * PRINT_DPI, srcW)), 1), MAX_PRINT_PX)
  let pxH = Math.max(1, Math.round(pxW * (elH / elW)))   // ← the creator's final aspect ratio
  if (pxH > MAX_PRINT_PX) {
    pxH = MAX_PRINT_PX
    pxW = Math.max(1, Math.round(pxH * (elW / elH)))
  }

  // Rotation is part of the artwork: print it rotated, in an expanded bounding box.
  const rotation = el.rotation ?? 0
  const rad = (rotation * Math.PI) / 180
  const sin = Math.abs(Math.sin(rad))
  const cos = Math.abs(Math.cos(rad))
  const outW = Math.max(1, Math.round(pxW * cos + pxH * sin))
  const outH = Math.max(1, Math.round(pxW * sin + pxH * cos))

  const canvas  = document.createElement('canvas')
  canvas.width  = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.imageSmoothingEnabled = true
  ;(ctx as any).imageSmoothingQuality = 'high'
  ctx.globalAlpha = el.opacity ?? 1
  ctx.translate(outW / 2, outH / 2)
  if (rad) ctx.rotate(rad)
  ctx.drawImage(el.image as CanvasImageSource, -pxW / 2, -pxH / 2, pxW, pxH)

  const effDpi = pxW / widthInch   // real DPI after clamping

  console.log(
    `[JuniPrintArtwork] ${area}: ${widthInch.toFixed(2)}" x ${heightInch.toFixed(2)}" ` +
    `→ ${outW}x${outH}px @ ${Math.round(effDpi)}dpi, rotation ${rotation}°`
  )

  return {
    area,
    base64:      canvas.toDataURL('image/png'),
    widthInch:   Number((outW / effDpi).toFixed(2)),
    heightInch:  Number((outH / effDpi).toFixed(2)),
    pixelWidth:  outW,
    pixelHeight: outH,
    rotation,
  }
}

export async function generateJuniPrintArtworkAllAreas(opts: {
  blankData:     any
  technologyId:  string
  designsByArea: Record<string, { base64: string; filename?: string; layout?: DesignLayout }>
}): Promise<JuniPrintArtwork[]> {
  const out: JuniPrintArtwork[] = []
  for (const [area, d] of Object.entries(opts.designsByArea)) {
    try {
      const art = await generateJuniPrintArtwork({
        blankData:    opts.blankData,
        technologyId: opts.technologyId,
        area,
        designBase64: d.base64,
        designLayout: d.layout,
      })
      if (art) out.push(art)
      else console.warn(`[JuniPrintArtwork] skipped ${area} — no artwork produced`)
    } catch (err: any) {
      console.error(`[JuniPrintArtwork] failed for ${area}:`, err?.message)
    }
  }
  return out
}