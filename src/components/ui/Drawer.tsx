'use client'

import { useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useModal } from '@/hooks/useModal'
import { cn } from '@/lib/cn'

type Side = 'left' | 'right' | 'bottom'

interface DrawerProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  side?: Side
  children: ReactNode
  footer?: ReactNode
  className?: string
  /** extra classes for the scrolling body */
  bodyClassName?: string
}

const panelBySide: Record<Side, string> = {
  right: 'right-0 top-0 h-full w-full max-w-[440px] animate-slide-in-right',
  left: 'left-0 top-0 h-full w-full max-w-[400px] animate-slide-in-left',
  bottom: 'bottom-0 left-0 right-0 max-h-[88vh] rounded-t-sm animate-slide-in-up',
}

/** Accessible modal panel (see useModal): focus trap, Esc/backdrop close, scroll lock, focus restore. */
export function Drawer({
  open,
  onClose,
  title,
  side = 'right',
  children,
  footer,
  className,
  bodyClassName,
}: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useModal(open, onClose, panelRef)

  if (!open) return null
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade-in bg-ink/45" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'absolute flex flex-col bg-ivory shadow-2xl outline-none motion-reduce:animate-none',
          panelBySide[side],
          className,
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-5">
          <h2 id={titleId} className="font-sans text-sm font-medium uppercase tracking-brand">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 flex h-10 w-10 items-center justify-center hover:bg-surface"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', bodyClassName)}>
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-line bg-ivory p-5">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
