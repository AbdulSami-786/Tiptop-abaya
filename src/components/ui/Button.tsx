'use client'

import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ComponentProps } from 'react'
import Link from 'next/link'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/cn'
import { buttonClasses, type ButtonVariant } from './buttonStyles'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  full?: boolean
  small?: boolean
  loading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', full, small, loading, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonClasses(variant, { full, small }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
})

interface ButtonLinkBase {
  variant?: ButtonVariant
  full?: boolean
  small?: boolean
}

/** Internal route styled as a button. */
export function ButtonLink({
  variant,
  full,
  small,
  className,
  ...rest
}: ButtonLinkBase & ComponentProps<typeof Link>) {
  return <Link className={cn(buttonClasses(variant, { full, small }), className)} {...rest} />
}

/** External link styled as a button. */
export function ButtonAnchor({
  variant,
  full,
  small,
  className,
  ...rest
}: ButtonLinkBase & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={cn(buttonClasses(variant, { full, small }), className)} {...rest} />
}
