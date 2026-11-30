import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { BusinessConfig } from "./config/businessConfig";
import { resolveTenantAliasFromPath, resolveTenantSessionEndpoint } from "./runtimeConfig";
import {
  ArrowClockwise,
  Check,
  Info,
  Microphone,
  PaperPlaneRight,
  ShieldCheck,
  Stop,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import OwnerApp from "./admin";
import ControlCenter from "./admin/ControlCenter";
import CrmApp from "./crm/client/CrmApp";

interface VisitorSessionData {
  business: BusinessConfig;
  sessionId: string;
  isReturning: boolean;
  campaignSource: string;
  invitationId?: string;
  welcomeMessage: string;
}

export default function App() {
  const path = window.location.pathname;

  // Route to Client Sales CRM
  if (path.startsWith("/crm")) {
    return <CrmApp />;
  }

  // Route to Control Center
  if (path.startsWith("/admin")) {
    return <ControlCenter />;
  }
  if (path === "/" || path === "") {
    return <PlatformHomepage />;
  }
  return <CustomerApp />;
}

function PlatformHomepage() {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #0f172a 100%)",
        color: "#f8fafc",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        display: "flex",
        flexDirection: "column",
      }}
    >
      <header
        style={{
          maxWidth: "1120px",
          width: "100%",
          margin: "0 auto",
          padding: "24px 20px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          flexWrap: "wrap",
          boxSizing: "border-box",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div
            style={{
              width: "38px",
              height: "38px",
              borderRadius: "10px",
              background: "linear-gradient(135deg, #38bdf8, #6366f1)",
              display: "grid",
              placeItems: "center",
              fontWeight: 800,
              fontSize: "16px",
              color: "#0f172a",
            }}
          >
            AI
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: "18px", letterSpacing: "-0.02em" }}>
              AI-10-Sales
            </div>
            <div style={{ fontSize: "12px", color: "#94a3b8" }}>
              Multi-Tenant Conversational Sales Platform
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <a
            href="/crm"
            style={{
              padding: "10px 18px",
              borderRadius: "8px",
              background: "rgba(99, 102, 241, 0.18)",
              border: "1px solid rgba(99, 102, 241, 0.4)",
              color: "#a5b4fc",
              textDecoration: "none",
              fontWeight: 600,
              fontSize: "14px",
            }}
          >
            Client CRM Login
          </a>
          <a
            href="/admin"
            style={{
              padding: "10px 18px",
              borderRadius: "8px",
              background: "rgba(56, 189, 248, 0.14)",
              border: "1px solid rgba(56, 189, 248, 0.35)",
              color: "#7dd3fc",
              textDecoration: "none",
              fontWeight: 600,
              fontSize: "14px",
            }}
          >
            Administrator Login
          </a>
        </div>
      </header>

      <main
        style={{
          flex: 1,
          maxWidth: "1120px",
          width: "100%",
          margin: "0 auto",
          padding: "40px 20px 64px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          boxSizing: "border-box",
        }}
      >
        <div style={{ maxWidth: "720px" }}>
          <span
            style={{
              display: "inline-block",
              padding: "6px 12px",
              borderRadius: "999px",
              background: "rgba(99, 102, 241, 0.16)",
              border: "1px solid rgba(129, 140, 248, 0.35)",
              color: "#c7d2fe",
              fontSize: "12px",
              fontWeight: 600,
              marginBottom: "20px",
            }}
          >
            Dedicated AI Sales Advisors
          </span>
          <h1
            style={{
              fontSize: "clamp(2rem, 4.5vw, 3.25rem)",
              lineHeight: 1.12,
              fontWeight: 800,
              letterSpacing: "-0.03em",
              margin: "0 0 18px",
            }}
          >
            Business-specific AI sales assistants built for isolated customer conversations.
          </h1>
          <p
            style={{
              fontSize: "clamp(1rem, 2vw, 1.15rem)",
              lineHeight: 1.65,
              color: "#cbd5e1",
              margin: "0 0 32px",
            }}
          >
            AI-10-Sales powers private, brand-aligned conversational advisors that answer product
            questions, qualify buyer intent, and route consented leads for each business on its own
            dedicated endpoint.
          </p>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "14px",
              marginBottom: "40px",
            }}
          >
            <a
              href="/crm"
              style={{
                padding: "13px 24px",
                borderRadius: "10px",
                background: "linear-gradient(135deg, #6366f1, #38bdf8)",
                color: "#ffffff",
                textDecoration: "none",
                fontWeight: 700,
                fontSize: "15px",
              }}
            >
              Open Client Sales CRM
            </a>
            <a
              href="/admin"
              style={{
                padding: "13px 24px",
                borderRadius: "10px",
                background: "rgba(30, 41, 59, 0.8)",
                border: "1px solid rgba(148, 163, 184, 0.25)",
                color: "#f8fafc",
                textDecoration: "none",
                fontWeight: 700,
                fontSize: "15px",
              }}
            >
              Administrator Login
            </a>
          </div>
        </div>

        <section
          aria-label="Platform capabilities"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "18px",
          }}
        >
          <div
            style={{
              padding: "22px",
              borderRadius: "14px",
              background: "rgba(30, 41, 59, 0.72)",
              border: "1px solid rgba(148, 163, 184, 0.2)",
            }}
          >
            <h2 style={{ fontSize: "16px", fontWeight: 700, margin: "0 0 8px", color: "#f1f5f9" }}>
              Private Business URLs
            </h2>
            <p style={{ fontSize: "14px", lineHeight: 1.6, color: "#94a3b8", margin: 0 }}>
              Every onboarded business operates at its own dedicated assistant link (
              <code style={{ color: "#7dd3fc" }}>/&lt;business-url&gt;</code>) with isolated
              sessions and branding.
            </p>
          </div>
          <div
            style={{
              padding: "22px",
              borderRadius: "14px",
              background: "rgba(30, 41, 59, 0.72)",
              border: "1px solid rgba(148, 163, 184, 0.2)",
            }}
          >
            <h2 style={{ fontSize: "16px", fontWeight: 700, margin: "0 0 8px", color: "#f1f5f9" }}>
              Strict Tenant Isolation
            </h2>
            <p style={{ fontSize: "14px", lineHeight: 1.6, color: "#94a3b8", margin: 0 }}>
              Each assistant responds strictly from its own approved catalog, pricing, policies, and
              qualification criteria.
            </p>
          </div>
          <div
            style={{
              padding: "22px",
              borderRadius: "14px",
              background: "rgba(30, 41, 59, 0.72)",
              border: "1px solid rgba(148, 163, 184, 0.2)",
            }}
          >
            <h2 style={{ fontSize: "16px", fontWeight: 700, margin: "0 0 8px", color: "#f1f5f9" }}>
              Consent-First Lead Sync
            </h2>
            <p style={{ fontSize: "14px", lineHeight: 1.6, color: "#94a3b8", margin: 0 }}>
              Conversations enforce explicit customer consent controls before capturing contact
              details or syncing qualified leads.
            </p>
          </div>
        </section>
      </main>

      <footer
        style={{
          maxWidth: "1120px",
          width: "100%",
          margin: "0 auto",
          padding: "20px",
          borderTop: "1px solid rgba(148, 163, 184, 0.15)",
          fontSize: "13px",
          color: "#64748b",
          display: "flex",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          boxSizing: "border-box",
        }}
      >
        <span>AI-10-Sales Platform</span>
        <span>Authorized business link required for customer chat (/&lt;business-url&gt;)</span>
      </footer>
    </div>
  );
}

