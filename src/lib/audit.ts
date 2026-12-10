import { prisma } from "@/lib/db";

export interface AuditEventInput {
  orgId: string;
  userId?: string | null;
  clientId?: string | null;
  channel: "UI" | "MCP" | "SYNC" | "AI_HELPER";
  toolName?: string | null;
  action: string;
  dateRange?: string | null;
  target?: string | null;
  approvalState?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  await prisma.auditLog.create({
    data: {
      orgId: input.orgId,
      userId: input.userId ?? null,
      clientId: input.clientId ?? null,
      channel: input.channel,
      toolName: input.toolName ?? null,
      action: input.action,
      dateRange: input.dateRange ?? null,
      target: input.target ?? null,
      approvalState: input.approvalState ?? null,
      metadataJson: JSON.stringify(input.metadata ?? {}),
    },
  });
}
