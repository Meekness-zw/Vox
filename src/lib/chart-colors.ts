/**
 * Series colours for the dashboard charts.
 *
 * These live outside the chart component because the card legend is rendered
 * by a server component: a plain constant exported from a `"use client"`
 * module becomes a client reference across that boundary, not the value.
 *
 * The pair below clears the lightness band, chroma floor, colour-vision
 * separation and 3:1 surface contrast against both the light and dark chart
 * surfaces, so one set serves both themes.
 */
export const VOLUME_SERIES = {
  calls: "#0D9488",
  chats: "#C2410C",
} as const;
