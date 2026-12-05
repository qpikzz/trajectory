import { Component, type ErrorInfo, type ReactNode } from 'react'
import { ServerErrorPage } from '../../pages/errors/ErrorPages'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled application error', error.message, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return <ServerErrorPage />
    }
    return this.props.children
  }
}
