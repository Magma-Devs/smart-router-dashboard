"use client";
import { useEffect, useRef, useState } from "react";
import type { AskAnswer as Answer } from "@sr/shared";
import {
  answerHasGap,
  answerSections,
  answerText,
  evidenceBadges,
  evidenceSourceLabel,
  windowSpansDays,
} from "./ask-display";
import { AskIcon } from "./AskIcon";
import { AskMarkdown } from "./AskMarkdown";
import { LocalTime } from "@/components/gateway/LocalTime";
import { useUsageState } from "@/components/gateway/UsageConsent";
import { track, usageAllowed } from "@/lib/usage";
import { readRating, saveRating, type AskRating } from "./ask-rating";

/** A time in the dashboard's one format: today's as a time, an older one with
 * its day. `withDay` shows the day on today's too. */
export function AskTime({ value, withDay = false }: { value: string; withDay?: boolean }) {
  const today = new Date(value).toDateString() === new Date().toDateString();
  return <LocalTime t={value} format={today && !withDay ? "time" : "dayTime"} />;
}
/**
 * Whether the answer helped: one rating per answer, kept in this browser, sent
 * as `ask_feedback`. Usage data is the only place a rating goes, so the thumbs
 * are shown only while it is recorded (the deployment has it on and this
 * person accepted it): a rating is never taken and dropped.
 */
function RateAnswer({ messageId, conversationId }: { messageId: string; conversationId: string }) {
  const usage = useUsageState();
  const [rating, setRating] = useState<AskRating | null>(null);
  useEffect(() => setRating(readRating(messageId)), [messageId]);
  if (!usageAllowed(usage.available, usage.consent)) return null;
  const rate = (value: AskRating) => {
    if (rating === value) return;
    setRating(value);
    saveRating(messageId, value);
    track("ask_feedback", { conversation_id: conversationId, rating: value });
  };
  return (
    <div className="ask-rate" role="group" aria-label="Did this answer help?">
      {(["up", "down"] as const).map((value) => (
        <button
          key={value}
          type="button"
          data-track={value === "up" ? "ask.answer_helpful" : "ask.answer_not_helpful"}
          className={`gw-btn gw-btn--ghost${rating === value ? " is-on" : ""}`}
          aria-pressed={rating === value}
          aria-label={value === "up" ? "This helped" : "This didn’t help"}
          title={value === "up" ? "This helped" : "This didn’t help"}
          onClick={() => rate(value)}
        >
          <AskIcon name={value} size={14} />
        </button>
      ))}
      <span className="ask-sr" role="status">
        {rating ? "Thanks, noted" : ""}
      </span>
    </div>
  );
}
function CopyAnswer({ answer, conversationId }: { answer: Answer; conversationId?: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return (
    <div className="ask-copy">
      <button
        data-track="ask.copy_answer"
        className="gw-btn gw-btn--ghost"
        aria-label={status === "copied" ? "Copied" : "Copy answer"}
        title={status === "copied" ? "Copied" : "Copy answer"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(answerText(answer));
            setStatus("copied");
            if (conversationId) track("ask_copy", { conversation_id: conversationId });
          } catch {
            setStatus("failed");
          }
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setStatus("idle"), 2500);
        }}
      >
        <AskIcon name={status === "copied" ? "check" : "copy"} size={14} />
        <span>{status === "copied" ? "Copied" : "Copy"}</span>
      </button>
      <span className="ask-sr" role="status">
        {status === "copied"
          ? "Answer copied"
          : status === "failed"
            ? "Copy failed. Select the answer text and copy it manually."
            : ""}
      </span>
      {status === "failed" ? <small>Couldn’t copy. Select the text to copy it.</small> : null}
    </div>
  );
}
/** An answer stored before answers were Markdown: its summary and sections. */
function LegacyAnswer({ answer }: { answer: Answer }) {
  const sections = answerSections(answer);
  return (
    <>
      <p className="ask-summary" dir="auto">
        {answer.summary}
      </p>
      {sections.length ? (
        <ol className="ask-sections">
          {sections.map((section, i) => (
            <li key={i}>
              <h3 dir="auto">{section.title}</h3>
              <p dir="auto">{section.body}</p>
              {section.points?.length ? (
                <ul>
                  {section.points.map((point, j) => (
                    <li key={j} dir="auto">
                      {point}
                    </li>
                  ))}
                </ul>
              ) : null}
              {section.stat ? (
                <div className={`ask-stat ask-stat--${section.stat.tone}`}>
                  <strong dir="auto">{section.stat.value}</strong>
                  <span dir="auto">{section.stat.label}</span>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </>
  );
}
export function AskAnswer({
  answer,
  messageId,
  conversationId,
}: {
  answer: Answer;
  messageId?: string;
  /** The chat this answer is in; without it the answer is shown, not rated or tracked. */
  conversationId?: string;
}) {
  const partial = answerHasGap(answer);
  const sources = answer.evidence.length;
  return (
    <article className="ask-answer" aria-label="Answer" data-ask-message={messageId}>
      {answer.markdown ? <AskMarkdown text={answer.markdown} /> : <LegacyAnswer answer={answer} />}
      {partial ? (
        <p className="ask-coverage-warning">
          Some of the data behind this answer was missing or cut short. The sources say which.
        </p>
      ) : null}
      <div className="ask-answer-foot">
        {sources ? (
          <details className="ask-evidence">
            <summary data-track="ask.sources_toggle">
              <AskIcon name="sources" size={13} />
              <span>
                {sources} {sources === 1 ? "source" : "sources"}
              </span>
              <span className="ask-evidence-names" aria-hidden="true">
                {[
                  ...new Set(
                    answer.evidence.map(
                      (item) => item.label ?? evidenceSourceLabel(item.operationId),
                    ),
                  ),
                ]
                  .slice(0, 3)
                  .join(", ")}
              </span>
            </summary>
            <ul>
              {answer.evidence.map((item) => (
                <li key={item.id}>
                  <div>
                    <span>
                      <strong>{evidenceSourceLabel(item.operationId)}</strong>
                      {item.label ? (
                        <span className="ask-evidence-label"> {item.label}</span>
                      ) : null}
                    </span>
                    <span className="ask-coverage-badges">
                      {evidenceBadges(item).map((badge) => (
                        <span
                          key={badge.label}
                          className={`ask-coverage ask-coverage--${badge.tone}`}
                          title={badge.title}
                        >
                          {badge.label}
                        </span>
                      ))}
                    </span>
                  </div>
                  <div>
                    {item.from ? (
                      <>
                        <AskTime value={item.from} withDay={windowSpansDays(item.from, item.to)} />
                        {item.to ? (
                          <>
                            {" "}
                            to{" "}
                            <AskTime
                              value={item.to}
                              withDay={windowSpansDays(item.from, item.to)}
                            />
                          </>
                        ) : null}
                      </>
                    ) : (
                      <>
                        Observed <AskTime value={item.observedAt} />
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <div className="ask-answer-actions">
          {messageId && conversationId ? <RateAnswer messageId={messageId} conversationId={conversationId} /> : null}
          <CopyAnswer answer={answer} conversationId={conversationId} />
          <AskTime value={answer.answeredAt} />
        </div>
      </div>
    </article>
  );
}
