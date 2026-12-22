'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Redirect } from '@/components/Redirect'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Button } from '@/components/ui/Button'
import { ApiError, login, signup } from '@/lib/api'
import { isValidPkPhone, normalizePkPhone } from '@/lib/phone'
import { useAuth } from '@/store/auth'

const email = z
  .string()
  .trim()
  .min(1, 'Please enter your email')
  .pipe(z.email('Please enter a valid email address'))

const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Please enter your password'),
})
const signupSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(60, 'Name is too long'),
  email,
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || isValidPkPhone(v), 'Enter a Pakistani mobile number, e.g. 0300 1234567'),
  password: z.string().min(8, 'Your password needs at least 8 characters').max(100, 'Password is too long'),
  /** honeypot */
  website: z.string(),
})
type LoginValues = z.infer<typeof loginSchema>
type SignupValues = z.infer<typeof signupSchema>

/** Only same-site paths are allowed as the page to return to after logging in. */
function safeNext(raw: string | null): string {
  return raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/account'
}

function Fail({ text }: { text: string }) {
  if (!text) return null
  return (
    <p role="alert" className="border border-sale/40 bg-surface p-3 text-sm text-sale">
      {text}
    </p>
  )
}

function LoginForm({ next }: { next: string }) {
  const router = useRouter()
  const setSession = useAuth((s) => s.setSession)
  const [error, setError] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } })

  const onSubmit = handleSubmit(async (v) => {
    setError('')
    try {
      const r = await login(v.email, v.password)
      setSession(r.token, r.user)
      router.replace(next)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8 space-y-4">
      <div>
        <label htmlFor="li-email" className="field-label">
          Email
        </label>
        <input
          id="li-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          className="field"
          aria-invalid={!!errors.email}
          {...register('email')}
        />
        {errors.email && <p className="field-error">{errors.email.message}</p>}
      </div>
      <div>
        <label htmlFor="li-password" className="field-label">
          Password
        </label>
        <input
          id="li-password"
          type="password"
          autoComplete="current-password"
          className="field"
          aria-invalid={!!errors.password}
          {...register('password')}
        />
        {errors.password && <p className="field-error">{errors.password.message}</p>}
      </div>
      <Fail text={error} />
      <Button type="submit" full loading={isSubmitting}>
        Log in
      </Button>
      <p className="text-center text-[13px] text-muted">
        Forgot your password? Contact us by phone or email and we will reset it for you.
      </p>
    </form>
  )
}

function SignupForm({ next }: { next: string }) {
  const router = useRouter()
  const setSession = useAuth((s) => s.setSession)
  const [error, setError] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: '', email: '', phone: '', password: '', website: '' },
  })

  const onSubmit = handleSubmit(async (v) => {
    setError('')
    try {
      const r = await signup({
        name: v.name,
        email: v.email,
        phone: v.phone ? (normalizePkPhone(v.phone) ?? v.phone) : '',
        password: v.password,
        honeypot: v.website,
      })
      setSession(r.token, r.user)
      router.replace(next)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8 space-y-4">
      <div>
        <label htmlFor="su-name" className="field-label">
          Full name
        </label>
        <input
          id="su-name"
          autoComplete="name"
          className="field"
          aria-invalid={!!errors.name}
          {...register('name')}
        />
        {errors.name && <p className="field-error">{errors.name.message}</p>}
      </div>
      <div>
        <label htmlFor="su-email" className="field-label">
          Email
        </label>
        <input
          id="su-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          className="field"
          aria-invalid={!!errors.email}
          {...register('email')}
        />
        {errors.email && <p className="field-error">{errors.email.message}</p>}
      </div>
      <div>
        <label htmlFor="su-phone" className="field-label">
          Mobile number <span className="font-normal text-muted">(optional)</span>
        </label>
        <input
          id="su-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="0300 1234567"
          className="field"
          aria-invalid={!!errors.phone}
          {...register('phone')}
        />
        {errors.phone && <p className="field-error">{errors.phone.message}</p>}
      </div>
      <div>
        <label htmlFor="su-password" className="field-label">
          Password
        </label>
        <input
          id="su-password"
          type="password"
          autoComplete="new-password"
          className="field"
          aria-invalid={!!errors.password}
          aria-describedby="su-password-hint"
          {...register('password')}
        />
        <p id="su-password-hint" className="mt-1 text-xs text-muted">
          At least 8 characters.
        </p>
        {errors.password && <p className="field-error">{errors.password.message}</p>}
      </div>
      {/* honeypot: hidden from people, bots fill it in */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" {...register('website')} />
        </label>
      </div>
      <Fail text={error} />
      <Button type="submit" full loading={isSubmitting}>
        Create account
      </Button>
    </form>
  )
}

/** One page for both `/login` and `/signup`; `?next=/checkout` sends the customer back afterwards. */
export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const params = useSearchParams()
  const token = useAuth((s) => s.token)
  const next = safeNext(params.get('next'))
  const search = params.toString() ? `?${params.toString()}` : ''
  const isLogin = mode === 'login'

  if (token) return <Redirect href={next} />

  return (
    <section className="container max-w-md py-10 md:py-16">
      <h1 className="h1 text-center">{isLogin ? 'Log in' : 'Create an account'}</h1>
      <p className="mx-auto mt-3 max-w-sm text-center text-muted">
        {isLogin
          ? 'See your orders, save your delivery details and chat with us.'
          : 'Save your details for faster checkout, follow your orders and chat with us.'}
      </p>
      {isLogin ? <LoginForm next={next} /> : <SignupForm next={next} />}
      <p className="mt-8 text-center text-sm">
        {isLogin ? 'New to TipTop? ' : 'Already have an account? '}
        <Link
          href={`${isLogin ? '/signup' : '/login'}${search}`}
          className="font-medium underline underline-offset-4"
        >
          {isLogin ? 'Create an account' : 'Log in'}
        </Link>
      </p>
    </section>
  )
}
