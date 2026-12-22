'use client'

import { lazy, Suspense } from 'react'
import { usePathname } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { MessageCircle, X } from 'lucide-react'
import { cn } from '@/lib/cn'
import { chatUnread } from '@/lib/api'
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'

// The conversation itself is only downloaded when someone opens it.
const ChatPanel = lazy(() => import('@/features/chat/ChatPanel'))

/** Floating "chat with us" button (bottom right). Guests are asked to log in or sign up first. */
export function ChatWidget() {
  const token = useAuth((s) => s.token)
  const { chatOpen, openChat, closeChat, stickyBarVisible } = useUi()
  const pathname = usePathname()
  const next = encodeURIComponent(pathname)

  // a light check for new replies while the chat is closed (about once a minute, only when the tab is visible)
  const unread = useQuery({
    queryKey: ['chat-unread', token],
    queryFn: () => chatUnread(token!),
    enabled: !!token && !chatOpen,
    refetchInterval: () =>
      typeof document !== 'undefined' && document.visibilityState === 'visible' ? 60_000 : false,
    retry: false,
  })
  const count = token && !chatOpen ? (unread.data ?? 0) : 0

  return (
    <>
      {chatOpen && (
        <div
          role="dialog"
          aria-label="Chat with us"
          className={cn(
            'fixed z-50 flex flex-col border border-line bg-ivory shadow-2xl',
            // phones: full width sheet; larger screens: a floating card
            'inset-x-0 bottom-0 h-[min(34rem,calc(100dvh-4rem))] md:inset-x-auto md:bottom-6 md:right-6 md:w-[380px]',
          )}
        >
          <div className="flex items-center justify-between border-b border-line bg-ink px-4 py-3 text-ivory">
            <div>
              <p className="text-sm font-medium uppercase tracking-brand">Chat with us</p>
              <p className="text-xs text-ivory/70">We usually reply within a few hours.</p>
            </div>
            <button
              type="button"
              aria-label="Close chat"
              onClick={closeChat}
              className="flex h-9 w-9 items-center justify-center hover:bg-ivory/10"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          {token ? (
            <Suspense fallback={<p className="p-4 text-sm text-muted">Loading…</p>}>
              <ChatPanel />
            </Suspense>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
              <MessageCircle className="h-10 w-10 text-gold" aria-hidden />
              <p className="max-w-xs text-sm">
                Please log in or create an account to chat with us. It only takes a minute.
              </p>
              <div className="flex w-full max-w-xs flex-col gap-3">
                <Link
                  href={`/login?next=${next}`}
                  onClick={closeChat}
                  className="inline-flex h-11 items-center justify-center border border-ink bg-ink px-6 text-sm font-medium uppercase tracking-brand text-ivory"
                >
                  Log in
                </Link>
                <Link
                  href={`/signup?next=${next}`}
                  onClick={closeChat}
                  className="inline-flex h-11 items-center justify-center border border-ink px-6 text-sm font-medium uppercase tracking-brand hover:bg-ink hover:text-ivory"
                >
                  Create an account
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      {!chatOpen && (
        <button
          type="button"
          onClick={openChat}
          aria-label={
            count ? `Chat with us, ${count} new ${count === 1 ? 'reply' : 'replies'}` : 'Chat with us'
          }
          className={cn(
            'fixed right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-ivory shadow-lg transition-[bottom,transform] hover:scale-105 md:bottom-6 md:right-6',
            // clear the mobile sticky add-to-cart bar when it is showing
            stickyBarVisible ? 'bottom-24' : 'bottom-5',
          )}
        >
          <MessageCircle className="h-6 w-6" aria-hidden />
          {count > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-sale px-1 text-[11px] font-medium leading-none text-white">
              {count > 9 ? '9+' : count}
            </span>
          )}
        </button>
      )}
    </>
  )
}
