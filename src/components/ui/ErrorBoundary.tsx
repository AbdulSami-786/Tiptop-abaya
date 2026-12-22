'use client'

import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  /** smaller inline fallback for a failing section instead of the full page */
  inline?: boolean
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className={this.props.inline ? 'py-10 text-center' : 'container py-24 text-center'}>
        <h2 className="font-serif text-3xl">Something went wrong</h2>
        <p className="mx-auto mt-3 max-w-md text-muted">
          This part of the page could not load. Please try again. If it keeps happening, please contact us and
          we will help right away.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="h-11 border border-ink bg-ink px-6 text-sm uppercase tracking-brand text-ivory hover:bg-ivory hover:text-ink"
          >
            Try again
          </button>
          {!this.props.inline && (
            <a
              href="/"
              className="flex h-11 items-center border border-ink px-6 text-sm uppercase tracking-brand hover:bg-ink hover:text-ivory"
            >
              Back to home
            </a>
          )}
        </div>
      </div>
    )
  }
}
