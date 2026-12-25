import type { FormEvent, RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type {
  ChatMessageDto,
  ChatStreamEvent,
  RoadmapProposalDto,
  TutorChatContextDto,
} from "../../shared/chat";
import { ProposalList } from "../components/proposal-list";
import { SourceList } from "../components/source-list";
import { api, formatApiError, streamChat } from "../lib/api";
import { clearTutorContext, readTutorContext } from "../lib/tutor-context";

const TOOL_LABELS: Record<string, string> = {
  search_web: "Mencari di web…",
  fetch_page: "Membuka halaman…",
  propose_roadmap_update: "Menyiapkan usulan roadmap…",
  open_onboarding: "Menyiapkan Onboarding…",
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function ChatBubble({ message }: { message: ChatMessageDto }) {
  const isUser = message.role === "user";
  return (
    <div
      className={`chat-msg ${isUser ? "chat-msg-user" : "chat-msg-assistant"}`}
    >
      <div className="chat-msg-meta">
        <span>{isUser ? "Kamu" : "Coach"}</span>
        {message.channel === "telegram" ? (
          <span className="chat-badge">Telegram</span>
        ) : null}
        <span className="source-meta">{formatTime(message.createdAt)}</span>
      </div>
      <div className="chat-msg-content">{message.content}</div>
      {isUser ? null : <SourceList sources={message.sources} />}
    </div>
  );
}

interface StreamHandlerContext {
  appendAssistant: (
    messageId: string,
    content: string,
    sources: ChatMessageDto["sources"]
  ) => void;
  fullText: { value: string };
  onOnboarding: (outcome: string) => void;
  setSendError: (value: string | null) => void;
  setStreamText: (value: string) => void;
  setToolStatus: (value: string | null) => void;
}

function handleStreamEvent(
  streamEvent: ChatStreamEvent,
  context: StreamHandlerContext
): void {
  if (streamEvent.type === "delta") {
    context.fullText.value += streamEvent.text;
    context.setStreamText(context.fullText.value);
    return;
  }
  if (streamEvent.type === "tool") {
    context.setToolStatus(
      TOOL_LABELS[streamEvent.name] ?? `Menjalankan ${streamEvent.name}…`
    );
    return;
  }
  if (streamEvent.type === "error") {
    context.setSendError(streamEvent.message);
    return;
  }
  context.appendAssistant(
    streamEvent.messageId,
    context.fullText.value,
    streamEvent.sources
  );
  if (streamEvent.onboardingOutcome) {
    context.onOnboarding(streamEvent.onboardingOutcome);
  }
}

function useChat() {
  const navigate = useNavigate();
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [proposals, setProposals] = useState<RoadmapProposalDto[]>([]);
  const [selectedTitle, setSelectedTitle] = useState<string | null>(null);
  const [tutorContext, setTutorContext] = useState<TutorChatContextDto | null>(
    () => readTutorContext()
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [nextMessages, nextProposals, nextRoadmaps] = await Promise.all([
        api.getChatMessages(),
        api.getProposals(),
        api.getRoadmaps(),
      ]);
      const selected = nextRoadmaps.active.find(
        (item) => item.roadmap.id === nextRoadmaps.selectedRoadmapId
      );
      setMessages(nextMessages);
      setProposals(nextProposals);
      setSelectedTitle(selected?.goal.title ?? null);
    } catch (caught) {
      setLoadError(formatApiError(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshProposals = useCallback(async () => {
    try {
      setProposals(await api.getProposals());
    } catch {
      // Daftar proposal bisa dimuat ulang manual bila gagal.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const scrollSignal = messages.length + streamText.length + (sending ? 1 : 0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll ulang setiap ada pesan, delta stream, atau status mengirim baru (dipicu scrollSignal)
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [scrollSignal]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = input.trim();
    if (!text || sending) {
      return;
    }
    setSending(true);
    setSendError(null);
    setToolStatus(null);
    setStreamText("");
    setInput("");
    setMessages((previous) => [
      ...previous,
      {
        id: `temp-${Date.now()}`,
        channel: "app",
        role: "user",
        content: text,
        createdAt: new Date().toISOString(),
        sources: [],
      },
    ]);
    const fullText = { value: "" };
    try {
      await streamChat(
        text,
        (streamEvent) => {
          handleStreamEvent(streamEvent, {
            fullText,
            onOnboarding: (outcome) => {
              navigate(`/onboarding?outcome=${encodeURIComponent(outcome)}`);
            },
            setSendError,
            setStreamText,
            setToolStatus,
            appendAssistant: (messageId, content, sources) => {
              setMessages((previous) => [
                ...previous,
                {
                  id: messageId,
                  channel: "app",
                  role: "assistant",
                  content,
                  createdAt: new Date().toISOString(),
                  sources,
                },
              ]);
            },
          });
        },
        tutorContext
      );
    } catch (caught) {
      setSendError(formatApiError(caught));
    } finally {
      setSending(false);
      setStreamText("");
      setToolStatus(null);
      void refreshProposals();
    }
  }

  function dismissTutorContext() {
    clearTutorContext();
    setTutorContext(null);
  }

  return {
    messages,
    load,
    loadError,
    loading,
    proposals,
    refreshProposals,
    selectedTitle,
    sendError,
    sending,
    endRef,
    input,
    setInput,
    streamText,
    toolStatus,
    tutorContext,
    dismissTutorContext,
    handleSubmit,
  };
}

function TutorContextCard({
  context,
  onDismiss,
}: {
  context: TutorChatContextDto;
  onDismiss: () => void;
}) {
  return (
    <article className="context-card stack">
      <div className="context-head">
        <div>
          <p className="concept-label">KONTEKS TUTOR</p>
          <strong>{context.conceptTitle}</strong>
        </div>
        <button
          className="btn btn-ghost btn-small"
          onClick={onDismiss}
          type="button"
        >
          Tutup konteks
        </button>
      </div>
      <p className="source-meta">{context.lessonSummary}</p>
      <p className="feedback-text">
        <span className="concept-label">Soal:</span> {context.prompt}
      </p>
      {context.answer ? (
        <p className="feedback-text">
          <span className="concept-label">Jawabanmu:</span> {context.answer}
        </p>
      ) : null}
      {context.feedback ? (
        <p className="feedback-text">
          <span className="concept-label">Feedback:</span> {context.feedback}
        </p>
      ) : null}
      <p className="source-meta">
        Chat tidak menggantikan syarat mastery; jawaban di sini tidak mengubah
        status Concept.
      </p>
    </article>
  );
}

function ChatTimeline({
  endRef,
  messages,
  sending,
  streamText,
  toolStatus,
}: {
  endRef: RefObject<HTMLDivElement | null>;
  messages: ChatMessageDto[];
  sending: boolean;
  streamText: string;
  toolStatus: string | null;
}) {
  return (
    <div className="chat-timeline">
      {messages.length === 0 && !sending ? (
        <p className="lede">
          Belum ada percakapan. Mulai dengan pertanyaan tentang materimu.
        </p>
      ) : null}
      {messages.map((message) => (
        <ChatBubble key={message.id} message={message} />
      ))}
      {sending ? (
        <div className="chat-msg chat-msg-assistant">
          <div className="chat-msg-meta">
            <span>Coach</span>
            <span className="chat-badge">live</span>
          </div>
          <div className="chat-msg-content">
            {streamText || toolStatus ? (
              <>
                {streamText}
                {toolStatus ? (
                  <p className="chat-tool-status">{toolStatus}</p>
                ) : null}
              </>
            ) : (
              <p className="chat-tool-status">Menghubungi coach…</p>
            )}
          </div>
        </div>
      ) : null}
      <div ref={endRef} />
    </div>
  );
}

export function ChatPage() {
  const {
    messages,
    load,
    loadError,
    loading,
    proposals,
    refreshProposals,
    selectedTitle,
    sendError,
    sending,
    endRef,
    input,
    setInput,
    streamText,
    toolStatus,
    tutorContext,
    dismissTutorContext,
    handleSubmit,
  } = useChat();

  return (
    <section className="page page-enter">
      <header className="page-head">
        <div>
          <p className="eyebrow">Tanya bebas</p>
          <h1>Chat</h1>
        </div>
      </header>
      <p className="lede">
        Tanya konsep, minta contoh, atau minta usulan perubahan roadmap. Pesan
        Telegram dari OpenClaw muncul di timeline ini dengan badge Telegram.
      </p>
      {selectedTitle ? (
        <div className="chip-row">
          <span className="chip">Roadmap terpilih: {selectedTitle}</span>
        </div>
      ) : null}

      {tutorContext ? (
        <TutorContextCard
          context={tutorContext}
          onDismiss={dismissTutorContext}
        />
      ) : null}

      <ProposalList onChanged={refreshProposals} proposals={proposals} />

      <article className="card stack chat-card">
        {loading ? <p className="lede">Memuat percakapan…</p> : null}
        {loadError ? (
          <div className="stack">
            <p className="notice notice-error" role="alert">
              {loadError}
            </p>
            <div className="form-actions">
              <button
                className="btn"
                onClick={() => {
                  void load();
                }}
                type="button"
              >
                Coba lagi
              </button>
            </div>
          </div>
        ) : null}

        {loading || loadError ? null : (
          <ChatTimeline
            endRef={endRef}
            messages={messages}
            sending={sending}
            streamText={streamText}
            toolStatus={toolStatus}
          />
        )}

        {sendError ? (
          <p className="notice notice-error" role="alert">
            {sendError}
          </p>
        ) : null}

        <form className="stack" onSubmit={handleSubmit}>
          <label className="field" htmlFor="chat-input">
            <span>Pesan untuk coach</span>
            <textarea
              className="input"
              disabled={sending}
              id="chat-input"
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Contoh: Jelaskan bedanya interface dan type alias di TypeScript…"
              rows={3}
              value={input}
            />
            <small>Ctrl+Enter untuk mengirim.</small>
          </label>
          <div className="form-actions">
            <button
              className="btn"
              disabled={sending || input.trim().length === 0}
              type="submit"
            >
              {sending ? "Coach menjawab…" : "Kirim"}
            </button>
          </div>
        </form>
      </article>
    </section>
  );
}
