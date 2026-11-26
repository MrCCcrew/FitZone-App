export type RealtimeResponseOutcome =
  | "success"
  | "completed_without_audio"
  | "cancelled"
  | "incomplete"
  | "failed"
  | "unknown_without_audio";

export function classifyRealtimeResponseOutcome(input: {
  status?: string;
  hasAudioOutput: boolean;
  hadToolCall: boolean;
}): RealtimeResponseOutcome {
  if (input.status === "failed") return "failed";
  if (input.status === "cancelled") return "cancelled";
  if (input.status === "incomplete") return "incomplete";

  if (input.hasAudioOutput || input.hadToolCall) return "success";

  if (input.status === "completed") return "completed_without_audio";

  return "unknown_without_audio";
}