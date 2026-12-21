import { AbstractFulfillmentProviderService } from "@medusajs/framework/utils"
import {
  CalculateShippingOptionPriceDTO,
  CreateShippingOptionDTO,
  FulfillmentOption,
} from "@medusajs/framework/types"


console.log("🚨 DOMESTIC SHIPPING MODULE FILE LOADED 🚨")

// Qikink domestic rate: Rs. 54 per 500g slab (Air shipping, GST exclusive)
const RATE_PER_500G_DOMESTIC = 54
const SLAB_GRAMS = 500

class DomesticShippingProviderService extends AbstractFulfillmentProviderService {
  static identifier = "domestic-shipping"

  async getFulfillmentOptions(): Promise<FulfillmentOption[]> {
    return [{ id: "domestic-standard", name: "Standard Shipping" }]
  }

  async canCalculate(data: CreateShippingOptionDTO): Promise<boolean> {
    console.log("🚨 CAN CALCULATE CALLED 🚨", JSON.stringify(data, null, 2))
    return true
  }

  async calculatePrice(
    optionData: CalculateShippingOptionPriceDTO["optionData"],
    data: CalculateShippingOptionPriceDTO["data"],
    context: CalculateShippingOptionPriceDTO["context"]
  ): Promise<{ calculated_amount: number; is_calculated_price_tax_inclusive: boolean }> {

    console.log("DOMESTIC SHIPPING DEBUG — context.items:", JSON.stringify((context as any).items, null, 2))
    const items = (context as any).items ?? []
    const totalWeightGrams = items.reduce((sum: number, item: any) => {
      const weight = item.variant?.weight ?? 0
      return sum + weight * item.quantity
    }, 0)

    console.log("DOMESTIC SHIPPING DEBUG — totalWeightGrams:", totalWeightGrams)

    // 500g → 1 slab (₹54), 501g → 2 slabs (₹108), 1000g → 2 slabs (₹108), etc.
    const slabs = Math.max(1, Math.ceil(totalWeightGrams / SLAB_GRAMS))

    return {
      calculated_amount: slabs * RATE_PER_500G_DOMESTIC,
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

export default DomesticShippingProviderService