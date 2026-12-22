import { cn } from '@/lib/cn'

export type ButtonVariant = 'primary' | 'outline' | 'ghost'

const base =
  'inline-flex select-none items-center justify-center gap-2 border text-center text-sm font-medium uppercase tracking-brand transition-colors disabled:cursor-not-allowed disabled:opacity-50'

const variants: Record<ButtonVariant, string> = {
  primary:
    'border-ink bg-ink text-ivory hover:bg-ivory hover:text-ink disabled:hover:bg-ink disabled:hover:text-ivory',
  outline: 'border-ink bg-transparent text-ink hover:bg-ink hover:text-ivory',
  ghost: 'border-transparent bg-transparent text-ink underline-offset-4 hover:underline',
}

export function buttonClasses(
  variant: ButtonVariant = 'primary',
  opts: { full?: boolean; small?: boolean } = {},
): string {
  return cn(
    base,
    variants[variant],
    opts.small ? 'h-10 px-5 text-xs' : 'h-12 px-8 md:h-[52px]',
    opts.full && 'w-full',
  )
}
