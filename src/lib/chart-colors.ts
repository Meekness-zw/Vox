/**
 * Series colours for the dashboard charts.
 *
 * These live outside the chart component because the card legend is rendered
 * by a server component: a plain constant exported from a `"use client"`
 * module becomes a client reference across that boundary, not the value.
 *
 */
export const VOLUME_SERIES = {
  calls: "#194fed",
  chats: "#343d52",
} as const;
