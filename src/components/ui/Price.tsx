'use client'

import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'

interface PriceProps {
  price: number
  compareAt?: number | null
  className?: string
  size?: 'sm' | 'md' | 'lg'
}

const sizes = { sm: 'text-sm', md: 'text-[15px]', lg: 'text-xl md:text-2xl' }

export function Price({ price, compareAt, className, size = 'md' }: PriceProps) {
  const onSale = !!compareAt && compareAt > price
  return (
    <p className={cn('flex flex-wrap items-baseline gap-x-2', sizes[size], className)}>
      <span className={cn('font-medium', onSale && 'text-sale')}>
        <span className="sr-only">{onSale ? 'Sale price ' : 'Price '}</span>
        {formatPrice(price)}
      </span>
      {onSale && (
        <s className="text-[0.85em] text-muted">
          <span className="sr-only">Regular price </span>
          {formatPrice(compareAt)}
        </s>
      )}
    </p>
  )
}
