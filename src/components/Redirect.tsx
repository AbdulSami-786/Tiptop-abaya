'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/** Sends the visitor to another page (replacing this one in the history). Renders nothing. */
export function Redirect({ href }: { href: string }) {
  const router = useRouter()
  useEffect(() => {
    router.replace(href)
  }, [router, href])
  return null
}
