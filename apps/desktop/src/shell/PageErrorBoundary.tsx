import { Component, type ReactNode } from 'react'

/** A failing page shows a message inside its tab instead of blanking the whole application. */
export class PageErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  override render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <h2 className="m-0 text-lg font-semibold text-foreground">This page could not be shown</h2>
        <p className="mt-2 text-[13px] text-muted-foreground">Something went wrong while drawing it. Your other tabs are not affected. Nothing was changed on the server.</p>
        <button className="mt-4 rounded-md border border-border px-3 py-1.5 text-[13px] hover:bg-accent" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    )
  }
}
