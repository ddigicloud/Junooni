import {
  AbstractNotificationProviderService,
  MedusaError
} from "@medusajs/framework/utils"
import {
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
  Logger
} from "@medusajs/framework/types";
import {
  CreateEmailOptions,
  Resend
} from "resend";
import { orderPlacedEmail } from "./emails/order-placed";
import { resetPasswordEmail } from "./emails/reset-password-template";
import { onboardingReminderEmail } from "./emails/onboarding-reminder"
import { vendorOrderPlacedEmail } from "./emails/vendor-order-placed"
import { adminOrderPlacedEmail } from "./emails/admin-order-placed"
import { accountMergeConfirmationEmail } from "./emails/account-merge-confirmation"
import { creatorOtpEmail } from "./emails/creator-otp"
import { orderShippedEmail } from "./emails/order-shipped"
import { orderCancelOtpEmail } from "./emails/order-cancel-otp"

enum Templates {
  ORDER_PLACED = "order-placed",
  RESET_PASSWORD = "reset-password-template",
  ONBOARDING_REMINDER = "onboarding-reminder",
  VENDOR_ORDER_PLACED = "vendor-order-placed",
  ADMIN_ORDER_PLACED = "admin-order-placed",
  ACCOUNT_MERGE_CONFIRMATION = "account-merge-confirmation",
  CREATOR_OTP = "creator-otp",
  ORDER_SHIPPED = "order-shipped",
  ORDER_CANCEL_OTP = "order-cancel-otp",
  // ── Admin broadcast (dynamic HTML set by admin at send time) ──────────────
  CUSTOM_HTML = "custom-html",
  // ── Admin sends to customers, branded as the creator's store ──────────────
  VENDOR_BRANDED = "vendor-branded",
}

const templates: {[key in Templates]?: (props: unknown) => React.ReactNode} = {
  [Templates.ORDER_PLACED]: orderPlacedEmail,
  [Templates.RESET_PASSWORD]: resetPasswordEmail,
  [Templates.ONBOARDING_REMINDER]: onboardingReminderEmail,
  [Templates.VENDOR_ORDER_PLACED]: vendorOrderPlacedEmail,
  [Templates.ADMIN_ORDER_PLACED]: adminOrderPlacedEmail,
  [Templates.ACCOUNT_MERGE_CONFIRMATION]: accountMergeConfirmationEmail,
  [Templates.CREATOR_OTP]: creatorOtpEmail,
  [Templates.ORDER_SHIPPED]: orderShippedEmail,
  [Templates.ORDER_CANCEL_OTP]: orderCancelOtpEmail,
  // CUSTOM_HTML is handled separately in send() — no static template needed
}

type ResendOptions = {
  api_key: string
  from: string
  html_templates?: Record<string, {
    subject?: string
    content: string
  }>
}

type InjectedDependencies = {
  logger: Logger
}

class ResendNotificationProviderService extends AbstractNotificationProviderService {
  static identifier = "notification-resend"
  private resendClient: Resend
  private options: ResendOptions
  private logger: Logger

  constructor(
    { logger }: InjectedDependencies,
    options: ResendOptions
  ) {
    super()
    this.resendClient = new Resend(options.api_key)
    this.options = options
    this.logger = logger
  }

