'use client'

import { useMemo, useState } from 'react'
import { Drawer } from '@/components/ui/Drawer'
import { Markdown } from '@/components/Markdown'
import { cn } from '@/lib/cn'
import { getMarkdown, splitSizeGuide } from '@/lib/content'

type Lang = 'en' | 'ur'

/** Size table (inches), height-to-size guide and how to measure, with an English / Urdu switch. Loaded on demand. */
export default function SizeGuideDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [lang, setLang] = useState<Lang>('en')
  const guide = useMemo(() => splitSizeGuide(getMarkdown('size-guide')), [])
  const tab = (l: Lang, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={lang === l}
      onClick={() => setLang(l)}
      className={cn(
        'h-10 flex-1 border text-sm uppercase tracking-brand',
        lang === l ? 'border-ink bg-ink text-ivory' : 'border-line bg-white',
      )}
    >
      {label}
    </button>
  )
  return (
    <Drawer open={open} onClose={onClose} title="Size guide">
      <div className="px-5 py-5">
        {guide.ur && (
          <div role="tablist" aria-label="Language" className="mb-5 flex">
            {tab('en', 'English')}
            {tab('ur', 'اردو')}
          </div>
        )}
        {lang === 'en' || !guide.ur ? (
          <Markdown className="[&_h1]:text-3xl">{guide.en}</Markdown>
        ) : (
          <div dir="rtl" lang="ur" className="font-urdu text-lg leading-[2.2]">
            <h2 className="mb-3 font-urdu text-2xl">سائز گائیڈ</h2>
            <p>{guide.ur}</p>
          </div>
        )}
      </div>
    </Drawer>
  )
}
