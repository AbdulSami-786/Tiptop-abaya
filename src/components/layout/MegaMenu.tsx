'use client'

import Link from 'next/link'
import { useStore } from '@/providers/storeContext'
import { Img } from '@/components/ui/Img'
import { Swatch } from '@/components/ui/Swatch'
import { formatPrice } from '@/lib/format'

interface Props {
  id: string
  onNavigate: () => void
}

/** "Abayas" panel: By style / By fabric / By colour (built from the catalogue) and a featured piece. */
export function MegaMenu({ id, onNavigate }: Props) {
  const { mega, catalog } = useStore()
  const featured = [...catalog.products].sort((a, b) => b.id - a.id)[0]
  const link = 'block py-1 text-[15px] text-muted transition-colors hover:text-ink'

  return (
    <div
      id={id}
      className="absolute inset-x-0 top-full z-40 animate-fade-in border-b border-line bg-ivory shadow-lg"
    >
      <div className="container grid grid-cols-12 gap-8 py-8">
        <div className="col-span-2">
          <h3 className="mb-3 font-sans text-xs font-medium uppercase tracking-brand">By style</h3>
          <ul>
            {mega.styles.map((s) => (
              <li key={s.href}>
                <Link href={s.href} onClick={onNavigate} className={link}>
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
          <Link
            href="/collections/all"
            onClick={onNavigate}
            className="mt-4 inline-block text-sm font-medium underline underline-offset-4"
          >
            Shop all abayas
          </Link>
        </div>
        <div className="col-span-2">
          <h3 className="mb-3 font-sans text-xs font-medium uppercase tracking-brand">By fabric</h3>
          <ul>
            {mega.fabrics.map((s) => (
              <li key={s.href}>
                <Link href={s.href} onClick={onNavigate} className={link}>
                  {s.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="col-span-4">
          <h3 className="mb-3 font-sans text-xs font-medium uppercase tracking-brand">By colour</h3>
          <ul className="grid grid-cols-2 gap-x-6">
            {mega.colors.map((c) => (
              <li key={c.href}>
                <Link href={c.href} onClick={onNavigate} className={`${link} flex items-center gap-2.5`}>
                  <Swatch name={c.label} hex={c.hex} size="xs" />
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        {featured && (
          <div className="col-span-4">
            <Link
              href={`/products/${featured.handle}`}
              onClick={onNavigate}
              className="group flex items-center gap-4"
            >
              <div className="w-32 shrink-0 overflow-hidden bg-surface">
                <Img
                  src={featured.images[0]}
                  alt=""
                  sizes="128px"
                  className="aspect-product w-full object-cover object-product transition-transform duration-500 group-hover:scale-105"
                />
              </div>
              <div>
                <p className="eyebrow">Just in</p>
                <p className="mt-1 font-serif text-2xl leading-tight">{featured.title}</p>
                <p className="mt-1 text-sm text-muted">{formatPrice(featured.price)}</p>
                <span className="mt-3 inline-block text-sm font-medium underline underline-offset-4">
                  Shop now
                </span>
              </div>
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
