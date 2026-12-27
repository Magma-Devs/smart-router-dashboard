import type { CSSProperties, ReactNode } from "react";
import { SkelLine, SkelValue } from "./Skel";
import { Tip } from "./Tip";

export interface Stat {
  key: string;
  label: string;
  tip?: string | null;
  value: ReactNode;
  /** Only for a figure past its threshold; a normal one is drawn in the text colour. */
  color?: string;
  /** Nothing to say under the figure: leave it out. */
  sub?: ReactNode;
  loading?: boolean;
  /** Its own read is refreshing: this cell alone dims. */
  dim?: boolean;
}

/**
 * The figures a page leads with, in one strip: one surface, a rule between
 * cells. `columns` weighs the cells where they fit in a row (globals.css
 * `.gw-stats`), so the figure that matters most can take more room.
 */
export function StatStrip({ stats, columns, dim = false }: { stats: Stat[]; columns?: string; dim?: boolean }) {
  return (
    <div className="gw-stats" style={{ "--stats-cols": columns ?? `repeat(${stats.length}, minmax(0, 1fr))` } as CSSProperties}>
      <div className="gw-stats__row" style={{ opacity: dim ? 0.55 : 1, transition: "opacity 0.2s" }}>
        {stats.map((s) => (
          <div key={s.key} className="gw-stats__cell">
            <div style={{ opacity: !dim && s.dim ? 0.55 : 1, transition: "opacity 0.2s" }}>
              <div className="gw-stats__label"><Tip text={s.tip}>{s.label}</Tip></div>
              <div className="gw-stats__value" style={s.color ? { color: s.color } : undefined}>
                {s.loading ? <SkelValue h={26} w={96} /> : s.value}
              </div>
              {/* The line under a figure is a claim about the deployment: a
                  ghost until the answer is in, never a sentence. */}
              {s.loading ? <div className="gw-stats__sub gw-stats__sub--skel"><SkelLine w={120} /></div>
                : s.sub ? <div className="gw-stats__sub">{s.sub}</div> : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
