"use client";
import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { ASK_CAPABILITIES_QUESTION, ASK_STARTERS, type AskChatDetail, type AskRun } from "@sr/shared";
import { ApiError } from "@/lib/api-client";
import { useAsk } from "./AskProvider";
import { AskAnswer, AskTime } from "./AskAnswer";
import { AskIcon } from "./AskIcon";
import { askPoll } from "./ask-api";
import { processingText } from "./ask-display";
import { AskDraft } from "./AskDraft";
import { AskReads } from "./AskReads";
import { AskOffNotice } from "./AskSwitch";

/** A run the transcript shows as done: its answer or its error is saved. */
function finished(run: Pick<AskRun, "status"> | undefined): boolean {
  return !!run && !["queued", "running", "cancelling"].includes(run.status);
}

function fitComposer(field: HTMLTextAreaElement) {
  field.style.height = "auto";
  field.style.height = `${Math.min(field.scrollHeight, 180)}px`;
}

export function AskConversation() {
  const ask = useAsk();
  const pending =
    ask.pending &&
    (ask.pending.chatId === ask.chatId ||
      (ask.submitting && ask.pending.originChatId === ask.chatId))
      ? ask.pending
      : null;
  // The run last active in this chat. Its streamed reply stays shown after the
  // run ends, until the transcript holds the run as done and the saved answer
  // takes its place in the same render.
  const activeHere = ask.active && ask.active.chatId === ask.chatId ? ask.active : null;
  const [held, setHeld] = useState<AskRun | null>(null);
  if (activeHere && held !== activeHere) setHeld(activeHere);
  const holding = held && held.chatId === ask.chatId ? held : null;
  const feed = useSWR<AskChatDetail>(
    ask.available && ask.chatId ? ["ask", ask.scope, "chat", ask.chatId] : null,
    () => ask.api.get(`/api/ask/chats/${ask.chatId}`),
    {
      ...askPoll<AskChatDetail>(activeHere || pending?.run || holding ? 1500 : 0),
      revalidateOnFocus: true,
      keepPreviousData: false,
    },
  );
  const [older, setOlder] = useState<{ chatId: string; pages: AskChatDetail[] }>({
    chatId: "",
    pages: [],
  });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState(false);
  const pages = older.chatId === ask.chatId ? older.pages : [];
  const data = ask.chatId ? feed.data : undefined;
  const messages = [
    ...new Map(
      [...pages.flatMap((page) => page.messages), ...(data?.messages ?? [])].map((message) => [
        message.id,
        message,
      ]),
    ).values(),
  ];
  const outcomes = new Map(
    [...pages.flatMap((page) => page.runs), ...(data?.runs ?? [])].map((run) => [run.id, run]),
  );
  const savedPending =
    pending?.run && messages.some((message) => message.runId === pending.run!.id);
  const optimistic = pending && !savedPending ? pending : null;
  const heldDone = !!holding && !activeHere && finished(outcomes.get(holding.id));
  if (heldDone) setHeld(null);
  const draftRun = activeHere
    ? ask.connectionLost
      ? null
      : activeHere
    : heldDone
      ? null
      : holding;
  const { acknowledge } = ask;
  useEffect(() => {
    if (savedPending && pending?.run) acknowledge(pending.run.id);
  }, [savedPending, pending?.run, acknowledge]);
  const before = pages[0]?.nextMessageCursor ?? (pages.length ? null : data?.nextMessageCursor);
  const empty = ask.available && !feed.isLoading && !feed.error && !messages.length && !optimistic;
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const nearBottom = useRef(true);
  const lastChat = useRef<string | null>(null);
  const preserveHeight = useRef<number | null>(null);
  const latestId = messages.at(-1)?.id;
  const latestRole = messages.at(-1)?.role;
  const outcomeVersion = [...outcomes.values()].map((run) => `${run.id}:${run.status}`).join(",");
  // A chat with no turns has nothing to follow: it stays at what Ask answers.
  useEffect(() => {
    const element = scroller.current;
    if (!element || empty) return;
    let width = element.clientWidth;
    let height = element.clientHeight;
    const observer = new ResizeObserver(() => {
      const changed = width !== element.clientWidth || height !== element.clientHeight;
      width = element.clientWidth;
      height = element.clientHeight;
      if (changed && nearBottom.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [empty]);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (preserveHeight.current !== null) {
      element.scrollTop += element.scrollHeight - preserveHeight.current;
      preserveHeight.current = null;
    } else {
      if (lastChat.current !== ask.chatId) nearBottom.current = true;
      if (empty) {
        if (lastChat.current !== ask.chatId) element.scrollTop = 0;
      } else if (nearBottom.current) {
        const answer =
          latestId && latestRole === "assistant"
            ? element.querySelector<HTMLElement>(`[data-ask-message="${CSS.escape(latestId)}"]`)
            : null;
        if (answer) {
          const question = answer.previousElementSibling;
          // Keep the question with a short answer. Long answers open at their
          // start; pagination and people reading older turns keep their place.
          const start =
            question instanceof HTMLElement &&
            question.matches(".ask-turn") &&
            answer.getBoundingClientRect().bottom - question.getBoundingClientRect().top <
              element.clientHeight - 48
              ? question
              : answer;
          element.scrollTop +=
            start.getBoundingClientRect().top - element.getBoundingClientRect().top - 24;
        } else element.scrollTop = element.scrollHeight;
      }
    }
    lastChat.current = ask.chatId;
  }, [
    messages.length,
    latestId,
    latestRole,
    outcomeVersion,
    ask.chatId,
    ask.active?.status,
    optimistic?.id,
    empty,
  ]);

  const loadOlder = async () => {
    if (!before || !ask.chatId || loadingOlder) return;
    const id = ask.chatId;
    setLoadingOlder(true);
    setOlderError(false);
    try {
      const page = await ask.api.get<AskChatDetail>(
        `/api/ask/chats/${id}?before=${encodeURIComponent(before)}`,
      );
      preserveHeight.current = scroller.current?.scrollHeight ?? null;
      setOlder((old) => ({ chatId: id, pages: [page, ...(old.chatId === id ? old.pages : [])] }));
    } catch {
      setOlderError(true);
    } finally {
      setLoadingOlder(false);
    }
  };
  const blocked =
    !ask.accepting ||
    !ask.activityKnown ||
    Boolean(ask.active) ||
    Boolean(optimistic) ||
    ask.submitting ||
    ask.navigating ||
    Boolean(ask.chatId && (feed.isLoading || feed.error));
  const focusedChat = useRef<string | undefined>(undefined);
  const focusAfterReply = useRef(false);
  useEffect(() => {
    if (feed.isLoading) return;
    const id = ask.chatId ?? "new";
    if (focusedChat.current !== id && !blocked) {
      focusedChat.current = id;
      const focused = document.activeElement;
      if (
        nearBottom.current &&
        window.getSelection()?.isCollapsed !== false &&
        (focused === document.body || focused?.closest(".ask-composer"))
      )
        composer.current?.focus({ preventScroll: true });
    }
  }, [ask.chatId, feed.isLoading, blocked]);
  useEffect(() => {
    if (blocked || !focusAfterReply.current) return;
    focusAfterReply.current = false;
    const focused = document.activeElement;
    if (
      nearBottom.current &&
      window.getSelection()?.isCollapsed !== false &&
      (focused === document.body || focused?.closest(".ask-composer"))
    )
      composer.current?.focus({ preventScroll: true });
  }, [blocked]);
  /** Sends `question` as it stands: a suggestion, or a failed question asked again. */
  const send = (question: string) => {
    if (blocked) return;
    focusAfterReply.current = true;
    nearBottom.current = true;
    void ask.submit(data?.context, question);
  };
  useEffect(() => {
    const field = composer.current;
    if (!field) return;
    fitComposer(field);
  }, [ask.draft]);
  useEffect(() => {
    const field = composer.current;
    if (!field) return;
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === field.clientWidth) return;
      width = field.clientWidth;
      fitComposer(field);
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, []);
  return (
    <div className={`ask-conversation${empty ? " ask-conversation--empty" : ""}`}>
      <div
        className="ask-transcript"
        ref={scroller}
        onScroll={() => {
          const element = scroller.current;
          if (element)
            nearBottom.current =
              element.scrollHeight - element.scrollTop - element.clientHeight < 100;
        }}
        aria-label="Conversation"
        tabIndex={0}
      >
        <div className="ask-thread">
          {before ? (
            <button data-track="ask.load_earlier_messages"
              className="gw-btn ask-load-more"
              disabled={loadingOlder}
              onClick={() => void loadOlder()}
            >
              {loadingOlder ? "Loading…" : "Load earlier messages"}
            </button>
          ) : null}
          {olderError ? (
            <p role="alert">Earlier messages couldn’t load. Please try again.</p>
          ) : null}
          {!ask.available ? (
            <div className="ask-empty">
              <h2>Chat is temporarily unavailable</h2>
              <p>Your conversations stay private. Try connecting again in a moment.</p>
              <button data-track="ask.retry_connection" className="gw-btn" onClick={() => void ask.refresh()}>
                Retry connection
              </button>
            </div>
          ) : null}
          {ask.available && feed.isLoading && !optimistic ? (
            <p className="ask-muted" role="status">
              Loading conversation…
            </p>
          ) : null}
          {ask.available && feed.error ? (
            <div className="ask-empty" role="alert">
              <h2>
                {feed.error instanceof ApiError && feed.error.statusCode === 404
                  ? "This chat couldn’t be found"
                  : "This chat couldn’t load"}
              </h2>
              <p>It may have expired, or it may belong to another account.</p>
              <button data-track="ask.retry_chat" className="gw-btn" onClick={() => void feed.mutate()}>
                Retry chat
              </button>
              <button data-track="ask.start_new_chat" className="gw-btn gw-btn--ghost" onClick={() => ask.select(null)}>
                Start a new chat
              </button>
            </div>
          ) : null}
          {empty ? (
            <div className="ask-empty ask-welcome">
              <h2>What’s happening with your router?</h2>
              <p>
                Ask in plain words. Answers come from your router’s requests, failures, logs and
                provider status, and name the sources they read.
              </p>
              <div className="ask-suggestions" role="group" aria-label="Suggested questions">
                <ul className="ask-suggestions-first">
                  <li>
                    <button data-track="ask.capabilities" type="button" disabled={blocked} onClick={() => send(ASK_CAPABILITIES_QUESTION)}>
                      <span>{ASK_CAPABILITIES_QUESTION}</span>
                      <AskIcon name="send" size={14} />
                    </button>
                  </li>
                </ul>
                {ASK_STARTERS.map(({ title, starters }) => (
                  <section key={title}>
                    <h3>{title}</h3>
                    <ul>
                      {starters.map(({ question }) => (
                        <li key={question}>
                          <button data-track="ask.suggestion" type="button" disabled={blocked} onClick={() => send(question)}>
                            <span>{question}</span>
                            <AskIcon name="send" size={14} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          ) : null}
          {messages.map((message) =>
            message.role === "assistant" && message.answer ? (
              <AskAnswer key={message.id} messageId={message.id} conversationId={ask.chatId ?? undefined} answer={message.answer} />
            ) : (
              <div className="ask-turn" key={message.id} data-ask-message={message.id}>
                <div className="ask-question">
                  <p dir="auto">{message.question}</p>
                  <div className="ask-message-meta">
                    <span className="ask-sr">You</span>
                    <AskTime value={message.createdAt} />
                  </div>
                </div>
                {outcomes.get(message.runId)?.error ? (
                  <div className="ask-turn-error" role="status">
                    <AskIcon name="alert" size={16} />
                    <div>
                      <p>{outcomes.get(message.runId)!.error!.message}</p>
                      <div className="ask-turn-error-actions">
                        <button data-track="ask.ask_again"
                          type="button"
                          className="gw-btn"
                          disabled={blocked || !message.question}
                          onClick={() => send(message.question ?? "")}
                        >
                          <AskIcon name="retry" size={14} />
                          Ask again
                        </button>
                        <button data-track="ask.edit_question"
                          type="button"
                          className="gw-btn gw-btn--ghost"
                          onClick={() => {
                            ask.setDraft(message.question ?? "");
                            composer.current?.focus();
                          }}
                        >
                          <AskIcon name="edit" size={14} />
                          Edit question
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            ),
          )}
          {optimistic ? (
            <div className="ask-turn" data-ask-message={optimistic.id}>
              <div className="ask-question">
                <p dir="auto">{optimistic.question}</p>
                <div className="ask-message-meta">
                  <span className="ask-sr">You</span>
                  <AskTime value={optimistic.createdAt} />
                </div>
              </div>
            </div>
          ) : null}
          {ask.submitting || optimistic || ask.active ? (
            <>
              <div className="ask-processing" role="status">
                <div className="ask-processing-line">
                  <span className="ask-ember" aria-hidden="true" />
                  <span className="ask-status-text">
                    {ask.submitting && !pending?.run
                      ? "Sending…"
                      : ask.connectionLost
                        ? "Reconnecting…"
                        : processingText(ask.active)}
                  </span>
                  {ask.active && ask.active.chatId !== ask.chatId ? (
                    <button data-track="ask.view_processing_question"
                      type="button"
                      className="ask-text-btn"
                      onClick={() => ask.select(ask.active!.chatId)}
                    >
                      View processing question
                    </button>
                  ) : null}
                  {ask.active ? (
                    <button data-track="ask.stop_button"
                      type="button"
                      className="ask-text-btn"
                      disabled={ask.active.status === "cancelling"}
                      onClick={() => void ask.stop()}
                    >
                      Stop
                    </button>
                  ) : null}
                </div>
                {ask.connectionLost ? (
                  <small>Your question is saved. Reconnecting won’t send it again.</small>
                ) : null}
                {!ask.connectionLost && ask.active?.chatId === ask.chatId ? (
                  <AskReads run={ask.active} />
                ) : null}
              </div>
            </>
          ) : null}
          {draftRun ? <AskDraft key={draftRun.id} run={draftRun} /> : null}
        </div>
      </div>
      <form
        className="ask-composer"
        onSubmit={(event) => {
          event.preventDefault();
          if (blocked || !ask.draft.trim()) return;
          focusAfterReply.current = true;
          nearBottom.current = true;
          void ask.submit(data?.context);
        }}
      >
        {ask.notice ? (
          <p className="ask-notice" role="alert">
            {ask.notice}
          </p>
        ) : null}
        <AskOffNotice />
        {ask.available && !ask.accepting && !ask.off ? (
          <p className="ask-notice">
            New questions are temporarily unavailable. You can still read your history.
          </p>
        ) : null}
        {ask.available && !ask.activityKnown ? (
          <p className="ask-notice" role="status">
            {ask.connectionLost
              ? "Connection lost. Reconnecting to check your question’s saved status."
              : "Checking whether a question is already running…"}{" "}
            <button data-track="ask.reconnect"
              type="button"
              className="gw-btn gw-btn--ghost"
              onClick={() => void ask.refresh()}
            >
              Reconnect
            </button>
          </p>
        ) : null}
        <label className="ask-sr" htmlFor="ask-question">
          Ask a question
        </label>
        <div className="ask-input">
          <textarea
            id="ask-question"
            ref={composer}
            value={ask.draft}
            onChange={(event) => ask.setDraft(event.target.value)}
            maxLength={4000}
            rows={1}
            placeholder={
              ask.active
                ? "You can leave this page. The answer will be here."
                : messages.length
                  ? "Ask a follow-up…"
                  : "Ask about your router…"
            }
            disabled={blocked}
            dir="auto"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (!blocked && ask.draft.trim()) {
                  focusAfterReply.current = true;
                  nearBottom.current = true;
                  void ask.submit(data?.context);
                }
              }
            }}
          />
          <button data-track="ask.send_button"
            className="ask-send"
            type="submit"
            aria-label={ask.submitting ? "Sending…" : "Send"}
            title="Send"
            disabled={blocked || !ask.draft.trim()}
          >
            <AskIcon name="send" size={18} />
          </button>
        </div>
        <p className="ask-composer-note">
          <AskIcon name="lock" size={12} />
          Private to you. Answers can be incomplete, so check the sources.
          {messages.length ? (
            <button data-track="ask.capabilities"
              type="button"
              className="ask-text-btn"
              disabled={blocked}
              onClick={() => send(ASK_CAPABILITIES_QUESTION)}
            >
              {ASK_CAPABILITIES_QUESTION}
            </button>
          ) : null}
          {ask.draft.length > 3600 ? <span>{ask.draft.length}/4000</span> : null}
        </p>
      </form>
    </div>
  );
}
