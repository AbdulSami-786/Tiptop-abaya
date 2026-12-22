'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Redirect } from '@/components/Redirect'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Check, MessageCircle } from 'lucide-react'
import { z } from 'zod'
import { useStore } from '@/providers/storeContext'
import { Button } from '@/components/ui/Button'
import { ApiError, changePassword, fetchMyOrders, updateProfile } from '@/lib/api'
import { formatDate, formatPrice } from '@/lib/format'
import { isValidPkPhone, normalizePkPhone, formatPkPhone } from '@/lib/phone'
import { useAuth } from '@/store/auth'
import { useUi } from '@/store/ui'

const OTHER = '__other__'

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(60, 'Name is too long'),
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || isValidPkPhone(v), 'Enter a Pakistani mobile number, e.g. 0300 1234567'),
  city: z.string().max(60),
  address: z.string().trim().max(300, 'Address is too long'),
})
type ProfileValues = z.infer<typeof profileSchema>

const passwordSchema = z
  .object({
    current: z.string().min(1, 'Please enter your current password'),
    next: z.string().min(8, 'Your new password needs at least 8 characters').max(100, 'Password is too long'),
    again: z.string(),
  })
  .refine((v) => v.next === v.again, { path: ['again'], message: 'The two passwords do not match' })
type PasswordValues = z.infer<typeof passwordSchema>

function useSessionGuard() {
  const logout = useAuth((s) => s.logout)
  return (e: unknown) => {
    if (e instanceof ApiError && e.code === 'auth') {
      logout()
      return 'Your login has expired. Please log in again.'
    }
    return e instanceof ApiError ? e.message : 'Something went wrong. Please try again.'
  }
}

function Saved({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <p role="status" className="flex items-center gap-1.5 text-sm text-ink">
      <Check className="h-4 w-4" aria-hidden /> Saved
    </p>
  )
}

