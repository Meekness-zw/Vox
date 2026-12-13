import { sql } from "@/lib/db";
import type { SimpleMessage } from "@/lib/agent-runtime";
import { conversationStyle } from "@/lib/conversation-style";

/** Use existing inbox history. Anonymous callers only learn within this call. */
export async function callerStyle(
  workspaceId: string, agentId: string, caller: string, conversationId: string, messages: SimpleMessage[],
) {
  if (!sql || !/^\+[1-9]\d{7,14}$/.test(caller)) return conversationStyle(messages);
  const prior = await sql<{ role: "user"; content: string }[]>`
    select 'user' as role, left(m.body, 1000) as content
    from conversations c join conversation_messages m
      on m.workspace_id = c.workspace_id and m.conversation_id = c.id
    where c.workspace_id = ${workspaceId} and c.agent_id = ${agentId}
      and c.channel = 'voice' and c.contact = ${caller} and c.id <> ${conversationId}
      and m.author_type = 'customer' and m.direction = 'inbound' and m.channel = 'voice'
      and m.created_at > now() - interval '90 days'
    order by m.sequence_no desc limit 40`.catch(() => []);
  return conversationStyle([...prior.reverse(), ...messages]);
}
