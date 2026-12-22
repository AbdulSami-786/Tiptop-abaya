'use client'

import Link from 'next/link'
import { Heart, MessageCircle, PackageSearch, User } from 'lucide-react'
import { useStore } from '@/providers/storeContext'
import { Accordion } from '@/components/ui/Accordion'
import { Drawer } from '@/components/ui/Drawer'
import { Swatch } from '@/components/ui/Swatch'
import { cn } from '@/lib/cn'
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'

const row = 'block border-b border-line py-4 text-sm font-medium uppercase tracking-brand'

/** Left drawer with an accordion for "Abayas" (style / fabric / colour). */
export function MobileMenu() {
  const { menuOpen, closeMenu, openChat } = useUi()
  const { nav, mega } = useStore()
  const loggedIn = useAuth((s) => !!s.token)
  const sub = 'block py-2 text-[15px] text-muted hover:text-ink'

  return (
    <Drawer open={menuOpen} onClose={closeMenu} title="Menu" side="left">
      <nav aria-label="Mobile" className="px-5 pb-8">
        <ul>
          {nav.map((item) =>
            item.mega ? (
              <li key={item.handle} className="border-b border-line">
                <Accordion
                  bordered={false}
                  items={[
                    {
                      id: 'abayas',
                      title: item.label,
                      content: (
                        <div className="space-y-5 pl-1">
                          <Link
                            href="/collections/all"
                            onClick={closeMenu}
                            className="block text-sm font-medium underline underline-offset-4"
                          >
                            Shop all abayas
                          </Link>
                          <div>
                            <h3 className="eyebrow mb-1">By style</h3>
                            {mega.styles.map((s) => (
                              <Link key={s.href} href={s.href} onClick={closeMenu} className={sub}>
                                {s.label}
                              </Link>
                            ))}
                          </div>
                          <div>
                            <h3 className="eyebrow mb-1">By fabric</h3>
                            {mega.fabrics.map((s) => (
                              <Link key={s.href} href={s.href} onClick={closeMenu} className={sub}>
                                {s.label}
                              </Link>
                            ))}
                          </div>
                          <div>
                            <h3 className="eyebrow mb-1">By colour</h3>
                            <div className="grid grid-cols-2 gap-x-4">
                              {mega.colors.map((c) => (
                                <Link
                                  key={c.href}
                                  href={c.href}
                                  onClick={closeMenu}
                                  className={cn(sub, 'flex items-center gap-2')}
                                >
                                  <Swatch name={c.label} hex={c.hex} size="xs" />
                                  {c.label}
                                </Link>
                              ))}
                            </div>
                          </div>
                        </div>
                      ),
                    },
                  ]}
                />
              </li>
            ) : (
              <li key={item.handle}>
                <Link href={item.href} onClick={closeMenu} className={cn(row, item.sale && 'text-sale')}>
                  {item.label}
                </Link>
              </li>
            ),
          )}
        </ul>
        <ul className="mt-6 space-y-1">
          <li>
            <Link
              href={loggedIn ? '/account' : '/login'}
              onClick={closeMenu}
              className="flex items-center gap-3 py-2.5 text-[15px]"
            >
              <User className="h-5 w-5" aria-hidden /> {loggedIn ? 'My account' : 'Log in / Sign up'}
            </Link>
          </li>
          <li>
            <Link href="/track" onClick={closeMenu} className="flex items-center gap-3 py-2.5 text-[15px]">
              <PackageSearch className="h-5 w-5" aria-hidden /> Track your order
            </Link>
          </li>
          <li>
            <Link href="/wishlist" onClick={closeMenu} className="flex items-center gap-3 py-2.5 text-[15px]">
              <Heart className="h-5 w-5" aria-hidden /> Wishlist
            </Link>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                closeMenu()
                openChat()
              }}
              className="flex items-center gap-3 py-2.5 text-[15px]"
            >
              <MessageCircle className="h-5 w-5" aria-hidden /> Chat with us
            </button>
          </li>
        </ul>
      </nav>
    </Drawer>
  )
}
