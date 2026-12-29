import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useRouter } from '@/router'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Lock } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Img } from '@/components/ui/Img'
import { OrderTotals } from '@/features/cart/OrderTotals'
import { useCartLines } from '@/features/cart/useCartLines'
import { ApiError, isApiConfigured, placeOrder } from '@/lib/api'
import { readAttribution } from '@/lib/attribution'
import { clearRequestId, requestIdFor } from '@/lib/checkoutRequest'
import { IS_DEV } from '@/lib/env'
import { formatPrice } from '@/lib/format'
import { formatPkPhone, normalizePkPhone } from '@/lib/phone'
import { trackAddPaymentInfo, trackInitiateCheckout, trackPurchase } from '@/lib/pixel'
import type { OrderLineError } from '@/lib/types'
import { useAuth } from '@/store/auth'
import { useCart } from '@/store/cart'
import { useLastOrder } from '@/store/lastOrder'
import { usePrefs } from '@/store/prefs'
import { FREE_KARACHI, isKarachi, needsAdvance } from '@/lib/advance'
import { AdvancePayment } from './AdvancePayment'
import { checkoutSchema, deliveryCity, OTHER_CITY, type CheckoutValues } from './schema'

const canOrderOnline = isApiConfigured || IS_DEV

export default function CheckoutPage() {
  const router = useRouter()
  const { settings, catalog, productByHandle } = useStore()
  const savedCity = usePrefs((s) => s.city)
  const setSavedCity = usePrefs((s) => s.setCity)
  const clearCart = useCart((s) => s.clear)
  const setQty = useCart((s) => s.setQty)
  const removeBySku = useCart((s) => s.removeBySku)
  const storedLines = useCart((s) => s.lines)
  const saveOrder = useLastOrder((s) => s.set)
  const token = useAuth((s) => s.token)
  const profile = useAuth((s) => s.user)

  const hasCity = (c: string) => catalog.cities.some((x) => x.city === c)
  const startCity = profile?.city
    ? hasCity(profile.city)
      ? profile.city
      : OTHER_CITY
    : hasCity(savedCity)
      ? savedCity
      : ''
  const startOtherCity = profile?.city && !hasCity(profile.city) ? profile.city : ''

  const {
    register,
    handleSubmit,
    setValue,
    control,
    setFocus,
    formState: { errors },
  } = useForm<CheckoutValues>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: {
      // a logged-in customer's saved details are filled in for them
      name: profile?.name ?? '',
      phone: profile?.phone ? formatPkPhone(profile.phone) : '',
      email: profile?.email ?? '',
      city: startCity,
      otherCity: startOtherCity,
      address: profile?.address ?? '',
      landmark: '',
      notes: '',
      paymentMethod: 'cod',
      paymentRef: '',
      screenshot: null,
      advanceConfirmed: false,
      website: '',
    },
  })

  const method = useWatch({ control, name: 'paymentMethod' })
  const city = useWatch({ control, name: 'city' })
  const otherCity = useWatch({ control, name: 'otherCity' })
  const screenshot = useWatch({ control, name: 'screenshot' })
  const advanceConfirmed = useWatch({ control, name: 'advanceConfirmed' })
  const toCity = deliveryCity(city, otherCity)
  const advanceNeeded = needsAdvance(toCity)
  const { lines, totals, hasProblems } = useCartLines(method, toCity)

  const [submitting, setSubmitting] = useState(false)
  const lockRef = useRef(false) // blocks a second submit before React re-renders

  // what the Meta Pixel is told about this basket; each step is reported once per visit to the page
  const pixelLines = lines
    .filter((l) => !l.problem)
    .map((l) => ({ id: l.product?.sku ?? l.sku, qty: l.qty, unitPrice: l.lineUnit }))
  const checkoutSent = useRef(false)
  const paymentSent = useRef(false)
  useEffect(() => {
    if (checkoutSent.current || pixelLines.length === 0) return
    checkoutSent.current = true
    trackInitiateCheckout(pixelLines, totals.total)
  })
  const [serverError, setServerError] = useState('')
  const [lineErrors, setLineErrors] = useState<OrderLineError[]>([])

  const cities = useMemo(
    () => [...catalog.cities].sort((a, b) => a.city.localeCompare(b.city)),
    [catalog.cities],
  )
  const cityRow = catalog.cities.find((c) => c.city === city)
  const codBlocked = cityRow ? !cityRow.codAvailable : false
  const option = settings.payments.find((p) => p.method === method)

  const pickCity = (value: string) => {
    setValue('city', value, { shouldValidate: !!value })
    if (value !== OTHER_CITY) setSavedCity(value)
    const row = catalog.cities.find((c) => c.city === value)
    if (row && !row.codAvailable && method === 'cod') {
      const alt = settings.payments.find((p) => p.method !== 'cod')
      if (alt) setValue('paymentMethod', alt.method)
    }
  }

  const fixCart = () => {
    for (const e of lineErrors) {
      const stored = storedLines.filter((l) => l.sku === e.sku)
      if (e.available && e.available > 0) stored.forEach((l) => setQty(l.id, e.available as number))
      else removeBySku(e.sku)
    }
    setLineErrors([])
    setServerError('')
  }

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    void handleSubmit(submitOrder, focusFirstError)(e)
  }

  const submitOrder = async (v: CheckoutValues) => {
    if (lockRef.current) return
    if (lines.length === 0 || hasProblems) {
      setServerError('Please fix the items in your cart first.')
      return
    }
    lockRef.current = true
    setSubmitting(true)
    setServerError('')
    setLineErrors([])
    if (!paymentSent.current) {
      paymentSent.current = true
      trackAddPaymentInfo(pixelLines, totals.total)
    }
    try {
      const city = deliveryCity(v.city, v.otherCity)
      const order = {
        customer: {
          name: v.name,
          phone: normalizePkPhone(v.phone) ?? v.phone,
          email: v.email,
          city,
          address: v.address,
          landmark: v.landmark,
          notes: v.notes,
        },
        items: lines.map((l) => ({ sku: l.sku, qty: l.qty, hijab: l.hijab, productSku: l.product?.sku })),
        paymentMethod: v.paymentMethod,
        paymentRef: v.paymentMethod === 'cod' ? '' : v.paymentRef,
      }
      const result = await placeOrder({
        ...order,
        advance:
          needsAdvance(city) && v.screenshot
            ? { confirmed: v.advanceConfirmed, screenshot: v.screenshot }
            : undefined,
        requestId: requestIdFor(JSON.stringify(order)), // same order sent again = same id
        attribution: readAttribution(),
        honeypot: v.website,
        token: token ?? undefined,
      })
      clearRequestId()
      trackPurchase(result, (handle, sku) => productByHandle.get(handle)?.sku ?? sku)
      saveOrder(result)
      clearCart()
      router.replace(`/order/${encodeURIComponent(result.orderId)}`)
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError('Something went wrong. Please try again.')
      setServerError(err.message)
      setLineErrors(err.lineErrors)
      lockRef.current = false
      setSubmitting(false)
    }
  }

  const focusFirstError = (errs: typeof errors) => {
    const first = Object.keys(errs)[0] as keyof CheckoutValues | undefined
    if (first === 'screenshot') document.getElementById('co-screenshot')?.focus()
    else if (first === 'advanceConfirmed') document.getElementById('co-advance-confirmed')?.focus()
    else if (first) setFocus(first)
  }

  if (lines.length === 0) {
    return (
      <section className="container py-20 text-center md:py-28">
        <h1 className="h1">Your cart is empty</h1>
        <p className="mx-auto mt-3 max-w-md text-muted">Add something to your cart before checking out.</p>
        <ButtonLink href="/collections/all" className="mt-8">
          Continue shopping
        </ButtonLink>
      </section>
    )
  }

  const err = (name: keyof CheckoutValues) =>
    errors[name] ? (
      <p id={`${name}-error`} className="field-error">
        {errors[name]?.message}
      </p>
    ) : null
  const inv = (name: keyof CheckoutValues) => ({
    'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? `${name}-error` : undefined,
  })

  return (
    <section className="container py-8 md:py-14">
      <h1 className="h1">Checkout</h1>
      <p className="mt-1 flex items-center gap-2 text-sm text-muted">
        <Lock className="h-4 w-4" aria-hidden /> We only ask for what we need to deliver your order.
      </p>

      {!canOrderOnline && (
        <div role="alert" className="mt-6 border border-gold bg-surface p-4 text-sm">
          <p className="font-medium">Online ordering is not available yet.</p>
          <p className="mt-1 text-muted">The store is being set up. Please check back soon.</p>
        </div>
      )}

      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-10 lg:grid-cols-12">
        <div className="space-y-10 lg:col-span-7">
          <fieldset className="space-y-4">
            <legend className="mb-1 font-serif text-2xl">Contact</legend>
            <div>
              <label htmlFor="co-name" className="field-label">
                Full name
              </label>
              <input
                id="co-name"
                autoComplete="name"
                className="field"
                {...inv('name')}
                {...register('name')}
              />
              {err('name')}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="co-phone" className="field-label">
                  Mobile number
                </label>
                <input
                  id="co-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="0300 1234567"
                  className="field"
                  {...inv('phone')}
                  {...register('phone')}
                />
                {err('phone')}
              </div>
              <div>
                <label htmlFor="co-email" className="field-label">
                  Email (optional)
                </label>
                <input
                  id="co-email"
                  type="email"
                  autoComplete="email"
                  className="field"
                  {...inv('email')}
                  {...register('email')}
                />
                {err('email')}
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="mb-1 font-serif text-2xl">Delivery</legend>
            <div>
              <label htmlFor="co-city" className="field-label">
                City
              </label>
              <select
                id="co-city"
                className="field"
                value={city}
                onChange={(e) => pickCity(e.target.value)}
                {...inv('city')}
              >
                <option value="">Select your city</option>
                {cities.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city}
                  </option>
                ))}
                {settings.allowOtherCities && <option value={OTHER_CITY}>Other city</option>}
              </select>
              {err('city')}
              <div aria-live="polite">
                {isKarachi(toCity) && (
                  <p className="mt-2 text-sm font-medium text-ok">
                    {FREE_KARACHI}. No advance payment needed.
                  </p>
                )}
                {advanceNeeded && (
                  <p className="mt-2 text-sm">
                    Orders outside Karachi need a Rs 500 advance by bank transfer (Meezan Bank). See the
                    payment section below.
                  </p>
                )}
              </div>
            </div>
            {city === OTHER_CITY && (
              <div>
                <label htmlFor="co-other" className="field-label">
                  Your city
                </label>
                <input
                  id="co-other"
                  autoComplete="address-level2"
                  className="field"
                  {...inv('otherCity')}
                  {...register('otherCity')}
                />
                {err('otherCity')}
                <p className="mt-1 text-[13px] text-muted">
                  We will confirm delivery time and Cash on Delivery for your city by phone.
                </p>
              </div>
            )}
            <div>
              <label htmlFor="co-address" className="field-label">
                Full address
              </label>
              <textarea
                id="co-address"
                rows={3}
                autoComplete="street-address"
                placeholder="House / flat no., street, area"
                className="field h-auto py-3"
                {...inv('address')}
                {...register('address')}
              />
              {err('address')}
            </div>
            <div>
              <label htmlFor="co-landmark" className="field-label">
                Nearest landmark (optional)
              </label>
              <input id="co-landmark" className="field" {...inv('landmark')} {...register('landmark')} />
              {err('landmark')}
            </div>
            <div>
              <label htmlFor="co-notes" className="field-label">
                Order notes (optional)
              </label>
              <textarea
                id="co-notes"
                rows={2}
                className="field h-auto py-3"
                {...inv('notes')}
                {...register('notes')}
              />
              {err('notes')}
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="mb-1 font-serif text-2xl">Payment</legend>
            {settings.payments.map((p) => {
              const disabled = p.method === 'cod' && codBlocked
              const checked = method === p.method
              return (
                <div
                  key={p.method}
                  className={`border ${checked ? 'border-ink' : 'border-line'} ${disabled ? 'opacity-60' : ''}`}
                >
                  <label
                    className={`flex items-center gap-3 p-4 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <input
                      type="radio"
                      value={p.method}
                      disabled={disabled}
                      className="h-4 w-4 accent-ink"
                      {...register('paymentMethod')}
                    />
                    <span className="flex-1 text-sm font-medium">{p.label}</span>
                    {p.method === 'cod' && totals.codFee > 0 && (
                      <span className="text-[13px] text-muted">+{formatPrice(totals.codFee)}</span>
                    )}
                  </label>
                  {disabled && (
                    <p className="px-4 pb-4 text-[13px] text-muted">
                      Cash on Delivery is not available in {cityRow?.city}. Please choose another method.
                    </p>
                  )}
                  {checked && p.method !== 'cod' && (
                    <div className="space-y-4 border-t border-line bg-surface p-4">
                      <p className="text-sm">
                        Send {formatPrice(totals.balanceDue)} to the account below, then enter the transaction
                        ID.
                      </p>
                      <dl className="space-y-1 text-sm">
                        {p.details.map((d) => (
                          <div key={d.label} className="flex flex-wrap gap-x-2">
                            <dt className="text-muted">{d.label}:</dt>
                            <dd className="select-all font-medium">{d.value}</dd>
                          </div>
                        ))}
                      </dl>
                      <div>
                        <label htmlFor="co-ref" className="field-label">
                          Transaction ID
                        </label>
                        <input
                          id="co-ref"
                          autoComplete="off"
                          className="field"
                          {...inv('paymentRef')}
                          {...register('paymentRef')}
                        />
                        {err('paymentRef')}
                        <p className="mt-1 text-[13px] text-muted">
                          We confirm your order once the payment is verified.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
            {option?.method === 'cod' && (
              <p className="text-[13px] text-muted">
                {advanceNeeded
                  ? `Pay the remaining ${formatPrice(totals.balanceDue)} in cash when your order arrives.`
                  : 'Pay in cash when your order arrives.'}
              </p>
            )}
            {advanceNeeded && (
              <AdvancePayment
                balance={totals.balanceDue}
                balanceOnDelivery={method === 'cod'}
                screenshot={screenshot}
                onScreenshot={(s) => setValue('screenshot', s, { shouldValidate: !!s })}
                confirmed={advanceConfirmed}
                onConfirmed={(v) => setValue('advanceConfirmed', v, { shouldValidate: v })}
                screenshotError={errors.screenshot?.message}
                confirmedError={errors.advanceConfirmed?.message}
              />
            )}
          </fieldset>

          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden
            className="absolute -left-[9999px] h-0 w-0 opacity-0"
            {...register('website')}
          />
        </div>

        <aside aria-label="Order summary" className="lg:col-span-5">
          <div className="space-y-5 bg-surface p-5 md:p-6 lg:sticky lg:top-32">
            <div className="flex items-baseline justify-between">
              <h2 className="font-serif text-2xl">Order summary</h2>
              <Link href="/cart" className="text-[13px] underline underline-offset-4">
                Edit cart
              </Link>
            </div>
            <ul className="divide-y divide-line">
              {lines.map((l) => (
                <li key={l.id} className="flex gap-3 py-3">
                  <div className="w-14 shrink-0 self-start bg-white">
                    <Img
                      src={l.image}
                      alt=""
                      sizes="56px"
                      className="aspect-product w-full object-cover object-product"
                    />
                  </div>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="truncate font-medium">{l.title}</p>
                    <p className="text-[13px] text-muted">
                      {l.color} · Size {l.size} · Qty {l.qty}
                      {l.hijab && ' · + hijab'}
                    </p>
                    {l.problem && (
                      <p role="alert" className="mt-1 text-[13px] font-medium text-sale">
                        {l.problem}
                      </p>
                    )}
                  </div>
                  <p className="text-sm">{formatPrice(l.lineTotal)}</p>
                </li>
              ))}
            </ul>

            <OrderTotals
              totals={totals}
              balanceLabel={method === 'cod' ? 'Remaining on delivery' : 'Remaining to pay'}
            />

            {(serverError || lineErrors.length > 0) && (
              <div role="alert" className="space-y-2 border border-sale/40 bg-white p-3 text-sm text-sale">
                {serverError && <p className="font-medium">{serverError}</p>}
                {lineErrors.map((e) => (
                  <p key={e.sku}>{e.message}</p>
                ))}
                {lineErrors.length > 0 && (
                  <Button type="button" variant="outline" small onClick={fixCart}>
                    Update my cart
                  </Button>
                )}
              </div>
            )}

            <Button type="submit" full loading={submitting} disabled={!canOrderOnline}>
              Place order · {formatPrice(totals.total)}
            </Button>
            <p className="text-center text-[13px] text-muted">
              By placing your order you agree to our{' '}
              <Link href="/pages/terms" className="underline underline-offset-4">
                terms
              </Link>{' '}
              and{' '}
              <Link href="/pages/privacy" className="underline underline-offset-4">
                privacy policy
              </Link>
              .
            </p>
          </div>
        </aside>
      </form>
    </section>
  )
}
