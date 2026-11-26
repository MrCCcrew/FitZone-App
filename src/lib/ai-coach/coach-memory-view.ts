export function resolveCoachMemoryView(state: {
  loading: boolean;
  loadFailed: boolean;
  authenticated: boolean;
}): "loading" | "unavailable" | "login" | "consent" {
  if (state.loading) return "loading";
  if (state.loadFailed) return "unavailable";
  if (!state.authenticated) return "login";
  return "consent";
}
