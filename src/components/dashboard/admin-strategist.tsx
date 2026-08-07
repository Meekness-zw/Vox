"use client";

import { useState } from "react";
import { StrategistChat } from "@/components/dashboard/strategist-chat";

type Client = { workspaceId: string; workspaceName: string };

/**
 * Admin view of the same strategist. Picking a client re-mounts the chat so a
 * fresh conversation is grounded in that workspace's data rather than carrying
 * the previous client's thread across.
 */
export function AdminStrategist({ clients }: { clients: Client[] }) {
  const [workspaceId, setWorkspaceId] = useState(clients[0]?.workspaceId ?? "");
  const selected = clients.find((client) => client.workspaceId === workspaceId);

  if (!clients.length) {
    return null;
  }

  return (
    <div className="space-y-3">
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Advise client</span>
        <select
          value={workspaceId}
          onChange={(event) => setWorkspaceId(event.target.value)}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          {clients.map((client) => (
            <option key={client.workspaceId} value={client.workspaceId}>
              {client.workspaceName}
            </option>
          ))}
        </select>
      </label>
      <StrategistChat
        key={workspaceId}
        workspaceId={workspaceId}
        heading={`Strategist — ${selected?.workspaceName ?? "client"}`}
      />
    </div>
  );
}
