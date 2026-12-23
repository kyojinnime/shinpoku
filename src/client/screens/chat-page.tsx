import type { FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ChatMessageDto,
  ChatStreamEvent,
  RoadmapProposalDto,
} from "../../shared/chat";
import { ProposalList } from "../components/proposal-list";
import { api, formatApiError, streamChat } from "../lib/api";

const TOOL_LABELS: Record<string, string> = {
  search_web: "Mencari di web…",
  fetch_page: "Membuka halaman…",
  propose_roadmap_update: "Menyiapkan usulan roadmap…",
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
    </div>
  );
}

interface StreamHandlerContext {
  appendAssistant: (messageId: string, content: string) => void;
  fullText: { value: string };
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
  context.appendAssistant(streamEvent.messageId, context.fullText.value);
}

function useChat() {
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [proposals, setProposals] = useState<RoadmapProposalDto[]>([]);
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
      const [nextMessages, nextProposals] = await Promise.all([
        api.getChatMessages(),
        api.getProposals(),
      ]);
      setMessages(nextMessages);
      setProposals(nextProposals);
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
      },
    ]);
    const fullText = { value: "" };
    try {
      await streamChat(text, (streamEvent) => {
        handleStreamEvent(streamEvent, {
          fullText,
          setSendError,
          setStreamText,
          setToolStatus,
          appendAssistant: (messageId, content) => {
            setMessages((previous) => [
              ...previous,
              {
                id: messageId,
                channel: "app",
                role: "assistant",
                content,
                createdAt: new Date().toISOString(),
              },
            ]);
          },
        });
      });
    } catch (caught) {
      setSendError(formatApiError(caught));
    } finally {
      setSending(false);
      setStreamText("");
      setToolStatus(null);
      void refreshProposals();
    }
  }

  return {
    messages,
    load,
    loadError,
    loading,
    proposals,
    refreshProposals,
    sendError,
    sending,
    endRef,
    input,
    setInput,
    streamText,
    toolStatus,
    handleSubmit,
  };
}

export function ChatPage() {
  const {
    messages,
    load,
    loadError,
    loading,
    proposals,
    refreshProposals,
    sendError,
    sending,
    endRef,
    input,
    setInput,
    streamText,
    toolStatus,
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
