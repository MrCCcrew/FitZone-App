import { resolveRecordedDurationMs } from "@/lib/ai-coach/voice/recording-duration";
"use client";

import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";
import { useLang } from "@/lib/language";
import { Loader2, Mic, Phone, PhoneOff, Send, Square } from "lucide-react";
import { describeRealtimeFailure } from "@/lib/ai-coach/realtime-failure";
import { classifyRealtimeResponseOutcome } from "@/lib/ai-coach/realtime-response-outcome";
import {
  actionsFromNavigationTarget,
  COACH_UI_ACTION_EVENT,
  COACH_UI_ACTION_RESULT_EVENT,
  type CoachUiActionBatch,
  type CoachUiActionResult,
} from "@/lib/ai-coach/ui-action-dispatcher";
import { findCoachPageById, findCoachPageByRoute } from "@/lib/ai-coach/page-registry";
import type { CoachAction } from "@/lib/ai-coach/types";

type ChatMessage = {
  id: string;
  senderType: "user" | "bot" | "admin" | "staff" | "system";
  senderName?: string | null;
  content: string;
  createdAt: string;
  metadata?: { membershipId?: string; closeSession?: boolean; action?: { type: "navigate"; pageId: "store" }; structured?: { intent?: string; actions?: CoachAction[] } } | null;
};

type QuickAction = {
  id: string;
  label: string;
  prompt: string;
};

type ChatSessionPayload = {
  id: string;
  status?: "open" | "live" | "resolved";
  visitorName?: string | null;
  visitorPhone?: string | null;
  messages: ChatMessage[];
  recommendedMembership?: { id: string; name: string; price: number } | null;
  quickActions?: QuickAction[];
  error?: string;
};

const STORAGE_KEY = "fitzone-live-chat-session";
const VISITOR_KEY = "fitzone-live-chat-visitor";
export const recorderMimeCandidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"] as const;

export function isClientVoiceDebugEnabled(value = process.env.NEXT_PUBLIC_AI_COACH_VOICE_DEBUG_ENABLED) {
  if (value === "true") return true;
  // Opening the site once with ?voicedebug=1 shows the voice diagnostics panel in that tab (for testing on a real phone).
  if (typeof window === "undefined") return false;
  try {
    if (new URLSearchParams(window.location.search).get("voicedebug") === "1") window.sessionStorage.setItem("fz-voice-debug", "1");
    return window.sessionStorage.getItem("fz-voice-debug") === "1";
  } catch {
    return false;
  }
}

export function logClientVoiceDebug(enabled: boolean, level: "info" | "error", event: string, details?: unknown) {
  if (!enabled) return;
  console[level](event, details);
}

export function selectSupportedRecorderMime(isSupported: (mime: string) => boolean) {
  return recorderMimeCandidates.find(isSupported) ?? "";
}

export function stopMediaRecorder(recorder: Pick<MediaRecorder, "state" | "stop"> | null) {
  if (recorder?.state === "recording") recorder.stop();
}

export function buildFinalRecording(chunks: Blob[], mime: string) {
  return new Blob(chunks.filter((chunk) => chunk.size > 0), { type: mime });
}

export function messageFingerprint(text: string) {
  let hash = 2166136261;
  for (const char of text.trim().toLowerCase()) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `${text.trim().length}:${(hash >>> 0).toString(36)}`;
}

export function canSubmitMessage(input: { fingerprint: string; inFlightFingerprint: string | null; recent: { fingerprint: string; at: number } | null; now: number; cooldownMs?: number }) {
  return !input.inFlightFingerprint && !(input.recent?.fingerprint === input.fingerprint && input.now - input.recent.at < (input.cooldownMs ?? 1500));
}

export function shouldAutoPlayMessageTts(source: "typed" | "stt", realtimeActive: boolean) {
  return source === "stt" && !realtimeActive;
}

export function shouldReuseTtsAudio(activeMessageId: string | null, messageId: string) {
  return activeMessageId === messageId;
}

export function createRealtimeToolOutputEvents(callId: string, result: unknown) {
  return [
    { type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify(result) } },
    { type: "response.create" },
  ];
}

export function canStartRealtimeConnection(input: { enabled: boolean; state: string; connectionInFlight: boolean; sessionRequestInFlight: boolean; hasPeer: boolean; hasDataChannel: boolean; supported: boolean }) {
  return input.enabled && (input.state === "idle" || input.state === "error") && !input.connectionInFlight && !input.sessionRequestInFlight && !input.hasPeer && !input.hasDataChannel && input.supported;
}

export const hasRealtimeResponseOutput = (audioStarted: boolean) => audioStarted;

export function setRealtimeMicrophoneEnabled(
  stream: MediaStream | null,
  enabled: boolean,
) {
  stream?.getAudioTracks().forEach((track) => {
    if (track.readyState === "live") track.enabled = enabled;
  });
}

export function shouldCreateRealtimeResponseForSpeech(input: {
  speechStartedAt: number;
  speechStoppedAt: number;
  responseActive: boolean;
  minimumSpeechMs?: number;
}) {
  const minimumSpeechMs = input.minimumSpeechMs ?? 350;
  return (
    input.speechStartedAt > 0 &&
    input.speechStoppedAt >= input.speechStartedAt &&
    input.speechStoppedAt - input.speechStartedAt >= minimumSpeechMs &&
    !input.responseActive
  );
}

export const shouldShowMessageTts = (realtimeCallActive: boolean) => !realtimeCallActive;

export type VoiceCapabilities = { voiceEnabled: boolean; realtimeEnabled: boolean; recorderEnabled: boolean; ttsEnabled: boolean };

/** Public build flags are capabilities, not session state. Keep them stable if a session request fails. */
export function getVoiceCapabilities(flags = {
  voice: process.env.NEXT_PUBLIC_AI_COACH_VOICE_ENABLED,
  realtime: process.env.NEXT_PUBLIC_AI_COACH_REALTIME_VOICE_ENABLED,
  recorder: process.env.NEXT_PUBLIC_AI_COACH_STT_ENABLED,
  tts: process.env.NEXT_PUBLIC_AI_COACH_TTS_ENABLED,
}): VoiceCapabilities {
  const voiceEnabled = flags.voice === "true";
  return {
    voiceEnabled,
    realtimeEnabled: voiceEnabled && flags.realtime === "true",
    recorderEnabled: voiceEnabled && flags.recorder === "true",
    ttsEnabled: voiceEnabled && flags.tts === "true",
  };
}

export function shouldShowVoiceControls(capabilities: VoiceCapabilities, realtimeCallActive: boolean) {
  return {
    showCallButton: capabilities.realtimeEnabled,
    showRecorderButton: capabilities.recorderEnabled,
    showListenButton: capabilities.ttsEnabled && shouldShowMessageTts(realtimeCallActive),
  };
}

export function shouldRequestChatSession(input: { sessionId: string; inFlight: boolean; lastLoadedSessionId: string | null; lastRequestKey: string | null; unmounted: boolean }) {
  const requestKey = `session:${input.sessionId}`;
  return Boolean(input.sessionId) && !input.unmounted && !input.inFlight && input.lastLoadedSessionId !== input.sessionId && input.lastRequestKey !== requestKey;
}

export function appendUniqueChatMessage(messages: ChatMessage[], message: ChatMessage) {
  return messages.some((item) => item.id === message.id) ? messages : [...messages, message];
}

function sessionIdHash(value: string) {
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

export type VoicePlatform = { isIOS: boolean; isSafari: boolean; isStandalonePWA: boolean };

export function detectVoicePlatform(userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent, standalone = typeof navigator !== "undefined" && Boolean((navigator as Navigator & { standalone?: boolean }).standalone)) : VoicePlatform {
  const isIOS = /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1);
  const isSafari = isIOS && /Safari/.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(userAgent);
  const isStandalonePWA = standalone || (typeof window !== "undefined" && window.matchMedia("(display-mode: standalone)").matches);
  return { isIOS, isSafari, isStandalonePWA };
}

export const realtimeMicrophoneConstraints: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: 1,
};

export function buildAiCoachShellStyle(isMobile: boolean): CSSProperties {
  return {
    position: "fixed",
    // Mobile: follow the visible area, so the keyboard never pushes the chat off the top of the screen.
    top: isMobile ? "var(--ai-chat-viewport-top, 0px)" : undefined,
    bottom: isMobile ? undefined : 20,
    insetInlineStart: isMobile ? 0 : undefined,
    insetInlineEnd: isMobile ? 0 : 20,
    zIndex: 1000,
    width: isMobile ? "100vw" : "clamp(360px, 30vw, 460px)",
    maxWidth: isMobile ? "100vw" : "calc(100vw - 40px)",
    height: isMobile ? "var(--ai-chat-viewport-height, 100dvh)" : "min(720px, calc(100dvh - 40px))",
    maxHeight: isMobile ? "none" : "calc(100dvh - 40px)",
    minHeight: 0,
    background: "#FFF6FA",
    border: "1px solid #F5D0E0",
    borderRadius: isMobile ? 0 : 24,
    overflow: "hidden",
    boxShadow: "0 18px 50px rgba(224,21,111,.15)",
    display: "flex",
    flexDirection: "column",
  };
}

export const realtimeTurnDetection = {
  type: "server_vad",
  // 0.5 (OpenAI's default) so steady room noise (fan, TV, street) is not taken as endless speech.
  threshold: 0.5,
  prefix_padding_ms: 500,
  silence_duration_ms: 900,
  create_response: false,
  // Keep the first release non-barge-in. Speaker echo must never cancel a reply.
  interrupt_response: false,
} as const;

// The ephemeral session already carries instructions, voice, audio output, tools, and tool_choice.
// This event updates only VAD, while retaining the required Realtime session discriminator.
export function buildRealtimeSessionUpdate(lang: "ar" | "en" = "ar") {
  return {
    type: "session.update" as const,
    session: {
      type: "realtime" as const,
      audio: {
        input: {
          turn_detection: realtimeTurnDetection,
          // Filters fan/street noise before it reaches the speech detector.
          noise_reduction: { type: "near_field" as const },
          // Her words come back as text: shown in the chat, and noise with no words never gets a reply.
          transcription: { model: "gpt-4o-mini-transcribe", language: lang },
        },
      },
    },
  };
}

const NOISE_TRANSCRIPTS = /^(اه|آه|اها|أه|امم+|مم+|هم+|um+|uh+|hm+|شكرا|شكرًا|شكرا للمشاهدة|شكرًا للمشاهدة|اشتركوا في القناة|ترجمة.*|موسيقى|thank you|thanks for watching|you|bye|music)$/i;

