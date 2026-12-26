import React, { Component, ErrorInfo, ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import { safeStorageRemove } from '../utils/safeBrowser';
import {
  recordDiagnosticError,
  type DiagnosticEntry,
  type DiagnosticModule,
  type ReverieErrorCode,
} from '../services/diagnosticsService';
import { FriendlyErrorCard } from './FriendlyErrorCard';

interface Props {
  children: ReactNode;
  module?: DiagnosticModule;
  errorCode?: ReverieErrorCode;
  operation?: string;
  title?: string;
  explanation?: string;
  continueLabel?: string;
  onContinue?: () => void;
  resetKey?: string | number | null;
  inline?: boolean;
}

interface State {
  hasError: boolean;
  error: Error | null;
  diagnosticEntry: DiagnosticEntry | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = {
    hasError: false,
    error: null,
    diagnosticEntry: null,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public override componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, diagnosticEntry: null });
    }
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in isolated component boundary:', error, errorInfo);
    const entry = recordDiagnosticError({
      code: this.props.errorCode || 'REV-UIB-001',
      module: this.props.module || 'UI Boundary',
      operation: this.props.operation || 'Render UI view',
      error,
    });
    this.setState({ diagnosticEntry: entry });
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false, error: null, diagnosticEntry: null });
  };

  private handleContinue = () => {
    this.setState({ hasError: false, error: null, diagnosticEntry: null });
    if (this.props.onContinue) {
      this.props.onContinue();
    } else {
      safeStorageRemove('session', 'reverie_current_tab');
      safeStorageRemove('session', 'reverie_selected_space_id');
      safeStorageRemove('session', 'reverie_selected_space_filter');
      window.location.reload();
    }
  };

  private handleClearUiCacheAndReload = () => {
    safeStorageRemove('session', 'reverie_current_tab');
    safeStorageRemove('session', 'reverie_selected_space_id');
    safeStorageRemove('session', 'reverie_selected_space_filter');
    window.location.reload();
  };

  public override render() {
    if (this.state.hasError) {
      const code = this.props.errorCode || 'REV-UIB-001';

      if (this.props.inline) {
        return (
          <div className="w-full py-10 px-4 flex items-center justify-center">
            <FriendlyErrorCard
              code={code}
              title={this.props.title}
              explanation={
                this.props.explanation ||
                'This view paused unexpectedly to keep the rest of REVERIE stable. Your saved books, bookmarks, and reading progress remain safe.'
              }
              module={this.props.module || 'UI Boundary'}
              operation={this.props.operation || 'Render view'}
              diagnosticEntry={this.state.diagnosticEntry}
              onRetry={this.handleReset}
              retryLabel="Try Again"
              onContinue={this.handleContinue}
              continueLabel={this.props.continueLabel || 'Continue Using REVERIE'}
            />
          </div>
        );
      }

      return (
        <div className="min-h-dvh bg-[#f4efe8] dark:bg-[#070709] text-[#2c241d] dark:text-[#f4f4f5] flex flex-col items-center justify-center p-6 select-none font-sans space-y-4">
          <FriendlyErrorCard
            code={code}
            title={this.props.title || 'REVERIE Restored'}
            explanation={
              this.props.explanation ||
              'An unexpected interruption occurred while presenting this view. Your saved books and reading progress remain safe in local storage.'
            }
            module={this.props.module || 'UI Boundary'}
            operation={this.props.operation || 'Render application view'}
            diagnosticEntry={this.state.diagnosticEntry}
            onRetry={this.handleReset}
            retryLabel="Try Again"
            onContinue={this.handleReload}
            continueLabel="Reload Page"
          />

          <button
            type="button"
            onClick={this.handleClearUiCacheAndReload}
            className="text-xs font-medium text-[#6b5d4d] dark:text-[#b3a99b] hover:text-[#b45309] dark:hover:text-amber-400 underline underline-offset-4 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reset View Cache &amp; Continue Using REVERIE</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
