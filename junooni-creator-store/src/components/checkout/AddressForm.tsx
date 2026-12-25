"use client"

import { useEffect, useTransition, useCallback, useState, useRef } from "react"
import { useFormState } from "react-dom"
import { useRouter, useSearchParams } from "next/navigation"
import { setAddresses } from "@/lib/cart"
import { Loader2, MapPin, CheckCircle2, ArrowRight } from "lucide-react"
import { Country, State, type ICountry, type IState } from "country-state-city"
import { postcodeValidator, postcodeValidatorExistsForCountry } from "postcode-validator"
import { pinToState } from "india-pincode-finder"

function getInputClass(isDark: boolean) {
  return isDark
    ? "w-full px-4 py-3 rounded-xl border border-white/10 bg-white/5 text-sm text-white placeholder-white/30 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all"
    : "w-full px-4 py-3 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] transition-all"
}

function Field({
  label, name, type = "text", placeholder, required, defaultValue,
  brandPrimary, isDark = false, minLength, maxLength, pattern, title, onBlur, onChange,
}: {
  label: string; name: string; type?: string; placeholder?: string
  required?: boolean; defaultValue?: string; brandPrimary: string; isDark?: boolean
  minLength?: number; maxLength?: number; pattern?: string; title?: string
  onBlur?: (e: React.FocusEvent<HTMLInputElement>) => void
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <div>
      <label className={`block text-xs font-semibold mb-1.5 uppercase tracking-wider ${isDark ? "text-white/50" : "text-gray-600"}`}>
        {label} {required && <span style={{ color: brandPrimary }}>*</span>}
      </label>
      <input
        type={type}
        name={name}
        placeholder={placeholder}
        required={required}
        defaultValue={defaultValue}
        className={getInputClass(isDark)}
        minLength={minLength}
        maxLength={maxLength}
        pattern={pattern}
        title={title}
        onBlur={onBlur}
        onChange={onChange}
      />
    </div>
  )
}

function Select({
  label, name, required, defaultValue, value, brandPrimary, isDark = false, children, onChange,
}: {
  label: string; name: string; required?: boolean; defaultValue?: string; value?: string
  brandPrimary: string; isDark?: boolean; children: React.ReactNode
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void
}) {
  return (
    <div>
      <label className={`block text-xs font-semibold mb-1.5 uppercase tracking-wider ${isDark ? "text-white/50" : "text-gray-600"}`}>
        {label} {required && <span style={{ color: brandPrimary }}>*</span>}
      </label>
      <select
        name={name}
        required={required}
        {...(value !== undefined ? { value } : { defaultValue })}
        onChange={onChange}
        className={getInputClass(isDark)}
      >
        {children}
      </select>
    </div>
  )
}

