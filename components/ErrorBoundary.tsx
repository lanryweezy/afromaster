import React, { ErrorInfo, ReactNode } from 'react';
import Button from './Button';
import { IconAlertTriangle, IconRefresh } from '../constants';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

class ErrorBoundary extends React.Component<Props, State> {
  declare props: Readonly<Props>;
  declare state: State;
  declare setState: (state: Partial<State>) => void;

  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Afromaster ErrorBoundary:', error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: undefined });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="min-h-screen flex items-center justify-center bg-canvas p-6">
          <div className="max-w-md w-full studio-panel rounded-2xl p-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center mx-auto mb-4 text-red-400">
              <IconAlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-heading font-semibold text-white mb-2">
              Studio encountered an error
            </h2>
            <p className="text-sm text-zinc-400 mb-6">
              {this.state.error?.message || 'An unexpected issue interrupted the audio session.'}
            </p>
            <div className="flex gap-3 justify-center">
              <Button onClick={this.handleRetry} leftIcon={<IconRefresh className="w-4 h-4" />}>
                Recover Session
              </Button>
              <Button variant="secondary" onClick={() => window.location.reload()}>
                Reload
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;