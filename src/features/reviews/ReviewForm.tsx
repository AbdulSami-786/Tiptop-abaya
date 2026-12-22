'use client'

import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Star } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/Button'
import { ApiError, submitReview } from '@/lib/api'
import { cn } from '@/lib/cn'

const schema = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(60, 'Name is too long'),
  city: z.string().trim().max(60, 'City is too long'),
  rating: z.number().int().min(1, 'Please choose a star rating').max(5),
  text: z
    .string()
    .trim()
    .min(10, 'Please write at least 10 characters')
    .max(1000, 'Please keep it under 1,000 characters'),
  website: z.string(), // honeypot
})
type Values = z.infer<typeof schema>

export function ReviewForm({
  productHandle,
  productTitle,
  onDone,
}: {
  productHandle: string
  productTitle: string
  onDone: () => void
}) {
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', city: '', rating: 0, text: '', website: '' },
  })
  const [serverError, setServerError] = useState('')
  const [sent, setSent] = useState(false)
  const rating = useWatch({ control, name: 'rating' })

  const onSubmit = handleSubmit(async (v) => {
    setServerError('')
    try {
      await submitReview({
        productHandle,
        name: v.name,
        city: v.city,
        rating: v.rating,
        text: v.text,
        photoUrl: '',
        honeypot: v.website,
      })
      setSent(true)
    } catch (e) {
      setServerError(e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')
    }
  })

  if (sent) {
    return (
      <div role="status" className="border border-line bg-surface p-6">
        <p className="font-serif text-2xl">Thank you for your review</p>
        <p className="mt-2 text-muted">It will appear on the page after our team has approved it.</p>
        <Button variant="outline" small className="mt-4" onClick={onDone}>
          Close
        </Button>
      </div>
    )
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="space-y-4 border border-line bg-white p-5 md:p-6"
      aria-label={`Write a review for ${productTitle}`}
    >
      <fieldset>
        <legend className="field-label">Your rating</legend>
        <div role="radiogroup" aria-label="Rating" className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              onClick={() => setValue('rating', n, { shouldValidate: true })}
              className="p-1"
            >
              <Star
                className={cn('h-7 w-7', n <= rating ? 'fill-gold text-gold' : 'text-line')}
                aria-hidden
              />
            </button>
          ))}
        </div>
        {errors.rating && <p className="field-error">{errors.rating.message}</p>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="rv-name" className="field-label">
            Name
          </label>
          <input
            id="rv-name"
            autoComplete="name"
            className="field"
            aria-invalid={!!errors.name}
            {...register('name')}
          />
          {errors.name && <p className="field-error">{errors.name.message}</p>}
        </div>
        <div>
          <label htmlFor="rv-city" className="field-label">
            City (optional)
          </label>
          <input id="rv-city" autoComplete="address-level2" className="field" {...register('city')} />
          {errors.city && <p className="field-error">{errors.city.message}</p>}
        </div>
      </div>

      <div>
        <label htmlFor="rv-text" className="field-label">
          Your review
        </label>
        <textarea
          id="rv-text"
          rows={4}
          className="field h-auto py-3"
          aria-invalid={!!errors.text}
          {...register('text')}
        />
        {errors.text && <p className="field-error">{errors.text.message}</p>}
      </div>

      <input
        type="text"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
        {...register('website')}
      />

      {serverError && (
        <p role="alert" className="text-sm text-sale">
          {serverError}
        </p>
      )}
      <Button type="submit" loading={isSubmitting}>
        Submit review
      </Button>
    </form>
  )
}
