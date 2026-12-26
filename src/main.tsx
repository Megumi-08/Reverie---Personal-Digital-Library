import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {MotionConfig} from 'motion/react';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

// Register offline-capable PWA service worker in web/PWA environments
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const isCapacitorNative = Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
      .Capacitor?.isNativePlatform?.()
  );
  if (!isCapacitorNative) {
    try {
      registerSW({
        immediate: true,
        onRegisterError(error) {
          console.warn('REVERIE service worker registration skipped:', error);
        },
      });
    } catch (err) {
      console.warn('Service worker initialization skipped:', err);
    }
  }
}

// Global resilience handlers for uncaught promise rejections and benign runtime errors
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = typeof reason?.message === 'string' ? reason.message : '';
    if (
      reason?.name === 'RenderingCancelledException' ||
      reason?.name === 'AbortError' ||
      reason?.name === 'NotAllowedError' ||
      reason?.name === 'SecurityError' ||
      msg.includes('timed out') ||
      msg.includes('timeout') ||
      msg.includes('aborted') ||
      msg.includes('cancelled')
    ) {
      event.preventDefault();
      console.warn('Handled async runtime rejection:', reason);
    }
  });

  window.addEventListener('error', (event) => {
    if (event.message && event.message.includes('ResizeObserver loop')) {
      event.preventDefault();
    }
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <MotionConfig reducedMotion="user">
          <App />
        </MotionConfig>
      </ErrorBoundary>
    </StrictMode>,
  );
}

