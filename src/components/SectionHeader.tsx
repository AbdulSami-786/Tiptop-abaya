'use client'

import Link from 'next/link'
import { cn } from '@/lib/cn'

interface Props {
  title: string
  eyebrow?: string
  /** "View all" style link */
  href?: string
  linkLabel?: string
  align?: 'left' | 'center'
  as?: 'h1' | 'h2' | 'h3'
  id?: string
}

export function SectionHeader({
  title,
  eyebrow,
  href,
  linkLabel = 'View all',
  align = 'left',
  as: Tag = 'h2',
  id,
}: Props) {
  return (
    <div
      className={cn(
        'mb-6 flex items-end justify-between gap-4 md:mb-10',
        align === 'center' && 'flex-col items-center text-center',
      )}
    >
      <div>
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <Tag id={id} className="h2">
          {title}
        </Tag>
      </div>
      {href && (
        <Link
          href={href}
          className="shrink-0 text-sm font-medium uppercase tracking-brand underline underline-offset-4"
        >
          {linkLabel}
        </Link>
      )}
    </div>
  )
}
