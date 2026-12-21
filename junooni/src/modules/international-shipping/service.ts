// src/modules/international-shipping/service.ts
import { AbstractFulfillmentProviderService } from "@medusajs/framework/utils"
import {
  CalculateShippingOptionPriceDTO,
  CreateShippingOptionDTO,
  FulfillmentOption,
} from "@medusajs/framework/types"

// Sourced from Qikink's downloadable international price list — ₹ per 500g slab
const RATE_PER_500G: Record<string, number> = {
  US: 906,
  SG: 1157, // verify against the actual card — the screenshot total included weight-specific slabs
  // ...every country Qikink ships to
}

const SLAB_GRAMS = 500

class InternationalShippingProviderService extends AbstractFulfillmentProviderService {
  static identifier = "international-shipping"

  async getFulfillmentOptions(): Promise<FulfillmentOption[]> {
    return [{ id: "international-standard", name: "International Standard" }]
  }

  async canCalculate(data: CreateShippingOptionDTO): Promise<boolean> {
    return true
  }

  async calculatePrice(
    optionData: CalculateShippingOptionPriceDTO["optionData"],
    data: CalculateShippingOptionPriceDTO["data"],
    context: CalculateShippingOptionPriceDTO["context"]
  ): Promise<{ calculated_amount: number; is_calculated_price_tax_inclusive: boolean }> {
    const countryCode = (context as any).shipping_address?.country_code?.toUpperCase()
    if (!countryCode) {
      throw new Error("Missing destination country for shipping calculation")
    }

    const DEFAULT_RATE_PER_500G = 1200 // conservative placeholder — refine per-country as you get real Qikink rates

    const ratePerSlab = RATE_PER_500G[countryCode] ?? DEFAULT_RATE_PER_500G

    const items = (context as any).items ?? []
    const totalWeightGrams = items.reduce((sum: number, item: any) => {
      const weight = item.variant?.weight ?? 0
      return sum + weight * item.quantity
    }, 0)

    const slabs = Math.max(1, Math.ceil(totalWeightGrams / SLAB_GRAMS))

    return {
      calculated_amount: slabs * ratePerSlab,
      is_calculated_price_tax_inclusive: false,
    }
  }

  // Required stubs — actual fulfillment execution stays with your existing Qikink workflow
  async validateOption(): Promise<boolean> { return true }
  async validateFulfillmentData(optionData: Record<string, unknown>, data: Record<string, unknown>): Promise<any> { return data }
  async createFulfillment(data: Record<string, unknown>): Promise<any> { return { data } }
  async cancelFulfillment(): Promise<any> { return {} }
  async createReturnFulfillment(fulfillment: Record<string, unknown>): Promise<any> { return { data: fulfillment } }
  async getFulfillmentDocuments(): Promise<never[]> { return [] }
  async getReturnDocuments(): Promise<never[]> { return [] }
  async getShipmentDocuments(): Promise<never[]> { return [] }
}

export default InternationalShippingProviderService