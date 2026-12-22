'use client'

import { Heart } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useWishlist } from '@/store/wishlist'

interface Props {
  handle: string
  title: string
  className?: string
}

export function WishlistButton({ handle, title, className }: Props) {
  const saved = useWishlist((s) => s.handles.includes(handle))
  const toggle = useWishlist((s) => s.toggle)
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? `Remove ${title} from wishlist` : `Add ${title} to wishlist`}
      onClick={() => toggle(handle)}
      className={cn(
        'flex h-9 w-9 items-center justify-center bg-ivory/90 backdrop-blur-sm transition-colors hover:bg-ivory',
        className,
      )}
    >
      <Heart className={cn('h-[18px] w-[18px]', saved && 'fill-sale text-sale')} aria-hidden />
    </button>
  )
}
