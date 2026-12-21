import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import InternationalShippingProviderService from "./service"

export default ModuleProvider(Modules.FULFILLMENT, {
  services: [InternationalShippingProviderService],
})