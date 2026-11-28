import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import type { ChatAgent } from "./server";
import type { BusinessConfig } from "./config/businessConfig";
import { resolveTenantSessionEndpoint } from "./runtimeConfig";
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

  // Route to Control Center
  if (path.startsWith("/admin")) {
    return <ControlCenter />;
  }
  return <CustomerApp />;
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
          throw new Error("Business not found. Please open a valid /b/:slug link.");
        }
        throw new Error(`Could not open the conversation (${response.status}).`);
      }
      setSession(await response.json());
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
          <h1>{sessionError?.includes("Business not found") ? "Business not found" : "Connection error"}</h1>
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

  const agent = useAgent<ChatAgent>({
    agent: "ChatAgent",
    name: session.sessionId,
    onOpen: useCallback(() => {
      setConnected(true);
      setConnectionProblem(false);
    }, []),
    onClose: useCallback(() => setConnected(false), []),
    onError: useCallback(() => {
      setConnected(false);
      setConnectionProblem(true);
    }, []),
  });

  const { messages, sendMessage, stop, status } = useAgentChat({
    agent,
    experimental_throttle: 50,
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    if (!connected || status !== "ready") return;
    void agent
      .call<{ text: string }>("ensureWelcome", [session.welcomeMessage])
      .then((saved) => setPersistedWelcome(saved.text))
      .catch(() => setPersistedWelcome(session.welcomeMessage));
    void agent
      .call("setArrivalMetadata", [
        {
          campaignSource: session.campaignSource,
          invitationId: session.invitationId,
        },
      ])
      .catch(() => undefined);
  }, [
    agent,
    connected,
    session.campaignSource,
    session.invitationId,
    session.welcomeMessage,
    status,
  ]);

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
          <div className="xanders-avatar">X</div>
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
          <WarningCircle size={16} /> Connection interrupted. Xanders will reconnect automatically.
        </output>
      )}

      <main className="xanders-chat" aria-label="Conversation with Xanders">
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
