import {
  listAdminBots,
  listAdminClients,
  listAppointments,
  listBusinessDocuments,
  listClientInvoices,
  listInboxConversations,
  listKnowledgeSources,
} from "@/lib/repository";
import { listBookkeepingEntries } from "@/lib/business-operations";
import type { AssistantMode } from "./types";

/** Records the AI can hand over as a spreadsheet. */
export const EXPORT_KINDS = [
  "conversations", "appointments", "invoices", "documents", "cashbook", "knowledge", "clients", "bots",
] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

const PLATFORM_KINDS: ExportKind[] = ["clients", "bots"];

export function exportKindsFor(mode: AssistantMode): ExportKind[] {
  return mode === "admin" ? [...EXPORT_KINDS] : EXPORT_KINDS.filter((k) => !PLATFORM_KINDS.includes(k));
}

export const isPlatformExport = (kind: ExportKind) => PLATFORM_KINDS.includes(kind);

/** Rows for one export. Platform-wide kinds ignore workspaceId. */
export async function exportRows(kind: ExportKind, workspaceId: string, userId: string): Promise<object[]> {
  switch (kind) {
    case "conversations": return listInboxConversations(workspaceId, userId);
    case "appointments": return listAppointments(workspaceId);
    case "invoices": return listClientInvoices(workspaceId);
    case "documents": return listBusinessDocuments(workspaceId);
    case "cashbook": return listBookkeepingEntries(workspaceId);
    case "knowledge": return listKnowledgeSources(workspaceId);
    case "clients": return listAdminClients();
    case "bots": return listAdminBots();
  }
}

const cell = (value: unknown) => {
  if (value === null || value === undefined) return "";
  const raw = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Spreadsheet apps run cells starting with = + - @ as formulas.
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(rows: object[]): string {
  if (!rows.length) return "";
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))]
    .filter((key) => !/password|token|secret|hash/i.test(key));
  const lines = rows.map((row) => keys.map((key) => cell((row as Record<string, unknown>)[key])).join(","));
  return [keys.join(","), ...lines].join("\r\n");
}
