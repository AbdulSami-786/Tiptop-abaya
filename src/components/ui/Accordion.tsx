'use client'

import { useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/cn'

export interface AccordionItem {
  id: string
  title: ReactNode
  content: ReactNode
}

interface AccordionProps {
  items: AccordionItem[]
  /** allow several panels open at once */
  multiple?: boolean
  defaultOpen?: string[]
  className?: string
  tone?: 'light' | 'dark'
  /** false = no top/bottom border (the parent draws its own) */
  bordered?: boolean
  /** heading level of each title (3 by default; use 2 when the accordion follows the page's h1 directly) */
  headingLevel?: 2 | 3
}

/** Disclosure list: buttons with aria-expanded/aria-controls, closed panels are `hidden` (not focusable). */
export function Accordion({
  items,
  multiple = false,
  defaultOpen = [],
  className,
  tone = 'light',
  bordered = true,
  headingLevel = 3,
}: AccordionProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const [open, setOpen] = useState<string[]>(defaultOpen)
  const uid = useId()
  const toggle = (id: string) =>
    setOpen((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : multiple ? [...cur, id] : [id]))

  return (
    <div
      className={cn(
        'divide-y',
        tone === 'dark' ? 'divide-ivory/15' : 'divide-line',
        bordered && (tone === 'dark' ? 'border-y border-ivory/15' : 'border-y border-line'),
        className,
      )}
    >
      {items.map((item) => {
        const isOpen = open.includes(item.id)
        const btnId = `${uid}-btn-${item.id}`
        const panelId = `${uid}-panel-${item.id}`
        return (
          <div key={item.id}>
            <Heading className="font-sans text-base">
              <button
                type="button"
                id={btnId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggle(item.id)}
                className="flex w-full items-center justify-between gap-4 py-4 text-left text-sm font-medium uppercase tracking-brand"
              >
                <span>{item.title}</span>
                <ChevronDown
                  className={cn('h-4 w-4 shrink-0 transition-transform', isOpen && 'rotate-180')}
                  aria-hidden
                />
              </button>
            </Heading>
            <div
              id={panelId}
              role="region"
              aria-labelledby={btnId}
              hidden={!isOpen}
              className="animate-fade-in pb-5 text-[15px] leading-relaxed"
            >
              {item.content}
            </div>
          </div>
        )
      })}
    </div>
  )
}
