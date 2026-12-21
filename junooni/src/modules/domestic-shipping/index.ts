import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import DomesticShippingProviderService from "./service"

export default ModuleProvider(Modules.FULFILLMENT, {
  services: [DomesticShippingProviderService],
})