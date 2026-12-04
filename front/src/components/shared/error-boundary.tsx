import { Button, Text } from '@filigran/design-system';
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { t } from '@lingui/core/macro';
import { reloadPage } from '../../lib';
import { clientReportQueue } from '../../stores';
import { ErrorPage } from './error-page';

interface ErrorBoundaryProps {
  children: ReactNode,
}

interface ErrorBoundaryState {
  error: Error | null,
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    error: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    clientReportQueue.reportClientError(error, 'render', errorInfo.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <ErrorPage>
          <Text as="h1" variant="title-md" className="mb-m">{t`Something went wrong`}</Text>
          <p>{t`A critical error occurred. Please reload the page.`}</p>
          <Button priority="secondary" className="mt-l" onClick={reloadPage}>
            {t`Reload`}
          </Button>
        </ErrorPage>
      );
    }

    return this.props.children;
  }
}
