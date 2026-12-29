import { useState, type ChangeEvent } from 'react'
import { Check, Copy, Upload } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { ADVANCE_ACCOUNT, ADVANCE_AMOUNT } from '@/lib/advance'
import { formatPrice } from '@/lib/format'
import { prepareScreenshot, type Screenshot } from '@/lib/screenshot'

interface Props {
  /** what is left after the advance */
  balance: number
  balanceOnDelivery: boolean
  screenshot: Screenshot | null
  onScreenshot: (s: Screenshot | null) => void
  confirmed: boolean
  onConfirmed: (v: boolean) => void
  screenshotError?: string
  confirmedError?: string
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // older browsers and pages without https
    const el = document.createElement('textarea')
    el.value = text
    el.style.position = 'fixed'
    el.style.opacity = '0'
    document.body.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    el.remove()
    return ok
  }
}

/** The mandatory advance for orders outside Karachi: why, where to send it, and the screenshot upload. */
export function AdvancePayment(p: Props) {
  const [copied, setCopied] = useState(false)
  const [reading, setReading] = useState(false)
  const [fileError, setFileError] = useState('')
  const amount = formatPrice(ADVANCE_AMOUNT)

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    const file = input.files?.[0]
    if (!file) return
    setFileError('')
    setReading(true)
    p.onScreenshot(null)
    try {
      p.onScreenshot(await prepareScreenshot(file))
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Please try another picture.')
    } finally {
      input.value = '' // so the same file can be picked again
      setReading(false)
    }
  }

  const copy = async () => {
    if (!(await copyText(ADVANCE_ACCOUNT.number))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  const error = fileError || p.screenshotError
  return (
    <section aria-labelledby="advance-title" className="space-y-5 border border-gold bg-surface p-4 md:p-5">
      <div>
        <h3 id="advance-title" className="font-serif text-2xl">
          {amount} advance payment required
        </h3>
        <p className="mt-1 text-sm text-muted">
          Send {amount} by online bank transfer to {ADVANCE_ACCOUNT.method}, then upload the payment
          screenshot. The remaining {formatPrice(p.balance)}{' '}
          {p.balanceOnDelivery ? 'is paid in cash on delivery' : 'is paid as shown above'}.
        </p>
      </div>

      <dl className="space-y-2 border border-line bg-white p-4 text-sm">
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-muted">Advance amount</dt>
          <dd className="font-medium">{amount}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-muted">Payment method</dt>
          <dd className="font-medium">Online bank transfer</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-muted">Bank</dt>
          <dd className="font-medium">{ADVANCE_ACCOUNT.method}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-muted">Account number</dt>
          <dd className="select-all font-medium">{ADVANCE_ACCOUNT.number}</dd>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-muted">Account title</dt>
          <dd className="font-medium">{ADVANCE_ACCOUNT.title}</dd>
        </div>
        <div className="pt-2">
          <Button type="button" variant="outline" small full onClick={() => void copy()}>
            {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            <span aria-live="polite">{copied ? 'Copied' : 'Copy account number'}</span>
          </Button>
        </div>
      </dl>

      <div>
        <p className="field-label">Payment screenshot (JPG, JPEG or PNG)</p>
        <label
          className={`flex cursor-pointer items-center gap-4 border border-dashed bg-white p-4 text-sm focus-within:border-ink hover:border-ink ${error ? 'border-sale' : 'border-line'}`}
        >
          {p.screenshot ? (
            <img
              src={`data:${p.screenshot.type};base64,${p.screenshot.data}`}
              alt="Your payment screenshot"
              className="h-20 w-14 shrink-0 border border-line object-cover"
            />
          ) : (
            <Upload className="h-5 w-5 shrink-0" aria-hidden />
          )}
          <span className="min-w-0 flex-1" aria-live="polite">
            <span className="block truncate font-medium">
              {reading ? 'Reading picture…' : (p.screenshot?.name ?? 'Upload payment screenshot')}
            </span>
            <span className="block text-[13px] text-muted">
              {p.screenshot ? 'Tap to change' : 'Required to place your order'}
            </span>
          </span>
          <input
            id="co-screenshot"
            type="file"
            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
            aria-label="Upload payment screenshot"
            aria-invalid={!!error}
            aria-describedby={error ? 'screenshot-error' : undefined}
            className="sr-only"
            onChange={(e) => void pick(e)}
          />
        </label>
        {error && (
          <p id="screenshot-error" role="alert" className="field-error">
            {error}
          </p>
        )}
      </div>

      <div>
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input
            id="co-advance-confirmed"
            type="checkbox"
            checked={p.confirmed}
            onChange={(e) => p.onConfirmed(e.target.checked)}
            aria-invalid={!!p.confirmedError}
            aria-describedby={p.confirmedError ? 'advanceConfirmed-error' : undefined}
            className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
          />
          <span>I confirm that I have transferred {amount} to the account above.</span>
        </label>
        {p.confirmedError && (
          <p id="advanceConfirmed-error" role="alert" className="field-error">
            {p.confirmedError}
          </p>
        )}
        <p className="mt-2 text-[13px] text-muted">We check every payment before we confirm the order.</p>
      </div>

      <div className="space-y-2 border-t border-line pt-4 text-[13px] leading-relaxed text-muted">
        <p className="text-sm font-medium text-ink">Why is a Rs. 500 advance payment required?</p>
        <p>
          For deliveries outside Karachi, we require a small advance payment of Rs. 500 to confirm your order.
        </p>
        <p>
          Unfortunately, some out-of-city customers do not receive or respond to courier delivery attempts.
          This results in unnecessary courier charges, return shipping costs, and financial losses for our
          business.
        </p>
        <p>This small advance helps us confirm genuine orders and avoid unnecessary delivery expenses.</p>
        <p>The remaining amount can be paid through Cash on Delivery.</p>
        <p>Thank you for understanding and supporting our small business!</p>
      </div>
    </section>
  )
}