function CustomerApp() {
  const [session, setSession] = useState<VisitorSessionData | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const initSession = useCallback(async (forceNew = false) => {
    setSessionLoading(true);
    setSessionError(null);
    try {
      localStorage.removeItem("apex_sales_session");
      const urlParams = new URLSearchParams(window.location.search);
      const sessionEndpoint = resolveTenantSessionEndpoint(window.location.pathname);
      const response = await fetch(sessionEndpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: urlParams.get("ref") || "direct",
          invite: urlParams.get("invite") || undefined,
          forceNew,
        }),
      });
      if (!response.ok) {
        if (response.status === 404) {
          throw new Error("Business not found. Please check your public business link.");
        }
        if (response.status === 503 || response.status === 403) {
          throw new Error("Assistant unavailable. This business assistant is currently paused.");
        }
        throw new Error(`Could not open the conversation (${response.status}).`);
      }
      const sessionData = (await response.json()) as VisitorSessionData & {
        canonicalPublicUrl?: string;
      };
      if (
        sessionData.canonicalPublicUrl &&
        !window.location.pathname.startsWith("/b/") &&
        window.location.pathname !== `/${sessionData.canonicalPublicUrl}`
      ) {
        window.history.replaceState(
          null,
          "",
          `/${sessionData.canonicalPublicUrl}${window.location.search}`,
        );
      }
      setSession(sessionData);
    } catch (cause) {
      setSessionError(
        cause instanceof Error ? cause.message : "Could not establish a secure session.",
      );
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    void initSession();
  }, [initSession]);

  if (sessionLoading) {
    return (
      <main className="xanders-loading" aria-live="polite">
        <div className="xanders-loading-card">
          <div className="xanders-avatar">X</div>
          <div>
            <h1>AI Super Sales Agent X</h1>
            <p>Opening your private conversation…</p>
          </div>
        </div>
      </main>
    );
  }

  if (sessionError || !session) {
    return (
      <main className="xanders-loading xanders-error-shell">
        <div className="xanders-error-card">
          <WarningCircle size={38} />
          <h1>
            {sessionError?.includes("Business not found")
              ? "Business not found"
              : sessionError?.includes("Assistant unavailable")
                ? "Assistant unavailable"
                : "Connection error"}
          </h1>
          <p>{sessionError || "Failed to initialize a secure session."}</p>
          <button type="button" onClick={() => void initSession(true)}>
            <ArrowClockwise size={17} /> Retry
          </button>
        </div>
      </main>
    );
  }

  return (
    <Suspense fallback={null}>
      <SalesChatScreen session={session} onResetSession={() => void initSession(true)} />
    </Suspense>
  );
}

function formatVoiceDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function SalesChatScreen({
  session,
  onResetSession,
}: {
  session: VisitorSessionData;
  onResetSession: () => void;
}) {
  const [connected, setConnected] = useState(false);
  const [connectionProblem, setConnectionProblem] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [persistedWelcome, setPersistedWelcome] = useState<string | null>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);

  // Voice message state
  const [voiceState, setVoiceState] = useState<"idle" | "recording" | "transcribing" | "error">(
    "idle",
  );
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  type UiChatMessage = {
    id: string;
    role: "user" | "assistant";
    parts: { type: "text"; text: string }[];
  };

  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [status, setStatus] = useState<"ready" | "submitted" | "streaming">("ready");
  const busy = status === "submitted" || status === "streaming";

  const chatEndpoint = (() => {
    const alias = resolveTenantAliasFromPath(window.location.pathname);
    if (alias) return `/api/b/${encodeURIComponent(alias)}/chat`;
    const parts = session.sessionId.split("~");
    const bizId = parts.length === 4 ? parts[1] : "default";
    return `/api/b/${encodeURIComponent(bizId)}/chat`;
  })();

  useEffect(() => {
    setPersistedWelcome(session.welcomeMessage);
    setConnected(true);
    setConnectionProblem(false);

    let cancelled = false;
    void fetch(`${chatEndpoint}?sessionId=${encodeURIComponent(session.sessionId)}`, {
      credentials: "include",
    })
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          messages?: { role?: string; content?: string }[];
        };
        if (cancelled || !Array.isArray(data.messages)) return;
        setMessages(
          data.messages
            .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
            .map((m, idx) => ({
              id: `hist_${idx}`,
              role: m.role as "user" | "assistant",
              parts: [{ type: "text", text: m.content || "" }],
            })),
        );
      })
      .catch(() => {
        // Welcome message still renders cleanly even if history check fails
      });
    return () => {
      cancelled = true;
    };
  }, [chatEndpoint, session.sessionId, session.welcomeMessage]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus("ready");
  }, []);

  const sendMessage = useCallback(
    async ({ text }: { text: string }) => {
      const requestId = crypto.randomUUID();
      const userMsgId = `u_${requestId}`;
      const assistantMsgId = `a_${requestId}`;

      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", parts: [{ type: "text", text }] },
      ]);
      setStatus("submitted");
      setConnectionProblem(false);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch(chatEndpoint, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: session.sessionId,
            message: text,
            requestId,
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          let errMsg = "Temporary connection issue. Please try sending your message again.";
          try {
            const errJson = (await res.json()) as { message?: string; error?: string };
            if (errJson.message) errMsg = errJson.message;
          } catch {
            // ignore
          }
          setConnectionProblem(true);
          setMessages((prev) => [
            ...prev,
            { id: assistantMsgId, role: "assistant", parts: [{ type: "text", text: errMsg }] },
          ]);
          setStatus("ready");
          return;
        }

        setStatus("streaming");
        const bodyText = await res.text();
        let replyText = "";
        for (const line of bodyText.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6).trim();
          if (payload === "[DONE]") break;
          try {
            const evt = JSON.parse(payload) as { type?: string; delta?: string };
            if (evt.type === "text-delta" && evt.delta) {
              replyText += evt.delta;
            }
          } catch {
            // ignore non-JSON SSE lines
          }
        }

        setMessages((prev) => [
          ...prev,
          {
            id: assistantMsgId,
            role: "assistant",
            parts: [
              {
                type: "text",
                text: replyText || "I received your message. How else can I assist you?",
              },
            ],
          },
        ]);
        setConnected(true);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setConnectionProblem(true);
          setMessages((prev) => [
            ...prev,
            {
              id: assistantMsgId,
              role: "assistant",
              parts: [
                {
                  type: "text",
                  text: "Network interruption occurred. Please check your connection and try again.",
                },
              ],
            },
          ]);
        }
      } finally {
        abortRef.current = null;
        setStatus("ready");
      }
    },
    [chatEndpoint, session.sessionId],
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, status]);

  const cleanupVoiceRecording = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  const cancelRecording = useCallback(() => {
    cleanupVoiceRecording();
    audioChunksRef.current = [];
    setVoiceState("idle");
    setRecordingDuration(0);
  }, [cleanupVoiceRecording]);

  const stopAndTranscribe = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      cleanupVoiceRecording();
      setVoiceState("idle");
      return;
    }

    setVoiceState("transcribing");
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    return new Promise<void>((resolve) => {
      recorder.onstop = async () => {
        try {
          const mimeType = recorder.mimeType || "audio/webm";
          const audioBlob = new Blob(audioChunksRef.current, {
            type: mimeType,
          });
          audioChunksRef.current = [];
          cleanupVoiceRecording();

          if (audioBlob.size === 0) {
            setVoiceError("No audio recorded. Please try again.");
            setVoiceState("idle");
            resolve();
            return;
          }

          const response = await fetch("/api/transcribe", {
            method: "POST",
            headers: {
              "Content-Type": audioBlob.type || "audio/webm",
            },
            body: audioBlob,
          });

          if (!response.ok) {
            const errJson = (await response.json().catch(() => ({}))) as {
              error?: string;
            };
            setVoiceError(errJson.error || "Transcription failed. Please try again.");
            setVoiceState("error");
            resolve();
            return;
          }

          const result = (await response.json()) as {
            text?: string;
            success?: boolean;
          };
          const transcript = (result.text || "").trim();
          if (transcript) {
            setInputValue((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
            setVoiceError(null);
            setVoiceState("idle");
            setRecordingDuration(0);
            setTimeout(() => {
              composerRef.current?.focus();
            }, 50);
          } else {
            setVoiceError("No speech detected in recording. You can also type your message.");
            setVoiceState("idle");
          }
        } catch {
          setVoiceError("Transcription error. Please check your connection.");
          setVoiceState("error");
        } finally {
          resolve();
        }
      };
      recorder.stop();
    });
  }, [cleanupVoiceRecording]);

  const startRecording = useCallback(async () => {
    setVoiceError(null);
    if (!navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      let options: MediaRecorderOptions | undefined;
      if (typeof MediaRecorder.isTypeSupported === "function") {
        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
          options = { mimeType: "audio/webm;codecs=opus" };
        } else if (MediaRecorder.isTypeSupported("audio/webm")) {
          options = { mimeType: "audio/webm" };
        } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
          options = { mimeType: "audio/mp4" };
        }
      }

      const recorder = options ? new MediaRecorder(stream, options) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.start(250);
      setVoiceState("recording");
      setRecordingDuration(0);

      timerRef.current = window.setInterval(() => {
        setRecordingDuration((prev) => {
          if (prev >= 120) {
            void stopAndTranscribe();
            return prev;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setVoiceError(
        "Microphone permission was denied. Please allow microphone access to record voice messages.",
      );
      setVoiceState("idle");
    }
  }, [stopAndTranscribe]);

  useEffect(() => {
    return () => {
      cleanupVoiceRecording();
    };
  }, [cleanupVoiceRecording]);

  const send = () => {
    const text = inputValue.trim();
    if (!text || busy) return;
    sendMessage({ text });
    setInputValue("");
    composerRef.current?.focus();
  };

  return (
    <div className="xanders-app">
      <header className="xanders-header">
        <div className="xanders-header-person">
          <div className="xanders-avatar">{session.business.identity.name.slice(0, 1).toUpperCase()}</div>
          <div>
            <h1>{session.business.identity.name}</h1>
            <p>{connected ? "online" : "reconnecting…"}</p>
          </div>
        </div>
        <button
          type="button"
          className="xanders-header-action"
          onClick={onResetSession}
          aria-label="Start a new conversation"
          title="Start a new conversation"
        >
          <ArrowClockwise size={19} />
        </button>
      </header>

      {connectionProblem && (
        <output className="xanders-connection-alert">
          <WarningCircle size={16} /> Connection interrupted. Please retry your message.
        </output>
      )}

      <main className="xanders-chat" aria-label={`Conversation with ${session.business.identity.name}`}>
        <div className="xanders-chat-inner">
          {persistedWelcome && <MessageBubble speaker="assistant" text={persistedWelcome} />}

          {messages.map((message, index) => {
            const text = message.parts
              ?.filter((part) => part.type === "text")
              .map((part) => (part.type === "text" ? part.text : ""))
              .join("")
              .trim();
            if (!text) return null;
            return (
              <MessageBubble
                key={message.id || index}
                speaker={message.role === "user" ? "user" : "assistant"}
                text={text}
              />
            );
          })}

          {busy && (
            <div className="xanders-message incoming" aria-label="Xanders is typing">
              <div className="xanders-bubble xanders-typing">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </main>

      <footer className="xanders-composer">
        {voiceError && (
          <div className="xanders-voice-alert" role="alert">
            <WarningCircle size={15} />
            <span>{voiceError}</span>
            <button type="button" onClick={() => setVoiceError(null)} aria-label="Dismiss error">
              <X size={14} />
            </button>
          </div>
        )}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          {voiceState === "recording" ? (
            <div className="xanders-recording-bar" aria-live="polite">
              <span className="xanders-recording-indicator" />
              <span className="xanders-recording-text">Recording…</span>
              <span className="xanders-recording-timer">
                {formatVoiceDuration(recordingDuration)}
              </span>
              <button
                type="button"
                className="xanders-rec-cancel"
                onClick={cancelRecording}
                aria-label="Cancel recording"
                title="Cancel recording"
              >
                <Trash size={18} />
              </button>
              <button
                type="button"
                className="xanders-rec-confirm"
                onClick={() => void stopAndTranscribe()}
                aria-label="Stop and transcribe"
                title="Finish recording"
              >
                <Check size={18} weight="bold" />
              </button>
            </div>
          ) : voiceState === "transcribing" ? (
            <div className="xanders-transcribing-bar" aria-live="polite">
              <ArrowClockwise className="xanders-spin" size={17} />
              <span>Transcribing voice message…</span>
            </div>
          ) : (
            <>
              <textarea
                ref={composerRef}
                rows={1}
                value={inputValue}
                onChange={(event) => setInputValue(event.target.value.slice(0, 8000))}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }}
                placeholder="Type a message or use voice"
                aria-label="Message Xanders"
                disabled={busy}
              />
              {status === "streaming" ? (
                <button
                  type="button"
                  onClick={stop}
                  className="xanders-stop"
                  aria-label="Stop response"
                >
                  <Stop size={18} weight="fill" />
                </button>
              ) : inputValue.trim() ? (
                <button
                  type="submit"
                  disabled={busy}
                  aria-label="Send message"
                  className="xanders-send-btn"
                >
                  <PaperPlaneRight size={19} weight="fill" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  disabled={busy}
                  aria-label="Record voice message"
                  title="Record voice message"
                  className="xanders-mic-btn"
                >
                  <Microphone size={19} weight="fill" />
                </button>
              )}
            </>
          )}
        </form>
        <button type="button" className="xanders-privacy-link" onClick={() => setShowPrivacy(true)}>
          <ShieldCheck size={14} /> Privacy and consent
        </button>
      </footer>

      {showPrivacy && (
        <div className="xanders-modal-backdrop" role="presentation">
          <dialog open className="xanders-privacy-modal" aria-labelledby="privacy-title">
            <button
              type="button"
              className="xanders-modal-close"
              onClick={() => setShowPrivacy(false)}
              aria-label="Close privacy information"
            >
              <X size={20} />
            </button>
            <Info size={25} />
            <h2 id="privacy-title">Privacy and consent</h2>
            <p>{session.business.policies.dataPrivacyStatement}</p>
            <p>
              You can continue chatting without sharing contact details. Continued conversation is
              never treated as permission to contact you.
            </p>
            <button
              type="button"
              className="xanders-modal-done"
              onClick={() => setShowPrivacy(false)}
            >
              Done
            </button>
          </dialog>
        </div>
      )}
    </div>
  );
}

function MessageBubble({ speaker, text }: { speaker: "user" | "assistant"; text: string }) {
  return (
    <div className={`xanders-message ${speaker === "user" ? "outgoing" : "incoming"}`}>
      <div className="xanders-bubble">
        <p>{text}</p>
      </div>
    </div>
  );
}
