import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import OverlayApp from './ui/OverlayApp';
import { ErrorBoundary } from './ui/ErrorBoundary';

const rootElement = document.getElementById('react-ui-root');
if (!rootElement) throw new Error('Missing React UI mount point: #react-ui-root');

function bootGame() {
  void import('./game');
}

createRoot(rootElement).render(
  createElement(ErrorBoundary, null, createElement(OverlayApp, { onReady: bootGame })),
);
