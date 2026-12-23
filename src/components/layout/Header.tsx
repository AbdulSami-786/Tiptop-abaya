'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronDown, Heart, Menu, Search, ShoppingBag, User } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Img } from '@/components/ui/Img'
import { cn } from '@/lib/cn'
import { useAuth } from '@/store/auth'
import { selectCartCount, useCart } from '@/store/cart'
import { useUi } from '@/store/ui'
import { useWishlist } from '@/store/wishlist'
import { MegaMenu } from './MegaMenu'

function CountBadge({ n }: { n: number }) {
  if (!n) return null
  return (
    <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center bg-ink px-1 text-[10px] font-medium leading-none text-ivory">
      {n > 99 ? '99+' : n}
    </span>
  )
}

const iconBtn = 'relative flex h-11 w-11 items-center justify-center transition-colors hover:bg-surface'

export function Header() {
  const { settings, nav } = useStore()
  const cartCount = useCart(selectCartCount)
  const wishCount = useWishlist((s) => s.handles.length)
  const loggedIn = useAuth((s) => !!s.token)
  const { openCart, openSearch, openMenu } = useUi()
  // false on the server and on the first browser render (so both match), then follows the scroll position
  const [scrolled, setScrolled] = useState(false)
  // The menu remembers the URL it was opened at, so any navigation closes it without an effect.
  const pathname = usePathname()
  const locKey = pathname
  const [megaAt, setMegaAt] = useState<string | null>(null)
  const megaOpen = megaAt === locKey
  const setMegaOpen = (open: boolean) => setMegaAt(open ? locKey : null)
  const megaId = useId()
  const megaButton = useRef<HTMLButtonElement>(null)

  // shrink on scroll (rAF-throttled, passive)
  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setScrolled(window.scrollY > 40))
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    frame = requestAnimationFrame(onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  const closeMega = (refocus = false) => {
    setMegaOpen(false)
    if (refocus) megaButton.current?.focus()
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ivory/95 backdrop-blur">
      <div className="container">
        <div
          className={cn(
            'flex items-center justify-between transition-[height] duration-200',
            scrolled ? 'h-14 md:h-[68px]' : 'h-16 md:h-24',
          )}
        >
          <div className="flex flex-1 items-center">
            <button
              type="button"
              className={cn(iconBtn, '-ml-2 lg:hidden')}
              aria-label="Open menu"
              onClick={openMenu}
            >
              <Menu className="h-6 w-6" aria-hidden />
            </button>
            <Link
              href="/track"
              className="hidden text-xs font-medium uppercase tracking-brand text-muted transition-colors hover:text-ink lg:block"
            >
              Track order
            </Link>
          </div>

          <Link href="/" aria-label={`${settings.name}, home`} className="shrink-0">
            <Img
              src="/brand/logo-black.png"
              alt={settings.name}
              sizes="80px"
              priority
              className={cn(
                'w-auto transition-[height] duration-200',
                scrolled ? 'h-9 md:h-11' : 'h-11 md:h-14',
              )}
            />
          </Link>

          <div className="flex flex-1 items-center justify-end">
            <button type="button" className={iconBtn} aria-label="Search" onClick={openSearch}>
              <Search className="h-5 w-5" aria-hidden />
            </button>
            <Link
              href={loggedIn ? '/account' : '/login'}
              className={iconBtn}
              aria-label={loggedIn ? 'My account' : 'Log in or sign up'}
            >
              <User className="h-5 w-5" aria-hidden />
            </Link>
            <Link
              href="/wishlist"
              className={cn(iconBtn, 'hidden sm:flex')}
              aria-label={`Wishlist${wishCount ? `, ${wishCount} items` : ''}`}
            >
              <Heart className="h-5 w-5" aria-hidden />
              <CountBadge n={wishCount} />
            </Link>
            <button
              type="button"
              className={cn(iconBtn, '-mr-2 md:mr-0')}
              aria-label={`Cart${cartCount ? `, ${cartCount} items` : ''}`}
              onClick={openCart}
            >
              <ShoppingBag className="h-5 w-5" aria-hidden />
              <CountBadge n={cartCount} />
            </button>
          </div>
        </div>

        <div className="relative hidden lg:block" onMouseLeave={() => closeMega()}>
          <nav aria-label="Main" onKeyDown={(e) => e.key === 'Escape' && megaOpen && closeMega(true)}>
            <ul className="flex items-center justify-center gap-9 pb-3">
              {nav.map((item) => (
                <li key={item.handle} onMouseEnter={() => setMegaOpen(!!item.mega)}>
                  {item.mega ? (
                    <div className="flex items-center gap-1">
                      {/* clicking the word goes straight to the full shop page; hovering opens the menu */}
                      <Link
                        href={item.href}
                        aria-current={pathname === item.href ? 'page' : undefined}
                        className={cn(
                          'block py-1 text-sm font-medium uppercase tracking-brand hover:text-gold',
                          pathname === item.href && 'underline underline-offset-8',
                        )}
                      >
                        {item.label}
                      </Link>
                      <button
                        ref={megaButton}
                        type="button"
                        aria-label={`${item.label} menu`}
                        aria-expanded={megaOpen}
                        aria-controls={megaId}
                        onClick={() => setMegaOpen(!megaOpen)}
                        className="flex h-6 w-6 items-center justify-center hover:text-gold"
                      >
                        <ChevronDown
                          className={cn('h-3.5 w-3.5 transition-transform', megaOpen && 'rotate-180')}
                          aria-hidden
                        />
                      </button>
                    </div>
                  ) : (
                    <Link
                      href={item.href}
                      aria-current={pathname === item.href ? 'page' : undefined}
                      className={cn(
                        'block py-1 text-sm font-medium uppercase tracking-brand hover:text-gold',
                        item.sale && 'text-sale hover:text-sale/80',
                        pathname === item.href && 'underline underline-offset-8',
                      )}
                    >
                      {item.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
          {megaOpen && <MegaMenu id={megaId} onNavigate={() => closeMega()} />}
        </div>
      </div>
    </header>
  )
}
