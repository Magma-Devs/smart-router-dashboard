"use client";

import { useId } from "react";
import { DialogLayer } from "./DialogLayer";

/* Ported from the design prototype (page-providers.jsx SideSheet + the
   gw-sheet__head/title/sub/body/foot/steps structure of its call sites,
   incl. SheetStepBar). Rendered through DialogLayer, in both variants. */

export interface SideSheetSteps {
  /** Step labels, in order (SheetStepBar `steps`). */
  labels: string[];
  /** 1-based current step (SheetStepBar `current`). */
  current: number;
}

export interface SideSheetProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  sub?: React.ReactNode;
  wide?: boolean;
  /** Render as a centered modal instead of a right-edge sheet. */
  center?: boolean;
  footer?: React.ReactNode;
  steps?: SideSheetSteps;
  children?: React.ReactNode;
  /** The close button's `data-track` name. */
  closeTrack?: string;
  /** The sheet's own `data-track` name, set on its panel. */
  "data-track"?: string;
}

export function SideSheet({ open, onClose, title, sub, wide, center, footer, steps, children, closeTrack, "data-track": panelTrack }: SideSheetProps) {
  const titleId = useId();
  if (!open) return null;
  return (
    <DialogLayer
      backdropClassName={"gw-sheet-bg" + (center ? " gw-sheet-bg--center" : "")}
      panelClassName={"gw-sheet" + (wide ? " gw-sheet--wide" : "") + (center ? " gw-sheet--center" : "")}
      onDismiss={onClose}
      labelledBy={titleId}
      panelTrack={panelTrack ?? "sheet.panel"}
    >
      <div className="gw-sheet__head">
        <div>
          <p className="gw-sheet__title" id={titleId}>{title}</p>
          {sub && <p className="gw-sheet__sub">{sub}</p>}
        </div>
        <button className="gw-btn gw-btn--ghost" data-track={closeTrack ?? "sheet.close_button"} style={{ padding: 5 }} onClick={onClose} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>

      {steps && (
        <div className="gw-sheet__steps">
          {steps.labels.map((s, i) => {
            const idx = i + 1, isDone = steps.current > idx, isActive = steps.current === idx;
            return (
              <div key={i} className={"gw-sheet__step" + (isActive ? " active" : "") + (isDone ? " done" : "")}>
                <span className="gw-sheet__step-num">{isDone ? "✓" : idx}</span>{s}
              </div>
            );
          })}
        </div>
      )}

      <div className="gw-sheet__body">{children}</div>

      {footer && <div className="gw-sheet__foot">{footer}</div>}
    </DialogLayer>
  );
}
