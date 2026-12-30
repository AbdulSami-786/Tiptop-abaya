import { Link } from '@/router'
import { X } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Img } from '@/components/ui/Img'
import { QuantityStepper } from '@/components/ui/QuantityStepper'
import { formatPrice } from '@/lib/format'
import { includesFreeScarf } from '@/lib/product'
import { useCart } from '@/store/cart'
import type { PricedLine } from './useCartLines'

interface Props {
  line: PricedLine
  /** called when a link inside the line is followed (closes the drawer) */
  onNavigate?: () => void
  /** hide the hijab checkbox (e.g. on the thank-you page) */
  readOnly?: boolean
}

export function CartLineItem({ line, onNavigate, readOnly }: Props) {
  const setQty = useCart((s) => s.setQty)
  const remove = useCart((s) => s.remove)
  const toggleHijab = useCart((s) => s.toggleHijab)
  const { settings } = useStore()
  const addon = settings.pricing.hijabAddonPrice
  const freeScarf = !!line.product && includesFreeScarf(line.product)
  const url = `/products/${line.handle}`

  return (
    <li className="flex gap-4 py-5">
      <Link
        href={url}
        onClick={onNavigate}
        className="w-20 shrink-0 self-start bg-surface md:w-24"
        tabIndex={-1}
        aria-hidden
      >
        <Img
          src={line.image}
          alt=""
          sizes="96px"
          className="aspect-product w-full object-cover object-product"
        />
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={url}
              onClick={onNavigate}
              className="block truncate text-[13px] font-medium uppercase tracking-brand hover:underline"
            >
              {line.title}
            </Link>
            <p className="mt-1 text-[13px] text-muted">
              {line.color} · Size {line.size}
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={() => remove(line.id)}
              aria-label={`Remove ${line.title}, ${line.color}, size ${line.size}`}
              className="-mr-1.5 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center text-muted hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>

        {freeScarf && <p className="mt-1 text-[13px] text-ok">Scarf free</p>}
        {!readOnly && addon > 0 && (!freeScarf || line.hijab) && (
          <label className="mt-2 flex cursor-pointer items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={line.hijab}
              onChange={() => toggleHijab(line.id)}
              className="h-4 w-4 accent-ink"
            />
            Matching hijab <span className="text-muted">+{formatPrice(addon)}</span>
          </label>
        )}
        {readOnly && line.hijab && <p className="mt-1 text-[13px] text-muted">+ Matching hijab</p>}

        {line.problem && (
          <p role="alert" className="mt-2 text-[13px] font-medium text-sale">
            {line.problem}
          </p>
        )}

        <div className="mt-3 flex items-center justify-between">
          {readOnly ? (
            <span className="text-sm text-muted">Qty {line.qty}</span>
          ) : (
            <QuantityStepper
              compact
              value={line.qty}
              max={Math.max(1, line.maxQty)}
              onChange={(n) => setQty(line.id, n)}
              label={`Quantity for ${line.title}`}
            />
          )}
          <span className="text-[15px] font-medium">{formatPrice(line.lineTotal)}</span>
        </div>
      </div>
    </li>
  )
}
