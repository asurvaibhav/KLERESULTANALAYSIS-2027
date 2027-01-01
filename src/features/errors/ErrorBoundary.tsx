import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/src/components/ui/Button';
import { Card } from '@/src/components/ui/Card';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen cream-backdrop flex items-center justify-center p-6">
          <Card className="max-w-md w-full text-center flex flex-col items-center gap-4">
            <div className="h-14 w-14 rounded-full bg-[#FDECEC] text-danger flex items-center justify-center">
              <AlertTriangle className="h-7 w-7" />
            </div>
            <h1 className="text-[22px] font-extrabold text-ink-900">
              Something went wrong
            </h1>
            <p className="text-[14px] text-ink-500 leading-[22px]">
              {this.state.errorMessage}
            </p>
            <Button
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => window.location.assign('/dashboard')}
            >
              Reload Application
            </Button>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}
