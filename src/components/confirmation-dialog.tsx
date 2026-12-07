"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface AffectedItem {
  type: string;
  value: string;
}

export interface ConfirmationConfig {
  title: string;
  message?: string;
  actionName: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  showAffectedItem?: AffectedItem;
  blocking?: boolean;
}

export function ConfirmationDialog() {
  const [config, setConfig] = useState<ConfirmationConfig | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const firstConfirmFocusRef = useRef<HTMLButtonElement>(null);
  const instanceIdRef = useRef(0);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const confirm = useCallback(
    (conf: ConfirmationConfig) => {
      instanceIdRef.current += 1;
      const currentId = instanceIdRef.current;
      setConfig(conf);
      // Allow React state to settle before showing dialog
      setTimeout(() => {
        const element = dialogRef.current;
        if (element && currentId === instanceIdRef.current) {
          element.showModal();
        }
      }, 0);
    },
    []
  );

  const handleCancel = useCallback(() => {
    if (!config) return;
    const element = dialogRef.current;
    if (element) {
      element.close();
    }
    const originalOnCancel = config.onCancel;
    setTimeout(() => {
      if (config) {
        setConfig(null);
        originalOnCancel?.();
      }
    }, 200); // Wait for close animation
  }, [config]);

  const handleConfirm = useCallback(() => {
    if (!config) return;
    const originalOnConfirm = config.onConfirm;
    setTimeout(() => {
      setConfig(null);
      originalOnConfirm();
    }, 200);
  }, [config]);

  const handleBackdropClick = () => {
    if (config?.blocking) return;
    handleCancel();
  };

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    if (config && !element.open) element.showModal();
    else if (!config && element.open) element.close();
  }, [config]);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    if (config?.blocking) {
      element.addEventListener("cancel", (e) => {
        e.preventDefault();
        handleBackdropClick();
      });
    }
    return () => {
      element.removeEventListener("cancel", handleBackdropClick);
    };
  }, [config?.blocking, handleBackdropClick]);

  useEffect(() => {
    if (config?.blocking) {
      setTimeout(() => firstConfirmFocusRef.current?.focus(), 100);
    }
  }, [config?.blocking]);

  if (!isMounted) return null;

  return createPortal(
    <dialog
      ref={dialogRef}
      className="confirmation-dialog"
      onCancel={config?.blocking ? handleBackdropClick : handleCancel}
    >
      <div className="confirmation-dialog-form">
        <header className="confirmation-dialog-header">
          <div className="confirmation-icon warning">
            <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M20 2C9.95431 2 2 9.95431 2 20C2 30.0457 9.95431 38 20 38C30.0457 38 38 30.0457 38 20C38 9.95431 30.0457 2 20 2ZM16 26C16 25.4477 16.4477 25 17 25H23C23.5523 25 24 25.4477 24 26C24 26.5523 23.5523 27 23 27H17C16.4477 27 16 26.5523 16 26ZM17 15V20H23V15H17Z"
                fill="#fde047"
              />
            </svg>
          </div>
          <div>
            <h2 className="confirmation-title">{config?.title}</h2>
            {config?.message && <p className="confirmation-message">{config.message}</p>}
          </div>
        </header>

        {config?.showAffectedItem && !config?.message && (
          <section className="confirmation-subtext">
            <p>{config.showAffectedItem.type}: <strong>{config.showAffectedItem.value}</strong></p>
          </section>
        )}
        {config?.showAffectedItem && config?.message && (
          <section className="confirmation-subtext confirmation-subtext-single">
            <p>{config.showAffectedItem.type}: <strong>{config.showAffectedItem.value}</strong></p>
          </section>
        )}

        {config?.showAffectedItem && !config?.message && (
          <details className="confirmation-details">
            <summary className="confirmation-details-summary">
              {config.showAffectedItem.type}
            </summary>
            <p className="confirmation-details-value">{config.showAffectedItem.value}</p>
          </details>
        )}

        <footer className="confirmation-dialog-footer">
          <button
            type="button"
            className="button button-danger"
            onClick={handleConfirm}
            ref={firstConfirmFocusRef}
          >
            {config?.confirmLabel || config?.actionName}
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={handleCancel}
          >
            {config?.cancelLabel || "Cancel"}
          </button>
        </footer>
      </div>
    </dialog>,
    document.body
  );
}
