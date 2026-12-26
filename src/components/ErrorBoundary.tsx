import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onResetToDashboard?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('[SENTOOL UI ErrorBoundary]', error);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  private handleHome = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onResetToDashboard?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="rounded-xl border border-[#EF4444]/40 bg-[#FFFFFF] dark:bg-[#121212] p-6 max-w-xl mx-auto my-8 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#EF4444] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#18181B] dark:text-[#F5F5F5]">
              This section encountered an error
            </h2>
            <p className="text-xs text-[#71717A] dark:text-[#929292]">
              The rest of SENTOOL is unaffected. Try reloading this view or returning to the Dashboard.
            </p>
          </div>
        </div>

        <details className="rounded-md border border-[#E4E4E7] dark:border-[#202020] bg-[#F4F4F5] dark:bg-[#0D0D0D] px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-[#71717A] dark:text-[#929292]">
            Technical details
          </summary>
          <p className="mt-2 font-mono text-[#EF4444] break-words">{this.state.message}</p>
        </details>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#38BDF8] text-[#080808] text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry View
          </button>
          {this.props.onResetToDashboard ? (
            <button
              type="button"
              onClick={this.handleHome}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#E4E4E7] dark:border-[#292929] text-xs font-medium cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              Dashboard
            </button>
          ) : null}
        </div>
      </div>
    );
  }
}