function ProfileForm() {
  const { catalog } = useStore()
  const user = useAuth((s) => s.user)!
  const token = useAuth((s) => s.token)!
  const setUser = useAuth((s) => s.setUser)
  const guard = useSessionGuard()
  const cities = [...catalog.cities].sort((a, b) => a.city.localeCompare(b.city))
  const known = cities.some((c) => c.city === user.city)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user.name,
      phone: user.phone ? formatPkPhone(user.phone) : '',
      city: user.city && !known ? OTHER : user.city,
      address: user.address,
    },
  })

  const onSubmit = handleSubmit(async (v) => {
    setError('')
    setSaved(false)
    try {
      const u = await updateProfile(token, {
        name: v.name,
        phone: v.phone ? (normalizePkPhone(v.phone) ?? v.phone) : '',
        city: v.city === OTHER ? user.city : v.city,
        address: v.address,
      })
      setUser(u)
      setSaved(true)
    } catch (e) {
      setError(guard(e))
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div>
        <label htmlFor="pf-email" className="field-label">
          Email
        </label>
        <input id="pf-email" value={user.email} readOnly className="field bg-surface text-muted" />
      </div>
      <div>
        <label htmlFor="pf-name" className="field-label">
          Full name
        </label>
        <input
          id="pf-name"
          autoComplete="name"
          className="field"
          aria-invalid={!!errors.name}
          {...register('name')}
        />
        {errors.name && <p className="field-error">{errors.name.message}</p>}
      </div>
      <div>
        <label htmlFor="pf-phone" className="field-label">
          Mobile number
        </label>
        <input
          id="pf-phone"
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
        <label htmlFor="pf-city" className="field-label">
          City
        </label>
        <select id="pf-city" className="field" autoComplete="address-level2" {...register('city')}>
          <option value="">Select your city</option>
          {cities.map((c) => (
            <option key={c.city} value={c.city}>
              {c.city}
            </option>
          ))}
          {user.city && !known && <option value={OTHER}>{user.city}</option>}
        </select>
      </div>
      <div>
        <label htmlFor="pf-address" className="field-label">
          Delivery address
        </label>
        <textarea
          id="pf-address"
          rows={3}
          autoComplete="street-address"
          className="field"
          aria-invalid={!!errors.address}
          {...register('address')}
        />
        {errors.address && <p className="field-error">{errors.address.message}</p>}
        <p className="mt-1 text-xs text-muted">We fill this in for you at checkout.</p>
      </div>
      {error && (
        <p role="alert" className="border border-sale/40 bg-surface p-3 text-sm text-sale">
          {error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <Button type="submit" loading={isSubmitting}>
          Save changes
        </Button>
        <Saved show={saved} />
      </div>
    </form>
  )
}

function PasswordForm() {
  const token = useAuth((s) => s.token)!
  const setToken = useAuth((s) => s.setToken)
  const guard = useSessionGuard()
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current: '', next: '', again: '' },
  })

  const onSubmit = handleSubmit(async (v) => {
    setError('')
    setSaved(false)
    try {
      setToken(await changePassword(token, v.current, v.next)) // the old login stops working, this is the new one
      reset()
      setSaved(true)
    } catch (e) {
      setError(guard(e))
    }
  })

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <div>
        <label htmlFor="pw-current" className="field-label">
          Current password
        </label>
        <input
          id="pw-current"
          type="password"
          autoComplete="current-password"
          className="field"
          aria-invalid={!!errors.current}
          {...register('current')}
        />
        {errors.current && <p className="field-error">{errors.current.message}</p>}
      </div>
      <div>
        <label htmlFor="pw-new" className="field-label">
          New password
        </label>
        <input
          id="pw-new"
          type="password"
          autoComplete="new-password"
          className="field"
          aria-invalid={!!errors.next}
          {...register('next')}
        />
        {errors.next && <p className="field-error">{errors.next.message}</p>}
      </div>
      <div>
        <label htmlFor="pw-again" className="field-label">
          Repeat new password
        </label>
        <input
          id="pw-again"
          type="password"
          autoComplete="new-password"
          className="field"
          aria-invalid={!!errors.again}
          {...register('again')}
        />
        {errors.again && <p className="field-error">{errors.again.message}</p>}
      </div>
      {error && (
        <p role="alert" className="border border-sale/40 bg-surface p-3 text-sm text-sale">
          {error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <Button type="submit" variant="outline" loading={isSubmitting}>
          Change password
        </Button>
        <Saved show={saved} />
      </div>
    </form>
  )
}

function Orders() {
  const token = useAuth((s) => s.token)!
  const guard = useSessionGuard()
  const q = useQuery({
    queryKey: ['my-orders', token],
    queryFn: () => fetchMyOrders(token),
    retry: false,
  })

  if (q.isPending) return <p className="text-sm text-muted">Loading your orders…</p>
  if (q.isError) return <p className="text-sm text-sale">{guard(q.error)}</p>
  if (q.data.length === 0)
    return (
      <p className="text-sm text-muted">
        You have not placed an order yet.{' '}
        <Link href="/collections/all" className="underline underline-offset-4">
          Start shopping
        </Link>
      </p>
    )
  return (
    <ul className="space-y-4">
      {q.data.map((o) => (
        <li key={o.orderId} className="border border-line p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-medium tracking-wide">{o.orderId}</p>
            <p className="text-sm text-muted">{o.createdAt && formatDate(o.createdAt)}</p>
          </div>
          <p className="mt-1 text-sm">
            <span className="inline-block bg-surface px-2 py-0.5 text-xs font-medium uppercase tracking-brand">
              {o.status}
            </span>{' '}
            · {formatPrice(o.total)}
          </p>
          <ul className="mt-3 space-y-1 text-sm text-muted">
            {o.items.map((i, n) => (
              <li key={n}>
                {i.handle ? (
                  <Link href={`/products/${i.handle}`} className="text-ink hover:underline">
                    {i.title}
                  </Link>
                ) : (
                  i.title
                )}{' '}
                · {i.color} · Size {i.size} · Qty {i.qty}
              </li>
            ))}
          </ul>
          {o.trackingNumber && (
            <p className="mt-2 text-sm">
              Tracking number: <strong className="select-all font-medium">{o.trackingNumber}</strong>
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

const h2 = 'text-xl font-medium tracking-wide'

export default function AccountPage() {
  const user = useAuth((s) => s.user)
  const token = useAuth((s) => s.token)
  const logout = useAuth((s) => s.logout)
  const openChat = useUi((s) => s.openChat)

  if (!token) return <Redirect href="/login?next=/account" />

  return (
    <section className="container max-w-3xl py-10 md:py-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="h1">My account</h1>
          <p className="mt-2 text-muted">Hello{user?.name ? `, ${user.name.split(' ')[0]}` : ''}.</p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" small onClick={openChat}>
            <MessageCircle className="h-4 w-4" aria-hidden /> Chat with us
          </Button>
          <Button variant="ghost" small onClick={logout}>
            Log out
          </Button>
        </div>
      </div>

      <div className="mt-10 space-y-12">
        <section aria-labelledby="acc-orders">
          <h2 id="acc-orders" className={`${h2} mb-4`}>
            My orders
          </h2>
          <Orders />
        </section>
        <section aria-labelledby="acc-profile">
          <h2 id="acc-profile" className={`${h2} mb-4`}>
            My details
          </h2>
          <ProfileForm />
        </section>
        <section aria-labelledby="acc-security">
          <h2 id="acc-security" className={`${h2} mb-4`}>
            Password
          </h2>
          <PasswordForm />
        </section>
      </div>
    </section>
  )
}
