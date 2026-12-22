'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { ApiError, chatList, chatSend, type ChatMessage } from '@/lib/api'
import { cn } from '@/lib/cn'
import { useAuth } from '@/store/auth'

const MAX = 1000

function time(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

/** The conversation with the store. Refreshes every few seconds while it is open. */
export default function ChatPanel() {
  const token = useAuth((s) => s.token)!
  const logout = useAuth((s) => s.logout)
  const qc = useQueryClient()
  const key = ['chat', token]
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  const list = useQuery({
    queryKey: key,
    queryFn: () => chatList(token),
    refetchInterval: () => (document.visibilityState === 'visible' ? 8_000 : false),
    retry: false,
  })

  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'auth') {
      logout()
      return
    }
    setError(e instanceof ApiError ? e.message : 'Message not sent. Please try again.')
  }

  const send = useMutation({
    mutationFn: (t: string) => chatSend(token, t),
    onSuccess: (m) => {
      qc.setQueryData<ChatMessage[]>(key, (old) => [...(old ?? []), m])
      qc.setQueryData(['chat-unread', token], 0)
      setText('')
      setError('')
    },
    onError: fail,
  })

  const messages = list.data ?? []
  // keep the newest message in view
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t || send.isPending) return
    setError('')
    send.mutate(t)
  }

  const listError = list.isError && !(list.error instanceof ApiError && list.error.code === 'auth')

  return (
    <>
      <div
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
        role="log"
        aria-live="polite"
        aria-label="Messages"
      >
        {list.isPending && <p className="text-sm text-muted">Loading…</p>}
        {listError && <p className="text-sm text-sale">We could not load the chat. Please try again.</p>}
        {list.isSuccess && messages.length === 0 && (
          <p className="text-center text-sm text-muted">
            Hello! Ask us anything about sizes, colours, delivery or your order.
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={cn('flex', m.sender === 'customer' ? 'justify-end' : 'justify-start')}>
            <div
              className={cn(
                'max-w-[85%] px-3 py-2 text-sm',
                m.sender === 'customer' ? 'bg-ink text-ivory' : 'bg-surface text-ink',
              )}
            >
              <p className="whitespace-pre-wrap break-words">{m.text}</p>
              <p className={cn('mt-1 text-[11px]', m.sender === 'customer' ? 'text-ivory/60' : 'text-muted')}>
                {m.sender === 'store' ? 'TipTop · ' : ''}
                {time(m.createdAt)}
              </p>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form onSubmit={onSubmit} className="border-t border-line p-3">
        {error && (
          <p role="alert" className="mb-2 text-xs text-sale">
            {error}
          </p>
        )}
        <div className="flex items-end gap-2">
          <label htmlFor="chat-text" className="sr-only">
            Your message
          </label>
          <textarea
            id="chat-text"
            rows={1}
            maxLength={MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) onSubmit(e)
            }}
            placeholder="Type your message…"
            className="field max-h-28 min-h-11 flex-1 resize-none py-2.5"
          />
          <button
            type="submit"
            disabled={!text.trim() || send.isPending}
            aria-label="Send message"
            className="flex h-11 w-11 shrink-0 items-center justify-center bg-ink text-ivory disabled:opacity-40"
          >
            <Send className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </form>
    </>
  )
}
