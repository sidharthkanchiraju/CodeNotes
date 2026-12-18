// Migrate the old single localStorage snapshot only after the user decides
// what to do with it. New drafts live in the main process's profile.
export async function initialize(bridge) {
  let legacy
  try {
    legacy = window.localStorage.getItem('content')
  } catch {
    // A disabled or full local store must not affect document tracking.
  }
  const { state, consumed } = await bridge.initialize(legacy)
  if (legacy && consumed) {
    try { window.localStorage.removeItem('content') } catch { /* optional legacy storage */ }
  }
  return state
}
