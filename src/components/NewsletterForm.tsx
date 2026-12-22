'use client'

import { useId, useState, type FormEvent } from 'react'
import { ApiError, subscribeNewsletter } from '@/lib/api'
import { cn } from '@/lib/cn'
import { Button } from '@/components/ui/Button'

interface Props {
  /** where the sign-up came from (stored in the Newsletter tab) */
  source: string
  tone?: 'light' | 'dark'
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

type Status = 'idle' | 'loading' | 'ok' | 'error'

export function NewsletterForm({ source, tone = 'light' }: Props) {
  const [email, setEmail] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [message, setMessage] = useState('')
  const id = useId()
  const dark = tone === 'dark'

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (status === 'loading') return
    if (!EMAIL.test(email.trim())) {
      setStatus('error')
      setMessage('Please enter a valid email address.')
      return
    }
    setStatus('loading')
    try {
      await subscribeNewsletter(email.trim(), source, honeypot)
      setStatus('ok')
      setMessage('Thank you! You are on the list.')
      setEmail('')
    } catch (err) {
      setStatus('error')
      setMessage(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="w-full">
      <label htmlFor={id} className="sr-only">
        Email address
      </label>
      <div className={cn('flex flex-col gap-2', !dark && 'sm:flex-row')}>
        <input
          id={id}
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="Your email address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={status === 'error'}
          aria-describedby={`${id}-msg`}
          className={cn(
            'field min-w-0 flex-1',
            dark && 'border-ivory/30 bg-transparent text-ivory placeholder:text-ivory/60',
          )}
        />
        {/* Honeypot: hidden from people, filled by bots */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          className="absolute -left-[9999px] h-0 w-0 opacity-0"
        />
        <Button
          type="submit"
          variant={dark ? 'outline' : 'primary'}
          loading={status === 'loading'}
          className={cn(dark && 'border-ivory text-ivory hover:bg-ivory hover:text-ink')}
        >
          Subscribe
        </Button>
      </div>
      <p
        id={`${id}-msg`}
        role="status"
        aria-live="polite"
        className={cn(
          'mt-2 min-h-5 text-[13px]',
          status === 'error' ? (dark ? 'text-red-300' : 'text-sale') : dark ? 'text-ivory/80' : 'text-ok',
        )}
      >
        {message}
      </p>
    </form>
  )
}
