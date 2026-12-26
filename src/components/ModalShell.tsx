import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

interface ModalShellProps {
  isOpen?: boolean;
  onClose: () => void;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  disableEscape?: boolean;
  closeOnBackdrop?: boolean;
  variant?: 'center' | 'drawer';
  backdropId?: string;
  backdropClassName?: string;
  panelClassName?: string;
  children: React.ReactNode;
}

let openModalCount = 0;

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'textarea:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ');

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0
  );
}

export const ModalShell: React.FC<ModalShellProps> = ({
  isOpen = true,
  onClose,
  ariaLabelledBy,
  ariaLabel,
  disableEscape = false,
  closeOnBackdrop = true,
  variant = 'center',
  backdropId,
  backdropClassName = '',
  panelClassName = '',
  children,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Body scroll lock & focus restoration
  useEffect(() => {
    if (!isOpen) return;

    previousActiveRef.current = document.activeElement as HTMLElement | null;

    openModalCount += 1;
    const prevOverflow = document.body.style.overflow;
    if (openModalCount === 1) {
      document.body.style.overflow = 'hidden';
    }

    // Move focus into dialog safely on next frame
    const rafId = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      if (panel.contains(document.activeElement)) return;
      const focusables = getFocusableElements(panel);
      if (focusables.length > 0) {
        focusables[0].focus({ preventScroll: true });
      } else {
        panel.focus({ preventScroll: true });
      }
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = prevOverflow || '';
      }
      if (previousActiveRef.current && typeof previousActiveRef.current.focus === 'function') {
        previousActiveRef.current.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  // Escape key & Tab focus trap
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableEscape) {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab' && panelRef.current) {
        const focusables = getFocusableElements(panelRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          panelRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !panelRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !panelRef.current.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, disableEscape]);

  if (!isOpen) return null;

  const baseBackdrop =
    variant === 'drawer'
      ? 'fixed inset-0 z-[100] flex justify-end bg-black/60 backdrop-blur-md animate-in fade-in overscroll-contain font-sans-ui'
      : 'fixed inset-0 z-[100] flex items-center justify-center p-2.5 sm:p-4 bg-black/60 backdrop-blur-md animate-in fade-in duration-200 font-sans-ui overflow-y-auto overscroll-contain';

  const modalNode = (
    <div
      id={backdropId}
      style={
        variant === 'center'
          ? {
              paddingTop: 'max(0.625rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
            }
          : undefined
      }
      className={`${baseBackdrop} ${backdropClassName}`.trim()}
      onMouseDown={(e) => {
        if (closeOnBackdrop && !disableEscape && e.target === e.currentTarget) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabelledBy ? undefined : ariaLabel || 'Dialog'}
        tabIndex={-1}
        className={`outline-none overscroll-contain ${panelClassName}`.trim()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