/** True when a transcript holds real words, not silence, a cough or a typical noise hallucination. */
export function isMeaningfulTranscript(raw?: string | null) {
  const text = (raw ?? "").replace(/[\s.,!?؟،…"'()\[\]{}\-_*#~]+/g, " ").trim();
  const letters = text.replace(/[^\p{L}\p{N}]/gu, "");
  if (letters.length < 2) return false;
  return !NOISE_TRANSCRIPTS.test(text);
}

type RealtimeErrorDetails = {
  type?: string;
  code?: string;
  message?: string;
  param?: string;
};

export type RealtimeErrorKind = "fatal" | "recoverable" | "tool";

const realtimeEventLabels: Record<string, string> = {
  "session.created": "session.created",
  "session.updated": "session.updated",
  "input_audio_buffer.speech_started": "speech_started",
  "input_audio_buffer.speech_stopped": "speech_stopped",
  "input_audio_buffer.committed": "committed",
  "response.created": "response.created",
  "response.output_audio.delta": "response.audio",
  "response.audio.delta": "response.audio",
  "response.output_audio.done": "response.audio.done",
  "response.audio.done": "response.audio.done",
  "response.done": "response.done",
  error: "error",
};

export function realtimeEventLabel(type?: string) {
  return realtimeEventLabels[type ?? ""] ?? type ?? "unknown";
}

export function classifyRealtimeError(error?: RealtimeErrorDetails): RealtimeErrorKind {
  const type = error?.type?.toLowerCase() ?? "";
  const code = error?.code?.toLowerCase() ?? "";
  const message = error?.message?.toLowerCase() ?? "";
  const detail = [type, code, message, error?.param].filter(Boolean).join(" ");
  if (type === "tool_error" || /^(tool|function_call)[_.:-]/.test(code) || /\b(tool|function) call\b/.test(message)) return "tool";
  if (/(response.*active|already.*active|buffer.*empty|empty.*buffer|cancel.*race|already.*cancel)/.test(detail)) return "recoverable";
  // An unsupported transcription/noise setting must not end the call: it just works without transcripts.
  if (/(transcription|noise_reduction)/.test(detail)) return "recoverable";
  return "fatal";
}

export async function unlockIOSAudio(audio: HTMLAudioElement, contextRef: { current: AudioContext | null }) {
  audio.muted = false;
  audio.volume = 1;
  if (!contextRef.current && typeof AudioContext !== "undefined") contextRef.current = new AudioContext();
  await contextRef.current?.resume().catch(() => {});
  await audio.play().catch(() => {});
}

/** Attach the Realtime remote track and attempt audible playback. No browser TTS fallback is used. */
export async function attachRealtimeRemoteAudio(audio: HTMLAudioElement, track: MediaStreamTrack, streams: readonly MediaStream[]) {
  audio.muted = false;
  audio.volume = 1;
  audio.srcObject = streams[0] ?? new MediaStream([track]);
  await audio.play();
}

type RealtimeInteractiveResult = {
  navigationTarget?: { page?: string | null; sectionId?: string | null } | null;
  data?: Array<Record<string, unknown>>;
};

export function buildCoachUiActionsForToolResult(toolName: string, value: unknown): CoachUiActionBatch | null {
  const result = value as RealtimeInteractiveResult | undefined;
  const target = result?.navigationTarget;
  const rows = Array.isArray(result?.data) ? result.data : [];
  const ids = rows.map((row) => typeof row.id === "string" ? row.id : "").filter(Boolean);
  const action = actionsFromNavigationTarget(target, {});
  if (!action) return null;

  const section = target?.sectionId;
  if (toolName === "searchTrainers" && ids.length) {
    action.actions.splice(2, 0, { type: "setTrainerFilter", trainerIds: ids }, { type: "highlightItems", itemType: "trainer", ids });
  } else if (toolName === "searchGoals" && ids.length) {
    action.actions.splice(2, 0, { type: "highlightItems", itemType: "goal", ids });
    const memberships = Array.isArray(rows[0]?.memberships) ? rows[0].memberships : [];
    const membershipIds = memberships.map((membership) => typeof (membership as Record<string, unknown>).id === "string" ? (membership as Record<string, unknown>).id as string : "").filter(Boolean);
    if (rows.length === 1 && membershipIds.length) {
      action.actions[1] = { type: "navigateToPage", page: "memberships" };
      action.actions[2] = { type: "openSection", sectionId: "memberships" };
      action.actions[action.actions.length - 1] = { type: "scrollToSection", sectionId: "memberships" };
      action.actions.splice(3, 0, { type: "setGoalFilter", goalId: ids[0] }, { type: "setMembershipResults", membershipIds }, { type: "highlightItems", itemType: "membership", ids: membershipIds });
    }
  } else if (toolName === "searchTrialClasses" && ids.length) {
    action.actions.splice(2, 0, { type: "setClassFilter", classIds: rows.map((row) => typeof row.classId === "string" ? row.classId : "").filter(Boolean), trialOnly: true }, { type: "highlightItems", itemType: "class", ids });
  } else if (toolName === "searchOffers" && ids.length) {
    const activeIds = rows.filter((row) => row.status === "active" || row.status === "available_without_expiry" || row.state === "active").map((row) => typeof row.id === "string" ? row.id : "").filter(Boolean);
    if (activeIds.length) action.actions.splice(2, 0, { type: "highlightItems", itemType: "offer", ids: activeIds });
  } else if (toolName === "getNutritionDoctor" && ids.length) {
    action.actions.splice(2, 0, { type: "highlightItems", itemType: "nutrition", ids });
  } else if ((toolName === "searchMemberships" || toolName === "searchPackages") && ids.length) {
    action.actions.splice(2, 0, { type: "setMembershipResults", membershipIds: ids }, { type: "highlightItems", itemType: "membership", ids });
  } else if (section === "shop-products" && ids.length) {
    action.actions.splice(2, 0, { type: "setProductFilters", productIds: ids }, { type: "highlightItems", itemType: "product", ids });
  }
  return action;
}

export function dispatchCoachUiActions(batch: CoachUiActionBatch): Promise<CoachUiActionResult> {
  if (typeof window === "undefined") return Promise.resolve({ requestId: "server", status: "navigation_blocked", completed: false });
  const requestId = crypto.randomUUID();
  return new Promise((resolve) => {
    const onResult = (event: Event) => {
      const detail = (event as CustomEvent<CoachUiActionResult>).detail;
      if (detail?.requestId !== requestId) return;
      window.removeEventListener(COACH_UI_ACTION_RESULT_EVENT, onResult);
      window.clearTimeout(timeout);
      resolve(detail);
    };
    // Only a safety escape hatch: navigation itself waits for the rendered section.
    const timeout = window.setTimeout(() => {
      window.removeEventListener(COACH_UI_ACTION_RESULT_EVENT, onResult);
      resolve({ requestId, status: "ui_action_failed", completed: false });
    }, 3_000);
    window.addEventListener(COACH_UI_ACTION_RESULT_EVENT, onResult);
    window.dispatchEvent(new CustomEvent(COACH_UI_ACTION_EVENT, { detail: { requestId, batch } }));
  });
}

import { inspectLocalRecording } from "@/lib/ai-coach/voice/local-recording-inspection";
export { inspectLocalRecording };
function normalizeSessionId(raw: string | null) {
  const value = raw?.trim();
  if (!value || value === "undefined" || value === "null") return "";
  return value;
}

function parseStoredVisitor(raw: string | null) {
  if (!raw) return { name: "", phone: "" };

  try {
    const parsed = JSON.parse(raw) as { name?: string; phone?: string };
    return {
      name: parsed.name?.trim() ?? "",
      phone: parsed.phone?.trim() ?? "",
    };
  } catch {
    return { name: "", phone: "" };
  }
}

export default function LiveChatWidget() {
  const { lang } = useLang();
  const t = (ar: string, en: string) => (lang === "ar" ? ar : en);
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [quickActions, setQuickActions] = useState<QuickAction[]>([]);
  const [input, setInput] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(false);
  const [status, setStatus] = useState<"open" | "live" | "resolved">("open");
  const [recommendedMembership, setRecommendedMembership] =
    useState<ChatSessionPayload["recommendedMembership"]>(null);
  const [error, setError] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const [gymPhone, setGymPhone] = useState("");
  // Capabilities are intentionally independent from /api/chat/session payloads.
  const [sessionCapabilities] = useState<VoiceCapabilities>(() => getVoiceCapabilities());
  const { voiceEnabled, realtimeEnabled, recorderEnabled, ttsEnabled } = sessionCapabilities;
  const [realtimeState, setRealtimeState] = useState<"idle" | "connecting" | "initializing" | "listening" | "thinking" | "assistant_speaking" | "error">("idle");
  const realtimeStatusLabel = realtimeState === "connecting" || realtimeState === "initializing"
    ? t("جاري تهيئة المكالمة…", "Initializing call…")
    : realtimeState === "thinking"
      ? t("بفهم سؤالك…", "Understanding…")
      : realtimeState === "assistant_speaking"
        ? t("برد عليك…", "Responding…")
        : realtimeState === "error"
          ? t("تعذر إعداد المكالمة.", "Call setup failed.")
          : t("بسمعك…", "Listening…");
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [ttsAutoplayBlocked, setTtsAutoplayBlocked] = useState(false);
  const [manualVoiceFallback, setManualVoiceFallback] = useState(false);
  const [voiceDebug, setVoiceDebug] = useState({ platform: "", pcState: "new", iceState: "new", dataChannelState: "closed", trackState: "none", trackMuted: false, remoteTrackReceived: false, remoteStreamTracksCount: 0, audioPaused: true, playResult: "", audioEvents: "", lastRealtimeEvent: "", lastErrorCode: "", lastErrorType: "" });
  const realtimeVoice = "marin" as const;
  const [voiceDebugEnabled, setVoiceDebugEnabled] = useState(() => process.env.NEXT_PUBLIC_AI_COACH_VOICE_DEBUG_ENABLED === "true");
  useEffect(() => { if (isClientVoiceDebugEnabled()) setVoiceDebugEnabled(true); }, []);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const cancelledRecordingRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeTtsMessageIdRef = useRef<string | null>(null);
  const messagesAreaRef = useRef<HTMLDivElement | null>(null);
  const messageEndRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const loadingRef = useRef(false);
  const [unreadSupport, setUnreadSupport] = useState(0);
  const retryAudioRef = useRef<{ blob: Blob; durationMs: number } | null>(null);
  const realtimePeerRef = useRef<RTCPeerConnection | null>(null);
  const activePeerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const realtimeStreamRef = useRef<MediaStream | null>(null);
  const realtimeAudioRef = useRef<HTMLAudioElement | null>(null);
  const realtimeChannelRef = useRef<RTCDataChannel | null>(null);
  const activeDataChannelRef = useRef<RTCDataChannel | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const speechStartedRef = useRef(false);
  const speechStartedAtRef = useRef(0);
  const realtimeResponseActiveRef = useRef(false);
  const responseHadToolCallRef = useRef(false);
  const vadFallbackTimerRef = useRef<number | null>(null);
  const turnEndTimerRef = useRef<number | null>(null);
  const pendingTurnRef = useRef(false);
  const pendingTurnTimerRef = useRef<number | null>(null);
  const transcriptionOffRef = useRef(false);
  const assistantAudioCooldownTimerRef = useRef<number | null>(null);
  const remoteAudioPlayAttemptRef = useRef(false);
  const realtimeEventSequenceRef = useRef<string[]>([]);
  const realtimeSessionReadyRef = useRef(false);
  const realtimeSessionUpdateSentRef = useRef(false);
  const realtimeVoiceSessionIdRef = useRef<string | null>(null);
  const realtimeHeartbeatTimerRef = useRef<number | null>(null);
  const sessionLimitTimerRef = useRef<number | null>(null);
  // These guards intentionally live in refs: React rerenders and StrictMode must not
  // turn one explicit click into more than one billed Realtime session.
  const connectionAttemptInFlightRef = useRef(false);
  const realtimeSessionRequestInFlightRef = useRef(false);
  const initialSessionLoadedRef = useRef(false);
  const sessionRequestInFlightRef = useRef(false);
  const lastSessionRequestKeyRef = useRef<string | null>(null);
  const lastLoadedSessionIdRef = useRef<string | null>(null);
  const componentUnmountedRef = useRef(false);
  const sessionAbortControllerRef = useRef<AbortController | null>(null);
  const newSessionRequestSequenceRef = useRef(0);
  const explicitUserConnectRef = useRef(false);
  const reconnectAttemptCount = useRef(0);
  const lastConnectionAttemptAt = useRef(0);
  const responseHasOutputRef = useRef(false);
  const assistantAudioStartedRef = useRef(false);
  const pendingUiActionsRef = useRef<CoachUiActionBatch | null>(null);
  const navigationPerformedRef = useRef(false);
  const sessionStartedAtRef = useRef(0);
  const voiceDiagnosticsRef = useRef({ pageMountCount: 0, sessionRequestCount: 0, peerConnectionCount: 0, responseCreateCount: 0, toolCallCount: 0, reconnectCount: 0, ttsRequestCount: 0, cleanupCount: 0 });
  const sessionDiagnosticsRef = useRef({ componentMountCount: 0, sessionFetchCount: 0, sessionFetchReason: "", sessionIdHash: "" });
  // Zero means "not enabled". The quota plan can set this public local-development
  // value later without changing the connection lifecycle.
  const maxSessionSeconds = Math.max(0, Number(process.env.NEXT_PUBLIC_AI_COACH_MAX_SESSION_SECONDS ?? 300) || 300);
  const warningBeforeEndSeconds = Math.min(Math.max(0, Number(process.env.NEXT_PUBLIC_AI_COACH_WARNING_BEFORE_END_SECONDS ?? 30) || 30), maxSessionSeconds);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [endReason, setEndReason] = useState<"user_ended" | "failed" | "limit_reached" | null>(null);
  const messageRequestInFlightRef = useRef<string | null>(null);
  const recentMessageFingerprintRef = useRef<{ fingerprint: string; at: number } | null>(null);

  const recordVoiceDiagnostic = (key: keyof typeof voiceDiagnosticsRef.current) => {
    voiceDiagnosticsRef.current[key] += 1;
    // Deliberately counters only: never log SDP, audio, transcript, keys, or PII.
    logClientVoiceDebug(voiceDebugEnabled, "info", "[AI_COACH_REALTIME_COUNTERS]", { ...voiceDiagnosticsRef.current });
  };

  useEffect(() => {
    recordVoiceDiagnostic("pageMountCount");
    componentUnmountedRef.current = false;
    sessionDiagnosticsRef.current.componentMountCount += 1;
    return () => {
      componentUnmountedRef.current = true;
      sessionAbortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  useEffect(() => {
    if (!open || !isMobile) return;
    document.body.classList.add("fitzone-ai-coach-mobile-open");
    const viewport = window.visualViewport;
    const updateViewportHeight = () => {
      const root = document.documentElement.style;
      root.setProperty("--ai-chat-viewport-height", `${Math.round(viewport?.height ?? window.innerHeight)}px`);
      root.setProperty("--ai-chat-viewport-top", `${Math.max(0, Math.round(viewport?.offsetTop ?? 0))}px`);
    };
    updateViewportHeight();
    viewport?.addEventListener("resize", updateViewportHeight);
    viewport?.addEventListener("scroll", updateViewportHeight);
    return () => {
      document.body.classList.remove("fitzone-ai-coach-mobile-open");
      document.documentElement.style.removeProperty("--ai-chat-viewport-height");
      document.documentElement.style.removeProperty("--ai-chat-viewport-top");
      viewport?.removeEventListener("resize", updateViewportHeight);
      viewport?.removeEventListener("scroll", updateViewportHeight);
    };
  }, [open, isMobile]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) return;
      const track = realtimeStreamRef.current?.getAudioTracks()[0];
      const peer = realtimePeerRef.current;
      const channel = realtimeChannelRef.current;
      if (track && (track.readyState === "ended" || peer?.connectionState === "failed" || channel?.readyState === "closed")) {
        endRealtime();
        setError(t("انتهت المكالمة أثناء وجود التطبيق بالخلفية. ابدئي مكالمة جديدة.", "The call ended while the app was in the background. Start a new call."));
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [lang]);

  useEffect(() => {
    fetch("/api/site-content?sections=contact", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { contact?: { phone?: string } }) => {
        if (d.contact?.phone) setGymPhone(d.contact.phone.trim());
      })
      .catch(() => {});
  }, []);

  const clearStoredSession = () => {
    if (typeof window === "undefined") return;
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(VISITOR_KEY);
  };

  const saveVisitorIdentity = (visitorName: string, visitorPhone: string) => {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(
      VISITOR_KEY,
      JSON.stringify({
        name: visitorName.trim(),
        phone: visitorPhone.trim(),
      }),
    );
  };

  const applyPayload = (data: ChatSessionPayload) => {
    setSessionId(data.id);
    setMessages(Array.isArray(data.messages) ? data.messages : []);
    setQuickActions(Array.isArray(data.quickActions) ? data.quickActions : []);
    setRecommendedMembership(data.recommendedMembership ?? null);
    setStatus(data.status ?? "open");
    setError(data.error ?? "");

    if (data.status === "resolved") {
      clearStoredSession();
      setSessionId("");
    } else if (typeof window !== "undefined" && data.id) {
      window.sessionStorage.setItem(STORAGE_KEY, data.id);
    }
  };

  const createFreshSession = async () => {
    const requestKey = `new:${++newSessionRequestSequenceRef.current}`;
    if (sessionRequestInFlightRef.current) return "";
    const controller = new AbortController();
    sessionAbortControllerRef.current?.abort();
    sessionAbortControllerRef.current = controller;
    const canUpdateState = () => !componentUnmountedRef.current && !controller.signal.aborted;
    sessionRequestInFlightRef.current = true;
    lastSessionRequestKeyRef.current = requestKey;
    sessionDiagnosticsRef.current.sessionFetchCount += 1;
    sessionDiagnosticsRef.current.sessionFetchReason = "new_chat";
    sessionDiagnosticsRef.current.sessionIdHash = "";
    logClientVoiceDebug(voiceDebugEnabled, "info", "[AI_COACH_SESSION_FETCH]", { ...sessionDiagnosticsRef.current });
    if (!canUpdateState()) return "";
    clearStoredSession();
    setMessages([]);
    setQuickActions([]);
    setRecommendedMembership(null);
    setStatus("open");
    setInput("");
    setError("");

    try {
      const res = await fetch("/api/chat/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as ChatSessionPayload;

      if (!res.ok || !data?.id) {
        if (!canUpdateState()) return "";
        setError(data.error ?? t("تعذر بدء المحادثة الآن. حاول مرة أخرى بعد قليل.", "Unable to start the conversation right now. Please try again shortly."));
        return "";
      }

      if (canUpdateState()) applyPayload(data);
      lastLoadedSessionIdRef.current = data.id;
      if (name.trim() || phone.trim()) saveVisitorIdentity(name, phone);
      return data.id;
    } catch {
      if (canUpdateState()) setError(t("تعذر بدء المحادثة الآن.", "Unable to start the conversation right now."));
      return "";
    } finally {
      if (sessionAbortControllerRef.current === controller) sessionAbortControllerRef.current = null;
      sessionRequestInFlightRef.current = false;
    }
  };

  const loadPresence = async () => {
    const res = await fetch("/api/chat/presence", { cache: "no-store" });
    const data = await res.json().catch(() => ({ online: false }));
    setOnline(Boolean(data.online));
  };

  const loadSession = async (id: string, reason: "initial" | "invalid_session" = "initial") => {
    const validId = normalizeSessionId(id);
    if (!shouldRequestChatSession({ sessionId: validId, inFlight: sessionRequestInFlightRef.current, lastLoadedSessionId: lastLoadedSessionIdRef.current, lastRequestKey: lastSessionRequestKeyRef.current, unmounted: componentUnmountedRef.current })) return;

    const controller = new AbortController();
    sessionAbortControllerRef.current?.abort();
    sessionAbortControllerRef.current = controller;
    sessionRequestInFlightRef.current = true;
    lastSessionRequestKeyRef.current = `session:${validId}`;
    sessionDiagnosticsRef.current.sessionFetchCount += 1;
    sessionDiagnosticsRef.current.sessionFetchReason = reason;
    sessionDiagnosticsRef.current.sessionIdHash = sessionIdHash(validId);
    logClientVoiceDebug(voiceDebugEnabled, "info", "[AI_COACH_SESSION_FETCH]", { ...sessionDiagnosticsRef.current });

    try {
      const res = await fetch(`/api/chat/session?sessionId=${encodeURIComponent(validId)}&lang=${lang}`, { cache: "no-store", signal: controller.signal });
      const data = (await res.json().catch(() => ({}))) as ChatSessionPayload;
      if (componentUnmountedRef.current || controller.signal.aborted) return;
      if (!res.ok || !data?.id) {
        // Only a documented invalid/missing session clears local identity. No automatic retry.
        // 403: the stored chat belongs to another visitor (e.g. after logging in or out), so start over.
        if (res.status === 403 || res.status === 404 || res.status === 410) {
          clearStoredSession();
          lastSessionRequestKeyRef.current = null;
          if (res.status === 403) {
            setSessionId("");
            setError("");
            return;
          }
        }
        if (open) setError(data.error ?? t("تعذر تحميل المحادثة الحالية.", "Unable to load the current conversation."));
        return;
      }
      lastLoadedSessionIdRef.current = validId;
      applyPayload(data);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError") && !componentUnmountedRef.current) {
        if (open) setError(t("تعذر تحميل المحادثة الحالية.", "Unable to load the current conversation."));
      }
    } finally {
      if (sessionAbortControllerRef.current === controller) sessionAbortControllerRef.current = null;
      sessionRequestInFlightRef.current = false;
    }
  };

  const ensureSession = async () => {
    const currentIdentity = {
      name: name.trim(),
      phone: phone.trim(),
    };

    const storedId = normalizeSessionId(
      typeof window !== "undefined" ? window.sessionStorage.getItem(STORAGE_KEY) : null,
    );
    const storedVisitor = parseStoredVisitor(
      typeof window !== "undefined" ? window.sessionStorage.getItem(VISITOR_KEY) : null,
    );

    if (storedId) {
      const visitorChanged =
        (currentIdentity.name && storedVisitor.name && currentIdentity.name !== storedVisitor.name) ||
        (currentIdentity.phone && storedVisitor.phone && currentIdentity.phone !== storedVisitor.phone);

      if (visitorChanged) return createFreshSession();
      if (!sessionId) {
        await loadSession(storedId);
        // The stored chat was not ours any more and has been cleared: open a new one.
        if (typeof window !== "undefined" && !window.sessionStorage.getItem(STORAGE_KEY)) return createFreshSession();
      }
      return storedId;
    }

    if (sessionId) return sessionId;
    return createFreshSession();
  };

  useEffect(() => {
    if (initialSessionLoadedRef.current) return;
    initialSessionLoadedRef.current = true;
    loadPresence().catch(() => {});

    const storedId = normalizeSessionId(
      typeof window !== "undefined" ? window.sessionStorage.getItem(STORAGE_KEY) : null,
    );
    const storedVisitor = parseStoredVisitor(
      typeof window !== "undefined" ? window.sessionStorage.getItem(VISITOR_KEY) : null,
    );

    if (storedVisitor.name) setName(storedVisitor.name);
    if (storedVisitor.phone) setPhone(storedVisitor.phone);
    if (storedId) void loadSession(storedId);
  // Initial load is deliberate: opening/closing, language, messages, and loading state must not reload a session.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const latest = messages[messages.length - 1];
    if (latest?.metadata?.closeSession) {
      clearStoredSession();
      setSessionId("");
      setStatus("resolved");
    }
  }, [messages]);
  useEffect(() => {
    const latest = messages[messages.length - 1];
    const action = latest?.metadata?.structured?.actions?.[0];
    if (latest?.metadata?.structured?.intent === "site_navigation" && action) openSafePage(action.url);
  }, [messages]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { loadingRef.current = loading; }, [loading]);
  useEffect(() => { if (open) setUnreadSupport(0); }, [open]);

  // Replies from the support team: check for new messages while the chat is open
  // (and, more slowly, while it is closed during a live chat) so they show up without the customer typing.
  useEffect(() => {
    if (!sessionId || status === "resolved") return;
    if (!open && status !== "live") return;
    let stopped = false;
    let timer = 0;
    const delay = open ? 4000 : 15000;
    const tick = async () => {
      if (stopped) return;
      if (!document.hidden && !loadingRef.current) {
        try {
          const res = await fetch(`/api/chat/session?sessionId=${encodeURIComponent(sessionId)}&lang=${lang}`, { cache: "no-store" });
          const data = res.ok ? ((await res.json().catch(() => null)) as ChatSessionPayload | null) : null;
          if (!stopped && !loadingRef.current && data?.id === sessionId && Array.isArray(data.messages)) {
            const prev = messagesRef.current;
            const next = data.messages;
            const changed = prev.length !== next.length || prev[prev.length - 1]?.id !== next[next.length - 1]?.id;
            if (changed) {
              if (!open) {
                const known = new Set(prev.map((m) => m.id));
                const fresh = next.filter((m) => !known.has(m.id) && (m.senderType === "admin" || m.senderType === "staff")).length;
                if (fresh) setUnreadSupport((n) => n + fresh);
              }
              setMessages(next);
            }
            if (data.status && data.status !== status) {
              if (data.status === "resolved") applyPayload(data);
              else setStatus(data.status);
            }
          }
        } catch {
          // Network hiccup: try again on the next tick.
        }
      }
      if (!stopped) timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, delay);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId, status, lang]);

  // Scroll only the messages box: scrollIntoView also moves the page behind it on phones.
  useEffect(() => {
    const area = messagesAreaRef.current;
    if (area) area.scrollTo({ top: area.scrollHeight, behavior: "smooth" });
  }, [messages, transcribing, error, realtimeState]);

  const openSafePage = (url: CoachAction["url"]) => {
    const page = findCoachPageByRoute(url);
    if (page?.spaPage && window.location.pathname === "/") {
      window.dispatchEvent(new CustomEvent("fitzone:ai-coach-navigate", { detail: { type: "navigate", page: page.spaPage, anchor: page.sectionId } }));
      return;
    }
    // Only independent app routes are assigned directly.
    window.location.assign(url);
  };

  const openCoachPage = (pageId: "store") => {
    const page = findCoachPageById(pageId);
    if (page) openSafePage(page.route);
  };

  useEffect(() => {
    const action = messages[messages.length - 1]?.metadata?.action;
    if (action?.type === "navigate") openCoachPage(action.pageId);
  }, [messages]);

  const sendMessage = async (preset?: string, source: "typed" | "stt" = "typed") => {
    const content = (preset ?? input).trim();
    if (!content || (source === "stt" && realtimeState !== "idle")) return null;
    const fingerprint = messageFingerprint(content);
    const recent = recentMessageFingerprintRef.current;
    if (!canSubmitMessage({ fingerprint, inFlightFingerprint: messageRequestInFlightRef.current, recent, now: Date.now() })) return null;
    messageRequestInFlightRef.current = fingerprint;
    recentMessageFingerprintRef.current = { fingerprint, at: Date.now() };

    setLoading(true);
    setError("");

    try {
      const id = await ensureSession();
      if (!id) return null;

      if (name.trim() || phone.trim()) saveVisitorIdentity(name, phone);

      const res = await fetch("/api/chat/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: id,
          content,
          visitorName: name,
          visitorPhone: phone,
          lang,
          inputMode: source,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as ChatSessionPayload;
      if (!res.ok) {
        setError(data.error ?? t("تعذر إرسال الرسالة الآن.", "Unable to send the message right now."));
        return null;
      }

      applyPayload(data);
      setInput("");
      if (shouldAutoPlayMessageTts(source, realtimeState !== "idle")) {
        const reply = [...(data.messages ?? [])].reverse().find((message) => message.senderType === "bot" && message.content.trim());
        if (reply) void playMessage(reply.id, true);
      }
      return data;
    } finally {
      messageRequestInFlightRef.current = null;
      setLoading(false);
    }
  };

  const clearRealtimeTimers = () => {
    if (vadFallbackTimerRef.current) window.clearTimeout(vadFallbackTimerRef.current);
    vadFallbackTimerRef.current = null;
    if (realtimeHeartbeatTimerRef.current) window.clearInterval(realtimeHeartbeatTimerRef.current);
    realtimeHeartbeatTimerRef.current = null;
    if (sessionLimitTimerRef.current) window.clearInterval(sessionLimitTimerRef.current);
    sessionLimitTimerRef.current = null;
  };
  const endRealtime = (reason: "user_ended" | "failed" | "limit_reached" = "user_ended") => {
    if (turnEndTimerRef.current) { window.clearTimeout(turnEndTimerRef.current); turnEndTimerRef.current = null; }
    if (pendingTurnTimerRef.current) { window.clearTimeout(pendingTurnTimerRef.current); pendingTurnTimerRef.current = null; }
    pendingTurnRef.current = false;
    const peer = activePeerConnectionRef.current ?? realtimePeerRef.current;
    if (!peer && !realtimeStreamRef.current && !realtimeChannelRef.current && !realtimeVoiceSessionIdRef.current) return;
    recordVoiceDiagnostic("cleanupCount");
    explicitUserConnectRef.current = false;
    connectionAttemptInFlightRef.current = false;
    realtimeSessionRequestInFlightRef.current = false;
    pendingUiActionsRef.current = null;
    navigationPerformedRef.current = false;
    responseHasOutputRef.current = false;
    assistantAudioStartedRef.current = false;
    setEndReason(reason);
    const activeVoiceSessionId = realtimeVoiceSessionIdRef.current;
    const activeChatSessionId = sessionId;
    if (activeVoiceSessionId && activeChatSessionId) {
      void fetch("/api/chat/voice/realtime/finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: activeChatSessionId, voiceSessionId: activeVoiceSessionId, reason }),
        keepalive: true,
      }).catch(() => {});
    }
    realtimeVoiceSessionIdRef.current = null;
    clearRealtimeTimers();
    peer?.close(); realtimePeerRef.current = null; activePeerConnectionRef.current = null;
    realtimeStreamRef.current?.getTracks().forEach((track) => track.stop()); realtimeStreamRef.current = null;
    realtimeChannelRef.current = null; activeDataChannelRef.current = null;
    realtimeAudioRef.current?.pause(); if (realtimeAudioRef.current) realtimeAudioRef.current.srcObject = null;
    speechStartedRef.current = false;
    speechStartedAtRef.current = 0;
    realtimeResponseActiveRef.current = false;
    responseHadToolCallRef.current = false;
    if (assistantAudioCooldownTimerRef.current) {
      window.clearTimeout(assistantAudioCooldownTimerRef.current);
      assistantAudioCooldownTimerRef.current = null;
    }
    realtimeEventSequenceRef.current = [];
    realtimeSessionReadyRef.current = false;
    realtimeSessionUpdateSentRef.current = false;
    remoteAudioPlayAttemptRef.current = false;
    setManualVoiceFallback(false);
    setRemainingSeconds(null);
    setRealtimeState("idle");
  };
  useEffect(() => () => { audioRef.current?.pause(); streamRef.current?.getTracks().forEach((track) => track.stop()); endRealtime(); }, []);
  useEffect(() => { if (!recording) return; const timer = window.setInterval(() => setRecordingSeconds((value) => value + 1), 1000); return () => window.clearInterval(timer); }, [recording]);
  const stopPlayback = () => { audioRef.current?.pause(); audioRef.current = null; activeTtsMessageIdRef.current = null; };
  const stopRecording = () => stopMediaRecorder(recorderRef.current);
  const cancelRecording = () => { cancelledRecordingRef.current = true; chunksRef.current = []; stopRecording(); };
  const startRecording = async () => {
    if (!recorderEnabled || recording || transcribing || realtimeState !== "idle" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setError(t("مش قادرين نستخدم التسجيل دلوقتي. اقفلي المكالمة الصوتية أو استني الطلب الحالي يخلص.", "Recording is unavailable while another voice request is active.")); return; }
    try {
      stopPlayback(); const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); streamRef.current = stream; chunksRef.current = []; cancelledRecordingRef.current = false;
      const selectedRecorderMime = selectSupportedRecorderMime((mime) => MediaRecorder.isTypeSupported(mime)); const recorder = selectedRecorderMime ? new MediaRecorder(stream, { mimeType: selectedRecorderMime }) : new MediaRecorder(stream); recorderRef.current = recorder; startedAtRef.current = Date.now(); setRecordingSeconds(0); setRecording(true);
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
      const recordingStoppedAt = Date.now();
        setRecording(false); stream.getTracks().forEach((track) => track.stop()); streamRef.current = null;
        if (cancelledRecordingRef.current) { cancelledRecordingRef.current = false; chunksRef.current = []; return; }
        const chunks = chunksRef.current; chunksRef.current = [];
        const audio = buildFinalRecording(chunks, recorder.mimeType || selectedRecorderMime || "audio/webm");
        const local = await inspectLocalRecording(audio);
        if (voiceDebugEnabled) {
          const header = new Uint8Array(await audio.slice(0, 12).arrayBuffer());
          const firstBytesSignature = Array.from(header).map((byte) => byte.toString(16).padStart(2, "0")).join("");
          logClientVoiceDebug(true, "info", "[VOICE_RECORDER]", { selectedRecorderMime: selectedRecorderMime || null, recorderMimeAfterCreation: recorder.mimeType || null, chunksCount: chunks.length, individualChunkSizes: chunks.map((chunk) => chunk.size), finalBlobSize: audio.size, finalBlobMime: audio.type, firstBytesSignature, ...local });
        }
        const bytes = new Uint8Array(await audio.slice(0, 16).arrayBuffer());
        const header = String.fromCharCode(...bytes);
        const validContainer =
          (bytes[0] === 0x1a && bytes[1] === 0x45 &&
           bytes[2] === 0xdf && bytes[3] === 0xa3) ||
          header.startsWith("RIFF") ||
          header.startsWith("OggS") ||
          header.includes("ftyp");
        const durationMs = resolveRecordedDurationMs(local.localAudioDuration, recordingStartedAt, recordingStoppedAt);
        if (!audio.size || !validContainer || durationMs < 250) {
          setError(t("التسجيل اتعمل لكن صيغة الصوت مش متوافقة مع المتصفح. جربي تاني أو استخدمي المحادثة الصوتية المباشرة.", "Recording format is not compatible with this browser. Try again or use live voice."));
          return;
        }
        await transcribeAudio(audio, durationMs);
      };
      const recordingStartedAt = Date.now();
      recorder.start();
    } catch { setError(t("مش قادرين نستخدم الميكروفون. فعّلي الإذن من إعدادات المتصفح وجربي تاني.", "Enable microphone permission and try again.")); }
  };
  const transcribeAudio = async (audio: Blob, durationMs: number) => { setTranscribing(true); setError(""); try { if (realtimeState !== "idle") return; const id = await ensureSession(); if (!id) return; const form = new FormData(); form.set("sessionId", id); form.set("audio", audio, `voice.${audio.type.includes("ogg") ? "ogg" : audio.type.includes("mp4") ? "m4a" : "webm"}`); form.set("durationMs", String(durationMs)); form.set("localeHint", lang); const response = await fetch("/api/chat/voice/transcribe", { method: "POST", body: form }); const data = await response.json(); if (!response.ok) { retryAudioRef.current = data.errorCode === "STT_NETWORK_ERROR" || data.errorCode === "STT_TIMEOUT" ? { blob: audio, durationMs } : null; setError(data.error ?? t("معرفتش أفهم التسجيل المرة دي. تقدري تعيدي التسجيل أو تكتبي سؤالك.", "Unable to transcribe recording.")); return; } retryAudioRef.current = null; const transcript = typeof data.normalizedTranscript === "string" ? data.normalizedTranscript.trim() : ""; if (!transcript) { setError(t("الصوت اتسجل، بس الكلام مش واضح. جربي تاني.", "The recording was unclear. Please try again.")); return; } setInput(transcript); await sendMessage(transcript, "stt"); } finally { setTranscribing(false); } };
  const retryTranscription = () => { const retry = retryAudioRef.current; if (retry) transcribeAudio(retry.blob, retry.durationMs); };
  const playMessage = async (messageId: string, automatic = false) => { if (!ttsEnabled || realtimeState !== "idle") { if (!automatic && realtimeState !== "idle") setError(t("الصوت المباشر شغال دلوقتي.", "Live voice is active.")); return; } try { if (audioRef.current && shouldReuseTtsAudio(activeTtsMessageIdRef.current, messageId)) { await audioRef.current.play(); setTtsAutoplayBlocked(false); return; } stopPlayback(); setTtsAutoplayBlocked(false); const id = await ensureSession(); if (!id) return; recordVoiceDiagnostic("ttsRequestCount"); const response = await fetch("/api/chat/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: id, messageId }) }); const contentType = response.headers.get("content-type") ?? ""; const source = response.headers.get("x-ai-coach-audio-source") ?? "unknown"; if (voiceDebugEnabled) console.info("[AI_COACH_LISTEN]", { source, contentType, status: response.status }); if (!response.ok || !contentType.startsWith("audio/")) throw new Error("OPENAI_TTS_UNAVAILABLE"); const audio = new Audio(URL.createObjectURL(await response.blob())); audio.muted = false; audio.volume = 1; audioRef.current = audio; activeTtsMessageIdRef.current = messageId; audio.onended = () => { URL.revokeObjectURL(audio.src); activeTtsMessageIdRef.current = null; }; try { await audio.play(); } catch { if (automatic) { setTtsAutoplayBlocked(true); setError(t("الرد وصل، لكن تعذر تشغيل الصوت.", "The reply arrived, but audio could not play.")); return; } throw new Error("AUDIO_PLAY_BLOCKED"); } if (voiceDebugEnabled) console.info("[AI_COACH_LISTEN]", { source, play: "success" }); } catch (error) { if (voiceDebugEnabled) console.info("[AI_COACH_LISTEN]", { source: "openai-tts", play: "failed", name: error instanceof Error ? error.name : "unknown" }); setError(t("الرد وصل، لكن تعذر تشغيل الصوت.", "The reply arrived, but audio could not play.")); } };
  const startRealtime = async () => {
    if (!canStartRealtimeConnection({ enabled: realtimeEnabled, state: realtimeState, connectionInFlight: connectionAttemptInFlightRef.current, sessionRequestInFlight: realtimeSessionRequestInFlightRef.current, hasPeer: Boolean(activePeerConnectionRef.current), hasDataChannel: Boolean(activeDataChannelRef.current), supported: Boolean(window.RTCPeerConnection && navigator.mediaDevices?.getUserMedia) })) { const browserSupported = Boolean(window.RTCPeerConnection && navigator.mediaDevices?.getUserMedia); setError(!browserSupported ? `${t("المتصفح ده مش بيسمح بالمكالمة الصوتية. افتحي الموقع من Safari أو Chrome مباشرة وجربي تاني.", "This browser does not allow live voice. Open the site in Safari or Chrome and try again.")} (B${window.RTCPeerConnection ? "" : "-rtc"}${navigator.mediaDevices ? "" : "-md"}${navigator.mediaDevices && !navigator.mediaDevices.getUserMedia ? "-gum" : ""}${window.isSecureContext ? "" : "-ns"}${window.self !== window.top ? "-if" : ""})` : realtimeState === "connecting" || realtimeState === "initializing" ? t("المكالمة بتتوصل دلوقتي، استني ثواني.", "The call is connecting, please wait.") : `${t("المحادثة المباشرة مش متاحة دلوقتي، تقدري تستخدمي التسجيل أو الكتابة.", "Live voice is unavailable. Use recording or text.")} (${[!realtimeEnabled && "E", realtimeState !== "idle" && realtimeState !== "error" && `S-${realtimeState}`, connectionAttemptInFlightRef.current && "C", realtimeSessionRequestInFlightRef.current && "R", activePeerConnectionRef.current && "P", activeDataChannelRef.current && "D"].filter(Boolean).join("") || "X"})`); return; }
    explicitUserConnectRef.current = true;
    connectionAttemptInFlightRef.current = true;
    lastConnectionAttemptAt.current = Date.now();
    setRealtimeState("connecting"); setError(""); stopPlayback(); stopRecording();
    const platform = detectVoicePlatform();
    const remoteAudio = realtimeAudioRef.current;
    if (!remoteAudio) { endRealtime("failed"); setRealtimeState("error"); setError(t("تعذر إعداد صوت المكالمة. ابدئي مكالمة جديدة.", "Unable to prepare call audio. Start a new call.")); return; }
    // Must happen before the first await so iOS Safari keeps the user gesture.
    void unlockIOSAudio(remoteAudio, audioContextRef);
    const peer = new RTCPeerConnection(); realtimePeerRef.current = peer; activePeerConnectionRef.current = peer; recordVoiceDiagnostic("peerConnectionCount");
    remoteAudioPlayAttemptRef.current = false;
    const microphonePromise = navigator.mediaDevices.getUserMedia({ audio: realtimeMicrophoneConstraints }).then((stream) => {
      if (realtimePeerRef.current !== peer || !explicitUserConnectRef.current) { stream.getTracks().forEach((track) => track.stop()); throw new Error("CONNECTION_CANCELLED"); }
      realtimeStreamRef.current = stream;
      return stream;
    });
    const setDebug = (values: Partial<typeof voiceDebug>) => voiceDebugEnabled && setVoiceDebug((current) => ({ ...current, ...values }));
    realtimeEventSequenceRef.current = [];
    realtimeSessionReadyRef.current = false;
    realtimeSessionUpdateSentRef.current = false;
    transcriptionOffRef.current = false; pendingTurnRef.current = false;
    setDebug({ lastRealtimeEvent: "", lastErrorCode: "", lastErrorType: "" });
    setDebug({ platform: `${platform.isIOS ? "iOS" : "other"}${platform.isSafari ? " Safari" : ""}${platform.isStandalonePWA ? " PWA" : ""}`, pcState: peer.connectionState, iceState: peer.iceConnectionState });
    try {
      const id = await ensureSession(); if (!id) throw new Error();
      if (!explicitUserConnectRef.current || realtimeSessionRequestInFlightRef.current) throw new Error("CONNECTION_CANCELLED");
      realtimeSessionRequestInFlightRef.current = true; recordVoiceDiagnostic("sessionRequestCount");
      const tokenResponse = await fetch("/api/chat/voice/realtime/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: id, lang, voice: realtimeVoice }) });
      realtimeSessionRequestInFlightRef.current = false;
      const tokenData = await tokenResponse.json().catch(() => ({})) as { clientSecret?: string; voiceSessionId?: string; errorCode?: string };
      if (!tokenResponse.ok || !tokenData.clientSecret) throw new Error(tokenData.errorCode || `REALTIME_SESSION_HTTP_${tokenResponse.status}`);
      realtimeVoiceSessionIdRef.current = typeof tokenData.voiceSessionId === "string" ? tokenData.voiceSessionId : null;
      const stream = await microphonePromise; realtimeStreamRef.current = stream;
      const microphoneTrack = stream.getAudioTracks()[0];
      if (!microphoneTrack) throw new Error("VOICE_MICROPHONE_TRACK_MISSING");
      microphoneTrack.enabled = false;
      if (voiceDebugEnabled) console.info("[AI_COACH_REALTIME_MIC]", { readyState: microphoneTrack.readyState, enabled: microphoneTrack.enabled, muted: microphoneTrack.muted, ...microphoneTrack.getSettings() });
      setDebug({ trackState: microphoneTrack.readyState, trackMuted: microphoneTrack.muted });
      const playRemoteAudio = () => {
        remoteAudioPlayAttemptRef.current = true;
        remoteAudio.muted = false;
        remoteAudio.volume = 1;
        return remoteAudio.play().then(() => { setAutoplayBlocked(false); if (voiceDebugEnabled) console.info("[AI_COACH_VOICE] audio_played"); }).catch((error) => { remoteAudioPlayAttemptRef.current = false; setAutoplayBlocked(true); setError(t("تعذر تشغيل صوت المساعد. اضغطي لتشغيله مرة أخرى.", "Assistant audio could not play. Tap to try again.")); if (voiceDebugEnabled) console.info("[AI_COACH_VOICE] audio_play_blocked", { name: error instanceof Error ? error.name : "unknown" }); });
      };
      peer.ontrack = (event) => { const remoteStream = event.streams[0] ?? new MediaStream([event.track]); remoteAudio.srcObject = remoteStream; remoteAudio.muted = false; remoteAudio.volume = 1; setDebug({ remoteTrackReceived: event.track.kind === "audio", trackState: event.track.readyState, remoteStreamTracksCount: remoteStream.getAudioTracks().length, audioPaused: remoteAudio.paused }); void playRemoteAudio(); if (realtimeSessionReadyRef.current) setRealtimeState("assistant_speaking"); };
      peer.onconnectionstatechange = () => { setDebug({ pcState: peer.connectionState }); if (["failed", "disconnected"].includes(peer.connectionState)) { endRealtime("failed"); setError(t("انتهت المكالمة الصوتية. اضغطي اتصال لو حابة تبدأي من جديد.", "The call ended. Tap connect to start again.")); } };
      peer.oniceconnectionstatechange = () => setDebug({ iceState: peer.iceConnectionState });
      peer.addTrack(microphoneTrack, stream);
      const channel = peer.createDataChannel("oai-events");
      realtimeChannelRef.current = channel; activeDataChannelRef.current = channel;
      // A finished turn is answered only once her words are known: noise with no words gets no reply.
      const answerTurn = () => {
        if (pendingTurnTimerRef.current) { window.clearTimeout(pendingTurnTimerRef.current); pendingTurnTimerRef.current = null; }
        pendingTurnRef.current = false;
        if (channel.readyState !== "open" || realtimeResponseActiveRef.current || assistantAudioStartedRef.current) return;
        setRealtimeState("thinking");
        channel.send(JSON.stringify({ type: "response.create" }));
      };
      const dropTurn = () => {
        if (pendingTurnTimerRef.current) { window.clearTimeout(pendingTurnTimerRef.current); pendingTurnTimerRef.current = null; }
        pendingTurnRef.current = false;
        if (!realtimeResponseActiveRef.current) setRealtimeState("listening");
      };
      const waitForWords = () => {
        if (transcriptionOffRef.current) { answerTurn(); return; }
        pendingTurnRef.current = true;
        setRealtimeState("thinking");
        if (pendingTurnTimerRef.current) window.clearTimeout(pendingTurnTimerRef.current);
        // If the transcript never arrives, answer as before rather than leave her waiting.
        pendingTurnTimerRef.current = window.setTimeout(() => { pendingTurnTimerRef.current = null; if (pendingTurnRef.current) answerTurn(); }, 4_000);
      };
      const addVoiceLine = (id: string, senderType: "user" | "bot", content: string) => {
        setMessages((current) => appendUniqueChatMessage(current, { id, senderType, senderName: senderType === "bot" ? "AI Coach" : null, content, createdAt: new Date().toISOString() }));
      };
      channel.onopen = () => {
        setDebug({ dataChannelState: channel.readyState });
        if (realtimeSessionUpdateSentRef.current) return;
        realtimeSessionUpdateSentRef.current = true;
        realtimeSessionReadyRef.current = false;
        setRealtimeState("initializing");
        channel.send(JSON.stringify(buildRealtimeSessionUpdate(lang === "en" ? "en" : "ar")));
      };
      channel.onclose = () => setDebug({ dataChannelState: channel.readyState });
      channel.onmessage = async (event) => {
        let data: { type?: string; name?: string; call_id?: string; arguments?: string; event_id?: string; item_id?: string; response_id?: string; transcript?: string; error?: RealtimeErrorDetails; response?: { status?: string } } = {};
        try { data = JSON.parse(event.data); } catch { return; }
        const eventLabel = realtimeEventLabel(data.type);
        realtimeEventSequenceRef.current = [...realtimeEventSequenceRef.current, eventLabel].slice(-12);
        setDebug({ lastRealtimeEvent: eventLabel });
        if (data.type === "session.created") setRealtimeState("initializing");
        if (data.type === "session.updated") {
          realtimeSessionReadyRef.current = true;
          if (
            realtimePeerRef.current === peer &&
            explicitUserConnectRef.current &&
            microphoneTrack.readyState === "live"
          ) {
            microphoneTrack.enabled = true;
            setRealtimeState("listening");
          }
          const voiceSessionId = realtimeVoiceSessionIdRef.current;
          if (voiceSessionId && !realtimeHeartbeatTimerRef.current) {
            const heartbeat = () => fetch("/api/chat/voice/realtime/heartbeat", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sessionId: id, voiceSessionId }),
            }).then((response) => {
              if (!response.ok) endRealtime();
            }).catch(() => {});
            heartbeat();
            realtimeHeartbeatTimerRef.current = window.setInterval(heartbeat, 12_000);
          }
        }
        if (data.type === "response.function_call_arguments.done" && data.name && data.call_id && realtimeSessionReadyRef.current) {
          responseHadToolCallRef.current = true;
          let args: Record<string, unknown> = {}; try { args = JSON.parse(data.arguments ?? "{}"); } catch { /* server rejects malformed args */ }
          const toolResponse = await fetch("/api/chat/voice/realtime/tool", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: id, voiceSessionId: realtimeVoiceSessionIdRef.current ?? undefined, name: data.name, arguments: args, lang }) });
          const toolData = await toolResponse.json().catch(() => ({})) as { result?: unknown; errorCode?: unknown };
          if (!toolResponse.ok && voiceDebugEnabled) {
            logClientVoiceDebug(true, "error", "[AI_COACH_REALTIME_TOOL_ERROR]", {
              status: toolResponse.status,
              errorCode: typeof toolData.errorCode === "string" ? toolData.errorCode : `TOOL_HTTP_${toolResponse.status}`,
              toolName: data.name,
              hasSessionId: Boolean(id),
              hasCallId: Boolean(data.call_id),
            });
          }
          recordVoiceDiagnostic("toolCallCount");
          const toolResult = toolData.result as { answer?: unknown } | undefined;
          const toolAnswer = typeof toolResult?.answer === "string" ? toolResult.answer.trim() : "";
          if (toolAnswer || !toolResponse.ok) {
            const toolMessage: ChatMessage = {
              id: `realtime-tool-${data.call_id}`,
              senderType: "bot",
              senderName: "AI Coach",
              content: toolAnswer || t("حصلت مشكلة أثناء تنفيذ الطلب الصوتي. جربي مرة ثانية.", "The voice request could not be completed. Please try again."),
              createdAt: new Date().toISOString(),
            };
            setMessages((current) => appendUniqueChatMessage(current, toolMessage));
          }
          // Navigation waits for the assistant's resulting audio to begin. It never creates a new call.
          pendingUiActionsRef.current = buildCoachUiActionsForToolResult(data.name, toolData.result);
          const functionResult = toolResponse.ok ? toolData.result ?? { allowed: false } : { allowed: false, answer: "Tool unavailable." };
          if (channel.readyState === "open") { setRealtimeState("thinking"); for (const responseEvent of createRealtimeToolOutputEvents(data.call_id, functionResult)) channel.send(JSON.stringify(responseEvent)); }
          // Tool results are applied through the Realtime response; never reload the full chat session here.
        }
        if (data.type === "input_audio_buffer.speech_started") {
          // Ignore likely speaker echo while assistant audio is playing.
          if (assistantAudioStartedRef.current) return;
          speechStartedRef.current = true;
          speechStartedAtRef.current = Date.now();
          if (vadFallbackTimerRef.current) window.clearTimeout(vadFallbackTimerRef.current);
          // Safety net: if the end of her sentence is never detected (noisy room), answer anyway after 8 seconds.
          if (turnEndTimerRef.current) window.clearTimeout(turnEndTimerRef.current);
          turnEndTimerRef.current = window.setTimeout(() => {
            turnEndTimerRef.current = null;
            if (!speechStartedRef.current || realtimeResponseActiveRef.current || channel.readyState !== "open") return;
            speechStartedRef.current = false;
            speechStartedAtRef.current = 0;
            channel.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
            waitForWords();
          }, 8_000);
          setManualVoiceFallback(false);
          if (realtimeSessionReadyRef.current) setRealtimeState("listening");
        }
        if (data.type === "input_audio_buffer.speech_stopped" && turnEndTimerRef.current) { window.clearTimeout(turnEndTimerRef.current); turnEndTimerRef.current = null; }
        if (data.type === "input_audio_buffer.speech_stopped" && realtimeSessionReadyRef.current) {
          const shouldRespond = shouldCreateRealtimeResponseForSpeech({
            speechStartedAt: speechStartedAtRef.current,
            speechStoppedAt: Date.now(),
            responseActive: realtimeResponseActiveRef.current,
          });

          speechStartedRef.current = false;
          speechStartedAtRef.current = 0;

          if (
            shouldRespond &&
            channel.readyState === "open" &&
            !assistantAudioStartedRef.current
          ) {
            waitForWords();
          } else if (!realtimeResponseActiveRef.current) {
            setRealtimeState("listening");
          }
        }
        if (data.type === "conversation.item.input_audio_transcription.completed") {
          const words = (data.transcript ?? "").trim();
          if (isMeaningfulTranscript(words)) {
            addVoiceLine(`voice-user-${data.item_id ?? Date.now()}`, "user", words);
            if (pendingTurnRef.current) answerTurn();
          } else if (pendingTurnRef.current) {
            dropTurn();
          }
        }
        if (data.type === "conversation.item.input_audio_transcription.failed" && pendingTurnRef.current) answerTurn();
        if ((data.type === "response.output_audio_transcript.done" || data.type === "response.audio_transcript.done") && (data.transcript ?? "").trim()) {
          addVoiceLine(`voice-bot-${data.item_id ?? data.response_id ?? Date.now()}`, "bot", (data.transcript ?? "").trim());
        }
        if (data.type === "response.created" && realtimeSessionReadyRef.current) {
          recordVoiceDiagnostic("responseCreateCount");
          realtimeResponseActiveRef.current = true;
          responseHasOutputRef.current = false;
          responseHadToolCallRef.current = false;
          assistantAudioStartedRef.current = false;
          setRealtimeState("thinking");
        }
        if ((data.type === "response.output_audio.delta" || data.type === "response.audio.delta") && realtimeSessionReadyRef.current) {
          responseHasOutputRef.current = true;
          assistantAudioStartedRef.current = true;
          setRealtimeMicrophoneEnabled(realtimeStreamRef.current, false);
          setRealtimeState("assistant_speaking");
          void playRemoteAudio();
          const action = pendingUiActionsRef.current;
          if (action && !navigationPerformedRef.current) { navigationPerformedRef.current = true; pendingUiActionsRef.current = null; void dispatchCoachUiActions(action); }
        }
        if (
          (data.type === "response.output_audio.done" || data.type === "response.audio.done") &&
          realtimeSessionReadyRef.current
        ) {
          assistantAudioStartedRef.current = false;

          if (assistantAudioCooldownTimerRef.current) {
            window.clearTimeout(assistantAudioCooldownTimerRef.current);
          }

          assistantAudioCooldownTimerRef.current = window.setTimeout(() => {
            assistantAudioCooldownTimerRef.current = null;

            if (
              realtimeSessionReadyRef.current &&
              explicitUserConnectRef.current &&
              !realtimeResponseActiveRef.current
            ) {
              setRealtimeMicrophoneEnabled(realtimeStreamRef.current, true);
              setRealtimeState("listening");
            }
          }, 650);
        }

        if (data.type === "response.done" && realtimeSessionReadyRef.current) {
          realtimeResponseActiveRef.current = false;
          const outcome = classifyRealtimeResponseOutcome({
            status: data.response?.status,
            hasAudioOutput: hasRealtimeResponseOutput(
              responseHasOutputRef.current,
            ),
            hadToolCall: responseHadToolCallRef.current,
          });

          if (voiceDebugEnabled) {
            logClientVoiceDebug(true, "info", "[AI_COACH_RESPONSE_OUTCOME]", {
              outcome,
              status: ["completed", "cancelled", "failed", "incomplete"].includes(
                data.response?.status ?? "",
              ) ? data.response?.status : "unknown",
            });
          }

          if (outcome === "failed") {
            setRealtimeState("error");
            setError(t(
              "تعذر إكمال الرد الصوتي. جربي مرة ثانية.",
              "The voice reply could not be completed. Please try again.",
            ));
          } else {
            setRealtimeState("listening");

            if (outcome === "completed_without_audio") {
              setError(t(
                "اكتمل الطلب لكن لم يصل رد صوتي. يمكنك المحاولة مرة ثانية.",
                "The request completed without an audio reply. Please try again.",
              ));
            } else if (outcome === "incomplete" || outcome === "unknown_without_audio") {
              setError(t(
                "الرد الصوتي لم يكتمل. جربي مرة ثانية.",
                "The voice reply did not complete. Please try again.",
              ));
            }
          }

          responseHadToolCallRef.current = false;
        }
        if (data.type === "error") {
          const error = data.error;
          const kind = classifyRealtimeError(error);
          setDebug({ lastErrorCode: error?.code ?? "", lastErrorType: error?.type ?? "" });
          if (voiceDebugEnabled) {
            logClientVoiceDebug(true, "error", "[AI_COACH_REALTIME_ERROR]", {
              eventType: data.type,
              errorType: error?.type,
              errorCode: error?.code,
              errorMessage: error?.message,
              errorParam: error?.param,
              eventId: data.event_id,
            });
            logClientVoiceDebug(true, "info", "[AI_COACH_REALTIME_EVENT_SEQUENCE]", realtimeEventSequenceRef.current);
          }
          if (kind === "fatal") {
            endRealtime("failed");
            setRealtimeState("error");
            setError(error?.code === "missing_required_parameter" && error?.param === "session.type"
              ? t("تعذر إعداد المكالمة الصوتية. ابدئي مكالمة جديدة.", "Live voice configuration failed. Start a new call.")
              : t("حصلت مشكلة في المحادثة الصوتية. ابدئي مكالمة جديدة.", "There was a problem with live voice. Start a new call."));
          } else if (kind === "recoverable") {
            if (/(transcription|noise_reduction)/i.test(`${error?.param ?? ""} ${error?.message ?? ""} ${error?.code ?? ""}`)) {
              transcriptionOffRef.current = true;
              if (pendingTurnRef.current) answerTurn();
            }
            setRealtimeState("listening");
          } else {
            setRealtimeState("listening");
            setError(t("حصلت مشكلة أثناء تنفيذ طلب المساعدة، لكن المكالمة ما زالت مستمرة.", "A tool request failed, but the call is still active."));
          }
        }
      };
      const offer = await peer.createOffer(); await peer.setLocalDescription(offer);
      const answer = await fetch("https://api.openai.com/v1/realtime/calls", { method: "POST", headers: { Authorization: `Bearer ${tokenData.clientSecret}`, "Content-Type": "application/sdp" }, body: offer.sdp });
      if (!answer.ok) throw new Error(`REALTIME_SDP_HTTP_${answer.status}`);
      await peer.setRemoteDescription({ type: "answer", sdp: await answer.text() }); setRealtimeState("initializing");
      sessionStartedAtRef.current = Date.now();
      if (maxSessionSeconds > 0) {
        sessionLimitTimerRef.current = window.setInterval(() => {
          const remaining = Math.max(0, maxSessionSeconds - Math.floor((Date.now() - sessionStartedAtRef.current) / 1000));
          setRemainingSeconds(remaining);
          if (remaining === warningBeforeEndSeconds) setError(t("وقت المحادثة الصوتية قرب يخلص.", "Your voice session is about to end."));
          if (remaining === 0) { setError(t("وقت المحادثة الصوتية المتاح خلص دلوقتي، تقدري تكملي بالكتابة أو التسجيل.", "Your voice session has ended. You can continue by text or recording.")); endRealtime("limit_reached"); }
        }, 1_000);
      }
      // iPhone sometimes starts the call with a muted microphone. Instead of asking her to press "start talking",
      // switch the microphone back on by itself (twice, 4 and 9 seconds in) if no speech was heard yet.
      if (platform.isIOS) {
        const wakeMicrophone = () => { if (microphoneTrack.readyState === "live" && !speechStartedRef.current && !assistantAudioStartedRef.current && realtimeSessionReadyRef.current) { microphoneTrack.enabled = false; microphoneTrack.enabled = true; } };
        vadFallbackTimerRef.current = window.setTimeout(() => { wakeMicrophone(); vadFallbackTimerRef.current = window.setTimeout(wakeMicrophone, 5_000); }, 4_000);
      }
    } catch (cause) {
      const failure = describeRealtimeFailure(
        cause instanceof Error ? cause.message : "",
      );
      if (voiceDebugEnabled) {
        logClientVoiceDebug(true, "error", "[AI_COACH_REALTIME_FAILURE]", {
          code: failure.code,
          stage: failure.stage,
        });
      }
      endRealtime("failed");
      setRealtimeState("error");
      setError(t(failure.ar, failure.en));
    }
  };

  return (
    <>
      {!open && <button
        data-tour="ai-coach"
        onClick={() => {
          setOpen((value) => { if (value) endRealtime(); return !value; });
          void ensureSession()
            .then((id) => {
              if (!id) return;

              return fetch("/api/analytics/ai-coach/open", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ sessionId: id }),
              }).catch(() => null);
            })
            .catch(() => null);
        }}
        style={{
          position: "fixed",
          bottom: isMobile ? "calc(92px + env(safe-area-inset-bottom, 0px))" : 20,
          right: 20,
          zIndex: 80,
          width: 64,
          height: 64,
          borderRadius: "999px",
          border: "3px solid #fff",
          background: "linear-gradient(135deg, #E0156F, #FF2D87)",
          color: "#fff",
          cursor: "pointer",
          boxShadow: "0 12px 30px rgba(224,21,111,.38)",
          display: "grid",
          placeItems: "center",
          padding: 0,
        }}
        aria-label="AI Coach"
        title="AI Coach"
        className="fz-coach-fab"
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 1 3 6.2L4 20l1-3.3A7.9 7.9 0 0 1 4 12Z" /><path d="M9 11h.01M12 11h.01M15 11h.01" strokeLinecap="round" strokeWidth="2.6" /></svg>
        <span className="fz-coach-fab-tag">AI</span>
        {unreadSupport > 0 && <span aria-label={t("رسائل جديدة من الدعم", "New support messages")} style={{ position: "absolute", top: -4, insetInlineEnd: -4, minWidth: 22, height: 22, padding: "0 6px", borderRadius: 999, background: "#22C55E", color: "#fff", border: "2px solid #fff", font: "900 12px/18px sans-serif" }}>{unreadSupport}</span>}
      </button>}

      <style>{`.fz-coach-fab{animation:fzCoachPulse 2.4s ease-out infinite}.fz-coach-fab-tag{position:absolute;top:-6px;inset-inline-start:-6px;min-width:26px;height:22px;padding:0 6px;border-radius:999px;background:#5B1238;color:#fff;border:2px solid #fff;font:900 11px/18px var(--fz-display, Alexandria, sans-serif);letter-spacing:.04em}@keyframes fzCoachPulse{0%{box-shadow:0 12px 30px rgba(224,21,111,.38),0 0 0 0 rgba(255,45,135,.45)}70%{box-shadow:0 12px 30px rgba(224,21,111,.38),0 0 0 16px rgba(255,45,135,0)}100%{box-shadow:0 12px 30px rgba(224,21,111,.38),0 0 0 0 rgba(255,45,135,0)}}@media (prefers-reduced-motion: reduce){.fz-coach-fab{animation:none}} @media (max-width: 768px) { html:has(body.fitzone-ai-coach-mobile-open), body.fitzone-ai-coach-mobile-open { overflow: hidden; overscroll-behavior: none; } .fitzone-ai-coach-mobile-open .mobile-bottom-nav { display: none !important; } .ai-coach-quick-actions { scrollbar-width: none; -ms-overflow-style: none; } .ai-coach-quick-actions::-webkit-scrollbar { display: none; } }`}</style>

      {open && (
        <div
          dir={lang === "ar" ? "rtl" : "ltr"}
          style={buildAiCoachShellStyle(isMobile)}
        >
          <audio ref={realtimeAudioRef} autoPlay playsInline controls={false} style={{ display: "none" }} />
          <div style={{ position: "relative", display: "flex", flexDirection: "column", flex: "1 1 auto", height: "100%", minHeight: 0, overflow: "hidden" }}>
          <div style={{ flexShrink: 0, padding: isMobile ? "calc(16px + env(safe-area-inset-top, 0px)) 16px 16px" : 16, borderBottom: "none", background: "#5B1238", borderRadius: isMobile ? "0 0 26px 26px" : 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <span style={{ width: 44, height: 44, flex: "0 0 44px", borderRadius: "50%", background: "#FF2D87", display: "grid", placeItems: "center" }}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 1 3 6.2L4 20l1-3.3A7.9 7.9 0 0 1 4 12Z" /><path d="M9 11h.01M12 11h.01M15 11h.01" strokeLinecap="round" strokeWidth="2.6" /></svg></span>
                <div style={{ minWidth: 0 }}>
                <div style={{ color: "#fff", fontWeight: 900, fontSize: 17, fontFamily: "var(--fz-display, Alexandria, sans-serif)" }}>AI Coach</div>
                <div style={{ color: "#FFC6DE", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: online ? "#5BE49B" : "#FFC6DE" }} />
                  {online ? t("الدعم المباشر متاح الآن", "Live support is available now") : t("الرد الآلي متاح الآن", "AI coach is available now")}
                </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {gymPhone && (
                  <a
                    href={`tel:${gymPhone}`}
                    style={{
                      background: "#FF2D87",
                      border: "none",
                      color: "#fff",
                      fontSize: 12,
                      borderRadius: 999,
                      padding: "8px 12px",
                      textDecoration: "none",
                      fontWeight: 800,
                      whiteSpace: "nowrap",
                    }}
                  >
                    📞 {t("اتصال", "Call")}
                  </a>
                )}
                <button
                  onClick={() => createFreshSession().catch(() => {})}
                  style={{
                    background: "transparent",
                    border: "1px solid rgba(255,255,255,.32)",
                    color: "#fff",
                    fontSize: 12,
                    fontWeight: 700,
                    borderRadius: 999,
                    padding: "8px 12px",
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  + {t("جديدة", "New")}
                </button>
                <button
                  onClick={() => setOpen(false)}
                  aria-label={t("إغلاق", "Close")}
                  style={{ width: 38, height: 38, borderRadius: 999, background: "rgba(255,255,255,.12)", border: "none", color: "#fff", fontSize: 20, cursor: "pointer", display: "grid", placeItems: "center" }}
                >
                  ×
                </button>
              </div>
            </div>
          </div>

          <div
            style={{
              flexShrink: 0,
              padding: 12,
              borderBottom: "1px solid #F5D0E0",
              display: "grid",
              gap: 8,
              background: "#FFF0F6",
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("اسمك", "Your name")} style={inputStyle} />
            <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("رقم الجوال", "Phone number")} style={inputStyle} />
            {quickActions.length > 0 && (
              <div className="ai-coach-quick-actions" style={{ display: "flex", flexWrap: "nowrap", gap: 8, width: "100%", minWidth: 0, overflowX: "auto", overscrollBehaviorX: "contain", paddingInline: 4, paddingBottom: 2, scrollPaddingInline: 12 }}>
                {quickActions.map((item) => (
                  <button key={item.id} onClick={() => sendMessage(item.prompt)} style={{ ...quickButtonStyle, flex: "0 0 auto", whiteSpace: "nowrap" }}>
                    {item.label}
                  </button>
                ))}
              </div>
            )}
            {error && (
              <div
                style={{
                  background: "rgba(190,24,93,.08)",
                  border: "1px solid rgba(190,24,93,.2)",
                  color: "#7A1048",
                  borderRadius: 12,
                  padding: "10px 12px",
                  fontSize: 12,
                  lineHeight: 1.7,
                }}
              >
                {error}
                {voiceEnabled && retryAudioRef.current && <button onClick={retryTranscription} style={{ ...quickButtonStyle, marginTop: 8 }}>إعادة المحاولة</button>}
              </div>
            )}
          </div>

          <div
            style={{
              flex: "1 1 auto",
              minHeight: 0,
              overflow: "hidden",
              padding: 0,
              background: "#FFF6FA",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <div ref={messagesAreaRef} style={{ flex: "1 1 auto", minHeight: isMobile ? 0 : 220, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: 14 }}>
            {messages.map((message) => {
              const isUser = message.senderType === "user";
              const isSupport = message.senderType === "admin" || message.senderType === "staff";

              return (
                <div
                  key={message.id}
                  style={{
                    display: "flex",
                    justifyContent: isUser ? "flex-start" : "flex-end",
                    marginBottom: 10,
                  }}
                >
                  <div
                    style={{
                      maxWidth: "84%",
                      padding: "12px 14px",
                      borderRadius: isUser ? "20px 20px 6px 20px" : "20px 20px 20px 6px",
                      background: isUser ? "#E0156F" : isSupport ? "#EBDDFF" : "#FFFFFF",
                      color: isUser ? "#FFFFFF" : "#2B0F1E",
                      border: isUser ? "none" : isSupport ? "none" : "1px solid #F5D0E0",
                      lineHeight: 1.8,
                      fontSize: 14,
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 800, opacity: isUser ? 0.8 : 1, color: isUser ? "#FFE1EE" : isSupport ? "#5B1238" : "#B0567F", marginBottom: 2 }}>
                      {message.senderName || (isUser ? t("أنت", "You") : message.senderType === "bot" ? "AI Coach" : t("الدعم", "Support"))}
                    </div>
                    <div style={{ whiteSpace: "pre-wrap" }}>{message.content}</div>
            {ttsEnabled && message.senderType === "bot" && shouldShowVoiceControls(sessionCapabilities, realtimeState !== "idle").showListenButton && <div style={{ display: "flex", gap: 6, marginTop: 8 }}><button aria-label="تشغيل الرد صوتيًا" onClick={() => playMessage(message.id)} style={quickButtonStyle}>▶ {t("اسمعي", "Play")}</button><button aria-label="إيقاف الصوت" onClick={stopPlayback} style={quickButtonStyle}>■ {t("إيقاف", "Stop")}</button></div>}
                    {message.metadata?.action?.pageId === "store" && (
                      <button onClick={() => openCoachPage("store")} style={{ ...quickButtonStyle, marginTop: 8 }}>فتح المتجر</button>
                    )}
                    {message.metadata?.structured?.actions?.map((action) => (
                      <button key={`${message.id}-${action.url}`} onClick={() => action.pageId === "store" ? openCoachPage("store") : openSafePage(action.url)} style={{ ...quickButtonStyle, marginTop: 8, marginInlineEnd: 6 }}>
                        {action.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}

            {recommendedMembership && status !== "resolved" && (
              <div
                style={{
                  marginTop: 12,
                  padding: 14,
                  borderRadius: 18,
                  background: "rgba(224,21,111,.08)",
                  border: "1px solid rgba(224,21,111,.25)",
                }}
              >
                <div style={{ color: "#E0156F", fontWeight: 800, marginBottom: 6 }}>
                  {t("الباقة المقترحة", "Recommended membership")}
                </div>
                <div style={{ color: "#7A5B68", fontSize: 13 }}>
                  {recommendedMembership.name} - {recommendedMembership.price} {lang === "ar" ? "ج.م" : "EGP"}
                </div>
              </div>
            )}
            <div ref={messageEndRef} />
            </div>
          </div>

          <div
            style={{
              flexShrink: 0,
              padding: isMobile ? "12px 12px calc(env(safe-area-inset-bottom, 0px) + 8px)" : 12,
              borderTop: "1px solid #F5D0E0",
              background: "#FFF0F6",
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              position: "relative",
              zIndex: 1,
            }}
          >
            {recorderEnabled && (recording || transcribing) && <div style={{ width: "100%", fontSize: 12, color: "#E0156F" }}>{recording ? `${t("بتسمعك دلوقتي", "Listening")}… ${recordingSeconds}s` : t("جاري فهم كلامك…", "Understanding your voice…")}</div>}
            {realtimeEnabled && realtimeState !== "idle" && <div style={{ width: "100%", fontSize: 12, color: "#E0156F" }}>{realtimeStatusLabel}</div>}
            {realtimeEnabled && autoplayBlocked && <button onClick={() => { void realtimeAudioRef.current?.play().then(() => setAutoplayBlocked(false)); }} style={{ ...quickButtonStyle, width: "100%" }}>{t("اضغطي مرة واحدة لتشغيل صوت المساعد.", "Tap once to play assistant audio.")}</button>}
            {ttsEnabled && ttsAutoplayBlocked && <button onClick={() => { void audioRef.current?.play().then(() => { setTtsAutoplayBlocked(false); setError(""); }).catch(() => {}); }} style={{ ...quickButtonStyle, width: "100%" }}>{t("اضغطي لتشغيل الرد الصوتي", "Tap to play the voice reply")}</button>}
            {shouldShowVoiceControls(sessionCapabilities, realtimeState !== "idle").showCallButton && <button aria-label={realtimeState === "idle" ? "ابدئي محادثة صوتية" : "إنهاء المحادثة الصوتية"} title={realtimeState === "idle" ? "محادثة صوتية" : "إنهاء المحادثة"} onClick={realtimeState === "idle" ? startRealtime : () => endRealtime()} disabled={realtimeState === "connecting"} style={{ flex: "0 0 44px", width: 44, height: 44, border: "none", borderRadius: 999, background: realtimeState === "idle" ? "#5B1238" : "#FF2D87", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", alignSelf: "center" }}>{realtimeState === "connecting" ? <Loader2 size={18} className="animate-spin" /> : realtimeState === "idle" ? <Phone size={18} /> : <PhoneOff size={18} />}</button>}
            {shouldShowVoiceControls(sessionCapabilities, realtimeState !== "idle").showRecorderButton && <button aria-label={recording ? "إيقاف التسجيل" : "ابدئي تسجيل صوتي"} title={recording ? "إيقاف التسجيل" : "ابدئي تسجيل صوتي"} onClick={recording ? stopRecording : startRecording} disabled={loading || transcribing} style={{ flex: "0 0 44px", width: 44, height: 44, border: "none", borderRadius: 999, background: recording ? "#7A1048" : "#FFE1EE", color: recording ? "#fff" : "#7A1048", display: "grid", placeItems: "center", cursor: "pointer", alignSelf: "center" }}>{transcribing ? <Loader2 size={18} className="animate-spin" /> : recording ? <Square size={17} fill="currentColor" /> : <Mic size={19} />}</button>}
            {realtimeEnabled && manualVoiceFallback && <button onClick={() => { realtimeStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = true; }); setManualVoiceFallback(false); }} style={{ ...quickButtonStyle, flex: "0 0 auto" }}>{t("ابدئي الكلام", "Start talking")}</button>}
            {voiceDebugEnabled && <div aria-label="AI Coach voice debug" style={{ position: "absolute", insetInline: 12, bottom: isMobile ? "calc(env(safe-area-inset-bottom, 0px) + 104px)" : 96, zIndex: 2, maxWidth: "calc(100% - 24px)", pointerEvents: "none", fontSize: 10, color: "#7A5B68", direction: "ltr", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{`platform=${voiceDebug.platform || "unknown"} · pc=${voiceDebug.pcState} · ice=${voiceDebug.iceState} · dc=${voiceDebug.dataChannelState} · track=${voiceDebug.trackState}/${voiceDebug.trackMuted ? "muted" : "unmuted"} · event=${voiceDebug.lastRealtimeEvent || "—"} · errorCode=${voiceDebug.lastErrorCode || "—"} · errorType=${voiceDebug.lastErrorType || "—"}`}</div>}
            {/* R19 D149 customer memory navigation */}
            <a
              href="/coach-memory"
              aria-label={t("إعدادات ذاكرة المساعدة", "Coach memory settings")}
              title={t("إعدادات ذاكرة المساعدة", "Coach memory settings")}
              style={{
                flex: "0 0 44px",
                width: 44,
                height: 44,
                borderRadius: 999,
                background: "#FFF0F6",
                border: "1px solid #F5D0E0",
                color: "#7A1048",
                display: "grid",
                placeItems: "center",
                textDecoration: "none",
                alignSelf: "center",
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V4a3 3 0 0 0-3 0ZM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1" /></svg>
            </a>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("اكتبي سؤالك عن اللياقة أو التغذية أو الباقة...", "Ask about fitness, nutrition, membership, schedule, or support...")}
              rows={1}
              style={{ ...inputStyle, width: "auto", minWidth: 0, minHeight: 44, maxHeight: 120, resize: "none", flex: "1 1 140px", borderRadius: 22, border: "1.5px solid #EBC3D5", padding: "11px 16px", fontSize: 14, lineHeight: 1.5 }}
            />
            <button
              onClick={() => sendMessage()}
              disabled={loading || !input.trim()}
              aria-label={t("إرسال", "Send")}
              title={t("إرسال", "Send")}
              style={{
                border: "none",
                borderRadius: 999,
                background: "#E0156F",
                color: "#fff",
                width: 44,
                height: 44,
                flex: "0 0 44px",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                alignSelf: "center",
                opacity: loading || !input.trim() ? 0.6 : 1,
              }}
            >
              {loading ? <Loader2 size={18} className="animate-spin" /> : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: lang === "ar" ? "scaleX(-1)" : undefined }}><path d="M20 4 9 15M20 4l-6 16-3-7-7-3Z" /></svg>}
            </button>
          </div>
          </div>
        </div>
      )}
    </>
  );
}

const inputStyle: CSSProperties = {
  width: "100%",
  background: "#FFFFFF",
  color: "#1A0812",
  border: "1px solid #F5D0E0",
  borderRadius: 14,
  padding: "10px 12px",
  outline: "none",
  fontSize: 13,
};

const quickButtonStyle: CSSProperties = {
  background: "#FFE1EE",
  border: "none",
  color: "#7A1048",
  borderRadius: 999,
  padding: "9px 13px",
  cursor: "pointer",
  fontSize: 13,
  fontWeight: 700,
};
