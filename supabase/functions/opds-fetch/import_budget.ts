export type ImportReservation =
  | { status: "reserved"; id: string; file_bytes: number }
  | { status: "reuse" }
  | { status: "unavailable" | "paused" | "edition_busy" | "account_busy" | "capacity" | "allowance" | "byte_budget" | "request_conflict"; retry_after?: number };

export const importBudgetMessages = {
  attempts: { status: 429, message: "Too many catalog import requests." },
  unavailable: { status: 409, message: "This edition is unavailable for import." },
  paused: { status: 503, message: "New catalog downloads are paused. You can still save books already in the shared catalog." },
  edition_busy: { status: 429, message: "This edition is being imported." },
  account_busy: { status: 429, message: "A catalog import is already in progress for your account." },
  capacity: { status: 503, message: "New catalog downloads are temporarily at capacity." },
  allowance: { status: 429, message: "You have reached your daily allowance for new catalog imports. Shared books are still available to save." },
  byte_budget: { status: 429, message: "You have reached your daily catalog download allowance. Try again later." },
  file_budget: { status: 429, message: "This book exceeds the available download allowance. Try a smaller edition or come back later." },
  request_conflict: { status: 409, message: "This import request is no longer available. Reopen the catalog to start a new request." },
} as const;