export default function AddressForm({
  cart, handle, brandPrimary = "#e65100", isDark = false, btnTextColor, btnBorderRadius,
}: {
  cart: any; handle: string; brandPrimary?: string; isDark?: boolean
  btnTextColor?: string; btnBorderRadius?: number
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const boundSetAddresses = useCallback(async (state: unknown, formData: FormData) => {
    const isPreview = new URLSearchParams(window.location.search).get("__preview") === "1"

    if (isPreview) {
      router.push(`/${handle}/checkout?step=delivery&__preview=1`, { scroll: false })
      return null
    }

    const err = await setAddresses(handle, state, formData)
    if (!err) {
      router.push(`/${handle}/checkout?step=delivery`, { scroll: false })
    }
    return err
  }, [handle]) // eslint-disable-line react-hooks/exhaustive-deps

  const [message, formAction] = useFormState(boundSetAddresses, null)

  const addr = cart?.shipping_address
  const hasAddress = !!addr?.first_name && !!addr?.address_1 && !!addr?.city

  const isEditing = searchParams.get("step") === "address"
  const showForm = !hasAddress || isEditing

  const initialCountry = (addr?.country_code || "IN").toUpperCase()
  const [countryCode, setCountryCode] = useState(initialCountry)
  const userChangedCountry = useRef(false)
  const countries = Country.getAllCountries()
  const states = State.getStatesOfCountry(countryCode)
  const hasStates = states.length > 0

  const [province, setProvince] = useState(addr?.province ?? "")
  const [pincodeError, setPincodeError] = useState<string | null>(null)
  const [pincodeChecked, setPincodeChecked] = useState(false)

  // Auto-detect country by IP, but only on a fresh checkout — never override
  // a saved address or a country the user already picked themselves.
  useEffect(() => {
    if (addr?.country_code || userChangedCountry.current) return

    fetch("/api/geo")
      .then((res) => res.json())
      .then((data) => {
        if (data?.country && !userChangedCountry.current) {
          setCountryCode(data.country.toUpperCase())
        }
      })
      .catch(() => {
        // Silently keep default (IN) if detection fails
      })
  }, [addr?.country_code])

  const handleCountryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    userChangedCountry.current = true
    setCountryCode(e.target.value)
    setProvince("")
    setPincodeError(null)
    setPincodeChecked(false)
  }

  const handleProvinceChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setProvince(e.target.value)
    setPincodeError(null)
    setPincodeChecked(false)
  }

  const handlePincodeChange = () => {
    // user is editing the pincode again — require a fresh blur-check before Save unlocks
    setPincodeChecked(false)
  }

  const handlePincodeBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setPincodeError(null)
    const pin = e.target.value.trim()
    if (!pin) return

    setPincodeChecked(true)

    // 0. Basic India format check — surface this immediately instead of waiting for submit
    if (countryCode === "IN" && !/^[1-9][0-9]{5}$/.test(pin)) {
      setPincodeError("Enter a valid 6-digit Indian pincode (cannot start with 0).")
      return
    }

    // 1. Format check against the SELECTED country (non-India)
    if (countryCode !== "IN" && postcodeValidatorExistsForCountry(countryCode)) {
      const formatOk = postcodeValidator(pin, countryCode)
      if (!formatOk) {
        const countryName = countries.find((c) => c.isoCode === countryCode)?.name ?? countryCode
        setPincodeError(`This doesn't look like a valid postal code for ${countryName}. Please double-check it.`)
        return
      }
    }

    // 2. India-specific: verify the pincode actually exists, and matches the selected state
    if (countryCode === "IN") {
      const actualState = pinToState(Number(pin))

      if (!actualState) {
        setPincodeError("This doesn't look like a real Indian pincode. Please double-check it.")
        return
      }

      if (province && actualState.toLowerCase() !== province.toLowerCase()) {
        setPincodeError(`This pincode looks like it belongs to ${actualState}, not ${province}. Please double-check.`)
      }
    }
  }

  const pincodeGateBlocked = countryCode === "IN" && (!pincodeChecked || !!pincodeError)

  if (!showForm) {
    return (
      <div className={`p-6 border shadow-sm rounded-2xl ${isDark ? "bg-gray-900 border-white/10" : "bg-white border-gray-100"}`}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-8 h-8 rounded-full"
              style={{ background: `${brandPrimary}20` }}>
              <CheckCircle2 className="w-4 h-4" style={{ color: brandPrimary }} />
            </div>
            <h2 className={`text-base font-semibold ${isDark ? "text-white" : "text-gray-900"}`}>
              Shipping Address
            </h2>
            <span
              className="text-xs font-medium px-2 py-0.5 rounded-full"
              style={{
                background: `var(--checkout-btn-bg, ${brandPrimary})`,
                color: `var(--checkout-btn-text, #ffffff)`,
                borderRadius: `var(--checkout-btn-radius, 50px)`,
              }}
            >
              Done
            </span>
          </div>
          <button
            onClick={() => router.push(`/${handle}/checkout?step=address`, { scroll: false })}
            className="text-sm font-medium underline underline-offset-2"
            style={{ color: brandPrimary }}
          >
            Edit
          </button>
        </div>

        <div className={`grid grid-cols-1 gap-4 mb-5 text-sm sm:grid-cols-2 ${isDark ? "text-white/50" : "text-gray-600"}`}>
          <div>
            <p className={`font-medium ${isDark ? "text-white" : "text-gray-900"}`}>
              {addr.first_name} {addr.last_name}
            </p>
            <p>{addr.address_1}</p>
            <p>{addr.city}, {addr.province} {addr.postal_code}</p>
          </div>
          <div>
            <p className={`font-medium ${isDark ? "text-white" : "text-gray-900"}`}>Contact</p>
            <p>{addr.phone}</p>
            <p>{cart.email}</p>
          </div>
        </div>

        <button
          onClick={() => router.push(`/${handle}/checkout?step=delivery`, { scroll: false })}
          className="flex items-center justify-center w-full gap-2 py-3 text-sm font-semibold transition-all hover:opacity-90"
          style={{
            background: `linear-gradient(135deg, ${brandPrimary} 0%, var(--brand-secondary, #ac1900) 100%)`,
            color: btnTextColor ?? "#ffffff",
            borderRadius: `${btnBorderRadius ?? 12}px`,
          }}
        >
          Continue to Shipping <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    )
  }

  return (
    <div
      className={`overflow-hidden border-2 shadow-sm rounded-2xl w-full min-w-0 ${isDark ? "bg-gray-900" : "bg-white"}`}
      style={{ borderColor: brandPrimary }}
    >
      <div className={`flex items-center gap-3 px-6 py-4 border-b ${isDark ? "border-white/10" : "border-gray-100"}`}>
        <div
          className="flex items-center justify-center w-8 h-8 rounded-full shrink-0"
          style={{
            background: `var(--checkout-btn-bg, ${brandPrimary})`,
            color: `var(--checkout-btn-text, #ffffff)`,
          }}
        >
          <MapPin className="w-4 h-4 text-white" />
        </div>
        <h2 className={`text-base font-semibold ${isDark ? "text-white" : "text-gray-900"}`}>
          Shipping Address
        </h2>
        {hasAddress && (
          <button
            onClick={() => router.push(`/${handle}/checkout?step=delivery`, { scroll: false })}
            className="ml-auto text-sm text-gray-400 transition-colors hover:text-gray-600"
          >
            Cancel
          </button>
        )}
      </div>

      <form action={formAction} className="p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="First name" name="first_name" placeholder="Rahul" required
            brandPrimary={brandPrimary} defaultValue={addr?.first_name} isDark={isDark}
            minLength={2} pattern="[A-Za-z\s\-']+" title="At least 2 letters" />
          <Field label="Last name" name="last_name" placeholder="Sharma" required
            brandPrimary={brandPrimary} defaultValue={addr?.last_name} isDark={isDark}
            minLength={2} pattern="[A-Za-z\s\-']+" title="At least 2 letters" />
        </div>

        <Field label="Email" name="email" type="email" placeholder="rahul@example.com" required
          brandPrimary={brandPrimary} defaultValue={cart?.email} isDark={isDark} />

        <Field label="Phone" name="phone" type="tel" placeholder="+91 98765 43210" required
          brandPrimary={brandPrimary} defaultValue={addr?.phone} isDark={isDark}
          pattern="[+]?[0-9\s\-]{8,15}" title="Valid phone number (8–15 digits)" />

        <Select label="Country" name="country_code" required brandPrimary={brandPrimary} isDark={isDark}
          value={countryCode} onChange={handleCountryChange}>
          {countries.map((c: ICountry) => (
            <option key={c.isoCode} value={c.isoCode}>{c.name}</option>
          ))}
        </Select>

        <Field label="Address" name="address_1" placeholder="House no, Street, Area" required
          brandPrimary={brandPrimary} defaultValue={addr?.address_1} isDark={isDark}
          minLength={10} title="Enter a full address (min 10 characters)" />

        <Field label="Apartment / Floor (optional)" name="address_2" placeholder="Apt, Suite, Floor"
          brandPrimary={brandPrimary} defaultValue={addr?.address_2} isDark={isDark} />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="City" name="city" placeholder="Mumbai" required
            brandPrimary={brandPrimary} defaultValue={addr?.city} isDark={isDark}
            minLength={2} title="City name" />

          {hasStates ? (
            <Select label="State" name="province" required brandPrimary={brandPrimary} isDark={isDark}
              defaultValue={addr?.province} key={countryCode} onChange={handleProvinceChange}>
              <option value="">Select state</option>
              {states.map((s: IState) => (
                <option key={s.isoCode} value={s.name}>{s.name}</option>
              ))}
            </Select>
          ) : (
            <Field label="State / Province" name="province" placeholder="State / Province" required
              brandPrimary={brandPrimary} defaultValue={addr?.province} isDark={isDark} minLength={2}
              key={countryCode} onBlur={(e) => handleProvinceChange(e as any)} />
          )}

          <Field
            label={countryCode === "IN" ? "Pincode" : "Postal code"}
            name="postal_code"
            placeholder={countryCode === "IN" ? "000000" : "Postal code"}
            required
            brandPrimary={brandPrimary}
            defaultValue={addr?.postal_code}
            isDark={isDark}
            pattern={countryCode === "IN" ? "[1-9][0-9]{5}" : undefined}
            maxLength={countryCode === "IN" ? 6 : 10}
            title={countryCode === "IN" ? "6-digit Indian pincode (no leading zero)" : undefined}
            onBlur={handlePincodeBlur}
            onChange={handlePincodeChange}
          />
        </div>

        {pincodeError && (
          <p className="text-xs text-amber-600 -mt-2">{pincodeError}</p>
        )}

        <label className="flex items-center gap-3 py-1 cursor-pointer">
          <input
            type="checkbox"
            name="same_as_billing"
            defaultChecked
            className="w-4 h-4 rounded"
            style={{ accentColor: brandPrimary }}
          />
          <span className={`text-sm ${isDark ? "text-white/50" : "text-gray-600"}`}>
            Billing address same as shipping
          </span>
        </label>

        {message && (
          <p className="px-4 py-3 text-sm text-red-600 border border-red-100 bg-red-50 rounded-xl">
            {message}
          </p>
        )}

        <button
          type="submit"
          disabled={isPending || pincodeGateBlocked}
          title={pincodeGateBlocked ? "Please enter and confirm a valid pincode before continuing" : undefined}
          className="w-full flex items-center justify-center gap-2 py-3.5 font-semibold text-sm transition-all hover:opacity-90 disabled:opacity-60"
          style={{
            background: brandPrimary,
            color: btnTextColor ?? "#ffffff",
            borderRadius: `${btnBorderRadius ?? 12}px`,
          }}
        >
          {isPending
            ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</>
            : hasAddress ? <>Save changes</> : <>Continue to Shipping</>
          }
        </button>
      </form>
    </div>
  )
}