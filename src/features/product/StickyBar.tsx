'use client'

import { Img } from '@/components/ui/Img'
import { Button } from '@/components/ui/Button'
import { formatPrice } from '@/lib/format'

interface Props {
  visible: boolean
  image: string
  title: string
  price: number
  size: string
  onAdd: () => void
}

/** Mobile bar that appears once the main Add to cart button has scrolled out of view. */
export function StickyBar({ visible, image, title, price, size, onAdd }: Props) {
  if (!visible) return null
  return (
    <div
      role="region"
      aria-label="Quick purchase"
      className="fixed inset-x-0 bottom-0 z-30 animate-slide-in-up border-t border-line bg-ivory/95 p-3 backdrop-blur md:hidden"
    >
      <div className="flex items-center gap-3">
        <div className="w-11 shrink-0 bg-surface">
          <Img
            src={image}
            alt=""
            sizes="44px"
            className="aspect-product w-full object-cover object-product"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium uppercase tracking-brand">{title}</p>
          <p className="text-[13px] text-muted">
            {formatPrice(price)} · {size ? `Size ${size}` : 'Select a size'}
          </p>
        </div>
        <Button small onClick={onAdd}>
          Add to cart
        </Button>
      </div>
    </div>
  )
}
