import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected display error.',
    };
  }

  override render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(13, 21, 18, 0.96)',
          color: '#f3f1ea',
          padding: 24,
          fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
        }}
      >
        <div
          style={{
            maxWidth: 380,
            width: '100%',
            background: '#14161A',
            border: '1px solid rgba(227, 185, 89, 0.35)',
            borderRadius: 18,
            padding: 24,
            textAlign: 'center',
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 700, color: '#e3b959', marginBottom: 8 }}>
            Something went wrong
          </div>
          <p style={{ fontSize: 13, color: '#a7b8ad', marginBottom: 18, lineHeight: 1.5 }}>
            Your progress is safe in autosave. Reload to continue your adventure.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              minHeight: 44,
              padding: '0 22px',
              borderRadius: 12,
              border: '1px solid #e3b959',
              background: '#e3b959',
              color: '#0d1512',
              fontWeight: 800,
              cursor: 'pointer',
              letterSpacing: '0.04em',
            }}
          >
            RELOAD
          </button>
        </div>
      </div>
    );
  }
}
