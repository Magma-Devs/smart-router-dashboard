"use client";

import { useId } from "react";
import { DialogLayer } from "./DialogLayer";

/* Ported from the design prototype (shell.jsx Modal). Rendered through
   DialogLayer: portaled to <body>, so the backdrop covers the whole viewport. */

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children?: React.ReactNode;
  md?: boolean;
  footer?: React.ReactNode;
  /** False while the dialog shows something it can show only once, such as a
   *  one-time link, so a stray click outside or a stray Escape cannot lose it.
   *  The close button still works. */
  dismissible?: boolean;
  /** The close button's `data-track` name. */
  closeTrack?: string;
  /** The dialog's own `data-track` name, set on its panel. */
  "data-track"?: string;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  md,
  footer,
  dismissible = true,
  closeTrack,
  "data-track": panelTrack,
}: ModalProps) {
  const titleId = useId();
  if (!open) return null;
  const cls = "gw-modal fade-in" + (md ? " gw-modal--md" : "");
  return (
    <DialogLayer
      backdropClassName="gw-modal-bg"
      panelClassName={cls}
      onDismiss={onClose}
      dismissible={dismissible}
      labelledBy={titleId}
      panelTrack={panelTrack}
    >
      <div className="gw-modal__head">
        <div className="gw-modal__title" id={titleId}>{title}</div>
        <button className="gw-btn gw-btn--ghost" data-track={closeTrack ?? "dialog.close_button"} style={{ padding: 5 }} onClick={onClose} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div className="gw-modal__body">{children}</div>
      {footer && <div className="gw-modal__foot">{footer}</div>}
    </DialogLayer>
  );
}
