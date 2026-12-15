// Mirrors the backend default for NOTE_TITLE_MAX_CHARS. The notes API has no
// public limits endpoint, so this value only drives the client-side input limit;
// the server remains the source of truth for validation.
export const NOTE_TITLE_MAX_CHARS = 200

// Mirrors the backend default for NOTE_LINKS_PER_NOTE. The resolve endpoint
// rejects larger batches, so the editor resolves only the first supported set.
export const NOTE_LINKS_PER_NOTE = 200
