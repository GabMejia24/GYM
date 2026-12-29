import { Component, type ReactNode } from 'react';

type Props = { children: ReactNode; onReload?: () => void };

/** The last resort, instead of a blank screen. It touches nothing and says nothing of what is saved. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, onReload = () => window.location.reload() } = this.props;
    if (!this.state.failed) return children;
    return (
      <main className="loading">
        <p role="alert">Algo falló al mostrar la app.</p>
        <button className="button" type="button" onClick={onReload}>
          Recargar
        </button>
      </main>
    );
  }
}
