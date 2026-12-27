import { Component, type ErrorInfo, type ReactNode } from 'react'
import { BugButton } from './BugButton'
import { LunaraMark } from './LunaraMark'

interface Props {
  children: ReactNode
}

interface State {
  error?: Error
}

export class StartupErrorBoundary extends Component<Props, State> {
  state: State = {}

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[Lunara startup] React failed to render.', error, info.componentStack)
    PublikReport.note(error.name) // the kind only: the text of an error can hold health data
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <main className="startup-failure-shell">
        <BugButton page="Error page" corner />
        <div className="page startup-failure-page">
          <section className="card startup-failure-card" role="alert">
            <span className="startup-failure-mark" aria-hidden="true">
              <LunaraMark decorative size={34} />
            </span>
            <p className="page-kicker">Startup interrupted</p>
            <h1>Opencycle couldn’t open.</h1>
            <p className="muted">
              Your local health data has not been deleted. Reload the app and,
              if this keeps happening, share the technical detail below.
            </p>
            <button className="cta" type="button" onClick={() => window.location.reload()}>
              Reload Opencycle
            </button>
            <details className="startup-failure-details">
              <summary>Technical detail</summary>
              <code>{`${error.name}: ${error.message}`}</code>
            </details>
          </section>
        </div>
      </main>
    )
  }
}
