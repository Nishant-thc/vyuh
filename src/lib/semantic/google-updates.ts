/**
 * Confirmed Google Search ranking updates.
 *
 * Source: Google Search Status Dashboard (https://status.search.google.com/summary).
 * `date` is the day the rollout STARTED, `end` the day Google marked it complete.
 *
 * Two traps when maintaining this list:
 *  - Google now pre-announces core updates. The dashboard row date is then the ANNOUNCEMENT
 *    date, not the rollout date (December 2026: announced 24 Nov, rolled out from 2 Dec).
 *  - Do not add an update until Google confirms the rollout has started. The January 2027
 *    core update was only announced (16 Dec 2026) when this list was last checked.
 */
export type GoogleUpdateCategory = "Core" | "Spam" | "Helpful Content" | "AI Overviews" | "Discover";

export interface GoogleSearchUpdate {
  date: string;
  end: string;
  name: string;
  category: GoogleUpdateCategory;
}

export const GOOGLE_UPDATES_CHECKED_ON = "2026-12-26";

export const GOOGLE_SEARCH_UPDATES: GoogleSearchUpdate[] = [
  { date: "2024-03-05", end: "2024-04-19", name: "March 2024 core update", category: "Core" },
  { date: "2024-05-14", end: "2024-05-14", name: "AI Overviews US launch", category: "AI Overviews" },
  { date: "2024-06-20", end: "2024-06-27", name: "June 2024 spam update", category: "Spam" },
  { date: "2024-08-15", end: "2024-09-03", name: "August 2024 core update", category: "Core" },
  { date: "2024-11-11", end: "2024-12-05", name: "November 2024 core update", category: "Core" },
  { date: "2024-12-12", end: "2024-12-18", name: "December 2024 core update", category: "Core" },
  { date: "2024-12-19", end: "2024-12-26", name: "December 2024 spam update", category: "Spam" },
  { date: "2025-03-13", end: "2025-03-27", name: "March 2025 core update", category: "Core" },
  { date: "2025-06-30", end: "2025-07-17", name: "June 2025 core update", category: "Core" },
  { date: "2025-08-26", end: "2025-09-22", name: "August 2025 spam update", category: "Spam" },
  { date: "2025-12-11", end: "2025-12-29", name: "December 2025 core update", category: "Core" },
  { date: "2026-02-05", end: "2026-02-27", name: "February 2026 Discover update", category: "Discover" },
  { date: "2026-03-24", end: "2026-03-25", name: "March 2026 spam update", category: "Spam" },
  { date: "2026-03-27", end: "2026-04-08", name: "March 2026 core update", category: "Core" },
  { date: "2026-05-21", end: "2026-06-02", name: "May 2026 core update", category: "Core" },
  { date: "2026-06-24", end: "2026-06-26", name: "June 2026 spam update", category: "Spam" },
  { date: "2026-08-18", end: "2026-08-21", name: "August 2026 spam update", category: "Spam" },
  { date: "2026-09-24", end: "2026-10-08", name: "September 2026 spam update", category: "Spam" },
  { date: "2026-11-10", end: "2026-11-24", name: "November 2026 core update", category: "Core" },
  { date: "2026-12-02", end: "2026-12-18", name: "December 2026 core update", category: "Core" },
  { date: "2026-12-08", end: "2026-12-09", name: "December 2026 spam update", category: "Spam" },
];

/** Updates whose rollout touched any day in the window (not only those that started in it). */
export function googleUpdatesBetween(start: string, end: string): GoogleSearchUpdate[] {
  return GOOGLE_SEARCH_UPDATES.filter((u) => u.date <= end && u.end >= start);
}
