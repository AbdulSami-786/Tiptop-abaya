'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react'
import { useModal } from '@/hooks/useModal'

interface Props {
  images: string[]
  index: number
  title: string
  onIndex: (i: number) => void
  onClose: () => void
}

/** Full-screen viewer: arrows/keys to browse, click or the zoom button for 2.2× zoom that follows the pointer. */
export function Lightbox({ images, index, title, onIndex, onClose }: Props) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(false)
  const [origin, setOrigin] = useState({ x: 50, y: 50 })
  useModal(true, onClose, panelRef)

  const go = (delta: number) => {
    setZoom(false)
    onIndex((index + delta + images.length) % images.length)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        setZoom(false)
        onIndex((index + 1) % images.length)
      } else if (e.key === 'ArrowLeft') {
        setZoom(false)
        onIndex((index - 1 + images.length) % images.length)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [index, images.length, onIndex])

  const track = (e: PointerEvent<HTMLDivElement>) => {
    if (!zoom) return
    const r = e.currentTarget.getBoundingClientRect()
    setOrigin({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 })
  }

  const btn = 'flex h-11 w-11 items-center justify-center bg-ivory/90 hover:bg-ivory'
  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} photos`}
      tabIndex={-1}
      className="fixed inset-0 z-[60] flex animate-fade-in flex-col bg-ink/95 outline-none"
    >
      <div className="flex items-center justify-between p-3 text-ivory">
        <p className="text-sm tracking-wide" aria-live="polite">
          {index + 1} / {images.length}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className={`${btn} text-ink`}
            aria-label={zoom ? 'Zoom out' : 'Zoom in'}
            onClick={() => setZoom((z) => !z)}
          >
            {zoom ? <ZoomOut className="h-5 w-5" aria-hidden /> : <ZoomIn className="h-5 w-5" aria-hidden />}
          </button>
          <button
            type="button"
            className={`${btn} text-ink`}
            aria-label="Close photo viewer"
            onClick={onClose}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          onClick={() => setZoom((z) => !z)}
          onPointerMove={track}
          className={`h-full w-full overflow-hidden ${zoom ? 'cursor-zoom-out' : 'cursor-zoom-in'}`}
        >
          <img
            src={images[index]}
            alt={`${title}, photo ${index + 1} of ${images.length}`}
            draggable={false}
            className="mx-auto h-full max-w-full select-none object-contain transition-transform duration-200 motion-reduce:transition-none"
            style={{
              transform: zoom ? 'scale(2.2)' : 'scale(1)',
              transformOrigin: `${origin.x}% ${origin.y}%`,
            }}
          />
        </div>
        {images.length > 1 && (
          <>
            <button
              type="button"
              className={`${btn} absolute left-3 top-1/2 -translate-y-1/2 text-ink`}
              aria-label="Previous photo"
              onClick={() => go(-1)}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <button
              type="button"
              className={`${btn} absolute right-3 top-1/2 -translate-y-1/2 text-ink`}
              aria-label="Next photo"
              onClick={() => go(1)}
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
