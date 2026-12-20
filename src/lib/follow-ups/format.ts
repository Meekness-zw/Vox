import type { Board } from "./model";

export const formatDay = (iso: string) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Unconfirmed";
export const stamp = (ms: number, board: Board) =>
  new Date(ms).toLocaleString("en-GB", {
    timeZone: board.context.timezone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