  static validateOptions(options: Record<any, any>) {
    if (!options.api_key) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Option `api_key` is required in the provider's options."
      )
    }
    if (!options.from) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Option `from` is required in the provider's options."
      )
    }
  }

  getTemplate(template: Templates) {
    if (this.options.html_templates?.[template]) {
      return this.options.html_templates[template].content
    }
    const allowedTemplates = Object.keys(templates)

    if (!allowedTemplates.includes(template)) {
      return null
    }

    return templates[template]
  }

  getTemplateSubject(template: Templates) {
    if (this.options.html_templates?.[template]?.subject) {
      return this.options.html_templates[template].subject
    }
    switch(template) {
      case Templates.ORDER_PLACED:
        return "Order Confirmation"
      case Templates.RESET_PASSWORD:
        return "Reset Your Password"
      case Templates.ONBOARDING_REMINDER:
        return "Complete your Junooni Creator onboarding 🎨"
      case Templates.VENDOR_ORDER_PLACED:
        return "New order received 🎉"
      case Templates.ADMIN_ORDER_PLACED:
        return "New order placed on Junooni"
      case Templates.ACCOUNT_MERGE_CONFIRMATION:
        return "Did you just create a JUNOONI account? 🔐"
      case Templates.CREATOR_OTP:
        return "Your JUNOONI verification code 🔐"
      case Templates.ORDER_SHIPPED:
        return "Your order is on its way! 🚚"
      case Templates.ORDER_CANCEL_OTP:
        return "Your order cancellation code 🔐"
      default:
        return "New Email"
    }
  }

  async send(
    notification: ProviderSendNotificationDTO
  ): Promise<ProviderSendNotificationResultsDTO> {

    // ── CUSTOM_HTML: admin-composed broadcast email ────────────────────────
    // Data shape: { subject: string, html_content: string, vendor_name?: string }
    if (notification.template === Templates.CUSTOM_HTML) {
      const data = notification.data as any

      if (!data?.html_content) {
        this.logger.error(
          "custom-html template requires html_content in notification.data"
        )
        return {}
      }

      const emailOptions: CreateEmailOptions = {
        from: this.options.from,
        to: [notification.to],
        subject: data.subject || "Message from JUNOONI",
        replyTo: "support@junooni.com",
        html: data.html_content,
      }

      const { data: resendData, error } = await this.resendClient.emails.send(emailOptions)

      if (error || !resendData) {
        this.logger.error(`custom-html send failed — to: ${notification.to}, error: ${JSON.stringify(error)}`)
        return {}
      }

      return { id: resendData.id }
    }

    // ── VENDOR_BRANDED: admin sends to a creator's customers, looks like the creator ──
    // Data shape: { subject, html_content (already branded), vendor_name, vendor_handle, reply_to? }
    if (notification.template === Templates.VENDOR_BRANDED) {
      const data = notification.data as any

      if (!data?.html_content) {
        this.logger.error("vendor-branded template requires html_content in notification.data")
        return {}
      }

      // Same pattern as order emails: "{Store Name} <handle@junooni.com>"
      const handleSlug = String(data.vendor_handle || "")
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")

      const fallbackAddress =
        this.options.from.match(/<([^>]+)>/)?.[1] ?? this.options.from
      const senderAddress = handleSlug ? `${handleSlug}@junooni.com` : fallbackAddress

      // Strip characters that would break the "Name <email>" header
      const vendorName = String(data.vendor_name || "JUNOONI Store")
        .replace(/[<>"@,;:\\]/g, "")
        .trim() || "JUNOONI Store"

      this.logger.info(`vendor-branded from: ${vendorName} <${senderAddress}> to: ${notification.to}`)

      const emailOptions: CreateEmailOptions = {
        from: `${vendorName} <${senderAddress}>`,
        to: [notification.to],
        subject: data.subject || `Message from ${vendorName}`,
        replyTo: data.reply_to || "support@junooni.com",
        html: data.html_content,
      }

      const { data: resendData, error } = await this.resendClient.emails.send(emailOptions)

      if (error || !resendData) {
        this.logger.error(
          `vendor-branded send failed — to: ${notification.to}, vendor: ${vendorName}, error: ${JSON.stringify(error)}`
        )
        return {}
      }

      return { id: resendData.id }
    }

    // ── Standard templates ─────────────────────────────────────────────────
    const template = this.getTemplate(notification.template as Templates)

    if (!template) {
      this.logger.error(
        `Couldn't find an email template for ${notification.template}. ` +
        `The valid options are ${Object.values(Templates)}`
      )
      return {}
    }

    // ── Resolve "from" address ──────────────────────────────────────────────
    // Priority:
    // 1. notification.from — set explicitly by the workflow (e.g. vendor custom domain)
    // 2. storeName + vendor_handle from notification.data → "{name} <handle@junooni.com>"
    // 3. this.options.from — the default (e.g. no-reply@junooni.com)

    const data = notification.data as any

    const vendorHandle =
      data?.order?.metadata?.vendor_orders?.[0]?.vendor_handle
      ?? data?.storeHandle
      ?? null

    const storeName =
      data?.storeName
      ?? null

    const fromAddress =
      (notification as any).from                                              // 1. explicit from workflow
      || (storeName && vendorHandle
          ? `${storeName} <${vendorHandle}@junooni.com>`                     // 2. vendor handle
          : null)
      || this.options.from                                                    // 3. default

    const commonOptions = {
      from: fromAddress,
      to: [notification.to],
      subject: this.getTemplateSubject(notification.template as Templates),
      replyTo: "support@junooni.com",
    }

    let emailOptions: CreateEmailOptions
    if (typeof template === "string") {
      emailOptions = {
        ...commonOptions,
        html: template,
      }
    } else {
      emailOptions = {
        ...commonOptions,
        react: template(notification.data),
      }
    }

    const { data: resendData, error } = await this.resendClient.emails.send(emailOptions)

    if (error || !resendData) {
      if (error) {
        this.logger.error("Failed to send email", error)
      } else {
        this.logger.error("Failed to send email: unknown error")
      }
      return {}
    }

    return { id: resendData.id }
  }
}

export default ResendNotificationProviderService