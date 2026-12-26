'use client'

import { LANDINGS } from '@/lib/seo/landings'
import Link from 'next/link'
import { useStore } from '@/providers/storeContext'
import { NewsletterForm } from '@/components/NewsletterForm'
import { Accordion } from '@/components/ui/Accordion'
import { Img } from '@/components/ui/Img'
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'
import { FacebookIcon, InstagramIcon, TikTokIcon, YouTubeIcon } from '@/components/ui/icons'

const linkCls = 'block py-1.5 text-[15px] text-ivory/75 transition-colors hover:text-ivory'

/** Keyword pages linked from every page, so search engines and shoppers can find them. */
const FOOTER_LANDINGS = [
  'abaya-in-karachi',
  'best-abaya-in-pakistan',
  'black-abaya',
  'embroidered-abaya',
  'umrah-abaya',
]

export function Footer() {
  const { settings, nav } = useStore()
  const year = new Date().getFullYear()
  const token = useAuth((s) => s.token)
  const openChat = useUi((s) => s.openChat)

  const help = (
    <ul>
      <li>
        <Link className={linkCls} href="/track">
          Track your order
        </Link>
      </li>
      <li>
        <Link className={linkCls} href="/pages/shipping">
          Shipping & delivery
        </Link>
      </li>
      <li>
        <Link className={linkCls} href="/pages/returns">
          Damaged or wrong items
        </Link>
      </li>
      <li>
        <Link className={linkCls} href="/pages/size-guide">
          Size guide
        </Link>
      </li>
      <li>
        <Link className={linkCls} href="/pages/faq">
          FAQ
        </Link>
      </li>
      <li>
        <button type="button" className={`${linkCls} text-left`} onClick={openChat}>
          Chat with us
        </button>
      </li>
      <li>
        <Link className={linkCls} href={token ? '/account' : '/login'}>
          {token ? 'My account' : 'Log in / Sign up'}
        </Link>
      </li>
    </ul>
  )

  const shop = (
    <ul>
      {nav.map((n) => (
        <li key={n.handle}>
          <Link className={linkCls} href={n.href}>
            {n.label === 'Abayas' ? 'All abayas' : n.label}
          </Link>
        </li>
      ))}
      {FOOTER_LANDINGS.map((l) => (
        <li key={l}>
          <Link className={linkCls} href={`/${l}`}>
            {LANDINGS.find((x) => x.slug === l)?.h1}
          </Link>
        </li>
      ))}
    </ul>
  )

  const contact = (
    <div className="space-y-3 text-[15px] text-ivory/75">
      <NewsletterForm source="footer" tone="dark" />
      {settings.phoneDisplay && <p>Call: {settings.phoneDisplay}</p>}
      {settings.email && (
        <p>
          <a className="hover:text-ivory" href={`mailto:${settings.email}`}>
            {settings.email}
          </a>
        </p>
      )}
      {settings.hours && <p>{settings.hours}</p>}
      {settings.address && (
        <p>
          <span className="block text-xs font-medium uppercase tracking-brand text-ivory">Visit us</span>
          {settings.address}
        </p>
      )}
    </div>
  )

  const socials = [
    { href: settings.social.instagram, label: 'Instagram', icon: <InstagramIcon /> },
    { href: settings.social.facebook, label: 'Facebook', icon: <FacebookIcon /> },
    { href: settings.social.tiktok, label: 'TikTok', icon: <TikTokIcon /> },
    { href: settings.social.youtube, label: 'YouTube', icon: <YouTubeIcon /> },
  ].filter((s) => !!s.href)

  return (
    <footer className="mt-16 bg-ink text-ivory md:mt-24">
      <div className="container py-12 md:py-16">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-4">
            <Link href="/" aria-label={`${settings.name}, home`}>
              <Img
                src="/brand/logo-white.png"
                alt={settings.name}
                width={112}
                height={80}
                sizes="112px"
                className="h-20 w-auto"
              />
            </Link>
            <p className="mt-4 max-w-xs text-[15px] text-ivory/75">
              Premium abayas, made with care and delivered across Pakistan with Cash on Delivery.
            </p>
            {socials.length > 0 && (
              <ul className="mt-5 flex gap-2">
                {socials.map((s) => (
                  <li key={s.label}>
                    <a
                      href={s.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={s.label}
                      className="flex h-10 w-10 items-center justify-center border border-ivory/30 transition-colors hover:bg-ivory hover:text-ink"
                    >
                      {s.icon}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* desktop columns */}
          <div className="hidden gap-10 md:col-span-8 md:grid md:grid-cols-3">
            <div>
              <h2 className="mb-3 font-sans text-xs font-medium uppercase tracking-brand">Help</h2>
              {help}
            </div>
            <div>
              <h2 className="mb-3 font-sans text-xs font-medium uppercase tracking-brand">Shop</h2>
              {shop}
            </div>
            <div>
              <h2 className="mb-3 font-sans text-xs font-medium uppercase tracking-brand">Stay in touch</h2>
              {contact}
            </div>
          </div>

          {/* mobile accordions */}
          <div className="md:hidden">
            <Accordion
              headingLevel={2}
              tone="dark"
              items={[
                { id: 'help', title: 'Help', content: help },
                { id: 'shop', title: 'Shop', content: shop },
                { id: 'touch', title: 'Stay in touch', content: contact },
              ]}
            />
          </div>
        </div>
      </div>

      <div className="border-t border-ivory/15">
        <div className="container flex flex-col items-center gap-4 py-6 text-[13px] text-ivory/70 md:flex-row md:justify-between">
          <ul className="flex flex-wrap justify-center gap-2" aria-label="Payment methods">
            {settings.payments.map((p) => (
              <li
                key={p.method}
                className="border border-ivory/25 px-2.5 py-1 text-[11px] uppercase tracking-brand"
              >
                {p.label}
              </li>
            ))}
          </ul>
          <p>
            © {year} {settings.name}. All rights reserved.
          </p>
          <ul className="flex gap-4">
            <li>
              <Link className="hover:text-ivory" href="/pages/about">
                About
              </Link>
            </li>
            <li>
              <Link className="hover:text-ivory" href="/pages/privacy">
                Privacy
              </Link>
            </li>
            <li>
              <Link className="hover:text-ivory" href="/pages/terms">
                Terms
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  )
}
