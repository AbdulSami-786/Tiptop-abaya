'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Check } from 'lucide-react'
import { z } from 'zod'
import { useStore } from '@/providers/storeContext'
import { Button, ButtonAnchor } from '@/components/ui/Button'
import { ApiError, trackOrder } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatDate, formatPrice } from '@/lib/format'
import { isValidPkPhone, normalizePkPhone } from '@/lib/phone'
import type { OrderStatus, TrackResult } from '@/lib/types'

const schema = z.object({
  orderId: z.string().trim().min(5, 'Please enter your order number, e.g. TT-250101-AB12'),
  phone: z
    .string()
    .trim()
    .min(1, 'Please enter the phone number you ordered with')
    .refine(isValidPkPhone, 'Enter a Pakistani mobile number, e.g. 0300 1234567'),
})
type Values = z.infer<typeof schema>

const STEPS: { status: OrderStatus; label: string; note: string }[] = [
  { status: 'New', label: 'Order placed', note: 'We have received your order.' },
  { status: 'Confirmed', label: 'Confirmed', note: 'Your order is confirmed and being prepared.' },
  { status: 'Dispatched', label: 'Dispatched', note: 'Your parcel is on its way.' },
  { status: 'Delivered', label: 'Delivered', note: 'Your parcel has arrived.' },
]

export default function TrackPage() {
  const params = useSearchParams()
  const { settings } = useStore()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { orderId: params.get('order') ?? '', phone: '' },
  })
  const [result, setResult] = useState<TrackResult | null>(null)
  const [error, setError] = useState('')

  const onSubmit = handleSubmit(async (v) => {
    setError('')
    setResult(null)
    try {
      setResult(await trackOrder(v.orderId.toUpperCase(), normalizePkPhone(v.phone) ?? v.phone))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')
    }
  })

  const trackUrl =
    result && result.trackingNumber && settings.courierTrackingUrl
      ? settings.courierTrackingUrl.replace('{tracking}', encodeURIComponent(result.trackingNumber))
      : ''
  const stepIndex = result ? STEPS.findIndex((s) => s.status === result.status) : -1
  const stopped = result?.status === 'Cancelled' || result?.status === 'Returned'

  return (
    <section className="container max-w-2xl py-10 md:py-16">
      <h1 className="h1 text-center">Track your order</h1>
      <p className="mx-auto mt-3 max-w-md text-center text-muted">
        Enter your order number and the phone number you used when ordering.
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-4">
        <div>
          <label htmlFor="tr-order" className="field-label">
            Order number
          </label>
          <input
            id="tr-order"
            autoCapitalize="characters"
            autoComplete="off"
            className="field uppercase"
            aria-invalid={!!errors.orderId}
            {...register('orderId')}
          />
          {errors.orderId && <p className="field-error">{errors.orderId.message}</p>}
        </div>
        <div>
          <label htmlFor="tr-phone" className="field-label">
            Phone number
          </label>
          <input
            id="tr-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="0300 1234567"
            className="field"
            aria-invalid={!!errors.phone}
            {...register('phone')}
          />
          {errors.phone && <p className="field-error">{errors.phone.message}</p>}
        </div>
        <Button type="submit" full loading={isSubmitting}>
          Track order
        </Button>
      </form>

      <div aria-live="polite">
        {error && (
          <p role="alert" className="mt-6 border border-sale/40 bg-surface p-4 text-sm text-sale">
            {error}
          </p>
        )}

        {result && (
          <div className="mt-10 border border-line p-5 md:p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-medium tracking-wide">{result.orderId}</h2>
              {result.createdAt && (
                <p className="text-sm text-muted">Placed {formatDate(result.createdAt)}</p>
              )}
            </div>

            {stopped ? (
              <p className="mt-5 bg-surface p-4 text-sm">
                <strong className="font-medium">This order was {result.status.toLowerCase()}.</strong> If you
                have questions, please use the chat button and quote your order number.
              </p>
            ) : (
              <ol className="mt-6">
                {STEPS.map((s, i) => {
                  const done = i <= stepIndex
                  return (
                    <li
                      key={s.status}
                      className="relative flex gap-4 pb-6 last:pb-0"
                      aria-current={i === stepIndex ? 'step' : undefined}
                    >
                      {i < STEPS.length - 1 && (
                        <span
                          aria-hidden
                          className={cn(
                            'absolute left-[13px] top-7 h-[calc(100%-28px)] w-px',
                            i < stepIndex ? 'bg-ink' : 'bg-line',
                          )}
                        />
                      )}
                      <span
                        className={cn(
                          'z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border',
                          done ? 'border-ink bg-ink text-ivory' : 'border-line bg-white',
                        )}
                      >
                        {done && <Check className="h-4 w-4" aria-hidden />}
                      </span>
                      <div>
                        <p className={cn('text-sm font-medium', !done && 'text-muted')}>{s.label}</p>
                        {i === stepIndex && <p className="text-[13px] text-muted">{s.note}</p>}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}

            {result.trackingNumber && (
              <div className="mt-6 border-t border-line pt-5 text-sm">
                <p>
                  {settings.courierName ? `${settings.courierName} tracking number` : 'Tracking number'}:{' '}
                  <strong className="select-all font-medium">{result.trackingNumber}</strong>
                </p>
                {trackUrl && (
                  <ButtonAnchor
                    href={trackUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="outline"
                    small
                    className="mt-3"
                  >
                    Track with courier
                  </ButtonAnchor>
                )}
              </div>
            )}

            <ul className="mt-6 divide-y divide-line border-t border-line text-sm">
              {result.items.map((i, n) => (
                <li key={n} className="py-2">
                  {i.title}{' '}
                  <span className="text-muted">
                    · {i.color} · Size {i.size} · Qty {i.qty}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm">
              Total: <strong className="font-medium">{formatPrice(result.total)}</strong>
              {result.city && <span className="text-muted"> · Delivering to {result.city}</span>}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
