import { prisma } from "@/lib/db";
import type { AuthContext } from "@/lib/auth/rbac";
import { recordAuditEvent } from "@/lib/audit";

export interface McpStructuredError {
  ok: false;
  error: {
    code: string;
    message: string;
    retryable: boolean;
    nextAction?: string;
  };
}

export function mcpStructuredError(
  code: string,
  message: string,
  nextAction?: string,
  retryable = false
): McpStructuredError {
  return {
    ok: false,
    error: { code, message, retryable, ...(nextAction ? { nextAction } : {}) },
  };
}

export async function createUndoToken(params: {
  orgId: string;
  userId: string;
  toolName: string;
  entityType: "TrackedGroup" | "Client" | "Site" | "PageChangeLog" | "ClientRules" | "Annotation" | "ClientReport" | "ReportEvent";
  entityId: string;
  before: unknown;
  after: unknown;
}): Promise<string> {
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const rec = await prisma.mcpUndoRecord.create({
    data: {
      orgId: params.orgId,
      userId: params.userId,
      toolName: params.toolName,
      entityType: params.entityType,
      entityId: params.entityId,
      beforeJson: params.before === null ? null : JSON.stringify(params.before),
      afterJson: params.after === null ? null : JSON.stringify(params.after),
      expiresAt,
    },
  });
  return rec.id;
}

export async function executeUndoWrite(user: AuthContext, undoToken: string) {
  const rec = await prisma.mcpUndoRecord.findUnique({ where: { id: undoToken } });
  if (!rec || rec.orgId !== user.orgId) {
    return mcpStructuredError("UNDO_NOT_FOUND", `Undo token "${undoToken}" not found in your workspace.`);
  }
  if (rec.undoneAt) {
    return mcpStructuredError("ALREADY_UNDONE", `Undo token "${undoToken}" was already used at ${rec.undoneAt.toISOString()}.`);
  }
  if (rec.expiresAt.getTime() < Date.now()) {
    return mcpStructuredError("UNDO_EXPIRED", `Undo token "${undoToken}" expired on ${rec.expiresAt.toISOString()}.`);
  }

  const before = rec.beforeJson ? (JSON.parse(rec.beforeJson) as Record<string, unknown>) : null;

  switch (rec.entityType) {
    case "TrackedGroup": {
      if (!before) {
        await prisma.trackedGroup.deleteMany({ where: { id: rec.entityId } });
      } else {
        await prisma.trackedGroup.update({
          where: { id: rec.entityId },
          data: {
            name: before.name as string,
            groupType: before.groupType as string,
            description: (before.description as string | null) ?? null,
            itemsJson: (before.itemsJson as string) ?? "[]",
            itemsMetaJson: (before.itemsMetaJson as string) ?? "{}",
            matchMode: (before.matchMode as string) ?? "CONTAINS",
            tagsJson: (before.tagsJson as string) ?? "[]",
            launchDate: (before.launchDate as string | null) ?? null,
            contentType: (before.contentType as string) ?? "other",
            parentId: (before.parentId as string | null) ?? null,
            matchRule: (before.matchRule as string | null) ?? null,
            deletedAt: before.deletedAt ? new Date(String(before.deletedAt)) : null,
          },
        });
      }
      break;
    }
    case "Client": {
      if (!before) {
        await prisma.client.deleteMany({ where: { id: rec.entityId } });
      } else {
        await prisma.client.update({
          where: { id: rec.entityId },
          data: {
            name: before.name as string,
            industry: (before.industry as string | null) ?? null,
            groupName: (before.groupName as string) ?? "Core Accounts",
            brandBookJson: (before.brandBookJson as string) ?? "{}",
          },
        });
      }
      break;
    }
    case "Site": {
      if (!before) {
        await prisma.site.deleteMany({ where: { id: rec.entityId } });
      } else {
        await prisma.site.update({
          where: { id: rec.entityId },
          data: {
            hostname: before.hostname as string,
            gscProperty: before.gscProperty as string,
            ga4Property: (before.ga4Property as string | null) ?? null,
            bingProperty: (before.bingProperty as string | null) ?? null,
            timezone: (before.timezone as string) ?? "Asia/Kolkata",
            status: (before.status as string) ?? "ACTIVE",
          },
        });
      }
      break;
    }
    case "PageChangeLog": {
      if (!before) {
        await prisma.pageChangeLog.deleteMany({ where: { id: rec.entityId } });
      } else {
        await prisma.pageChangeLog.update({
          where: { id: rec.entityId },
          data: {
            note: before.note as string,
            category: before.category as string,
            date: before.date as string,
            docLink: (before.docLink as string | null) ?? null,
          },
        });
      }
      break;
    }
    case "ClientRules": {
      if (!before) {
        await prisma.sourceConnection.deleteMany({ where: { id: rec.entityId } });
      } else {
        await prisma.sourceConnection.update({
          where: { id: rec.entityId },
          data: { metadataJson: (before.metadataJson as string) ?? "{}" },
        });
      }
      break;
    }
    case "Annotation": {
      if (!before) {
        await prisma.annotation.deleteMany({ where: { id: rec.entityId } });
      }
      break;
    }
    case "ClientReport": {
      if (!before) {
        await prisma.clientReport.deleteMany({ where: { id: rec.entityId } });
      } else {
        await prisma.clientReport.update({
          where: { id: rec.entityId },
          data: {
            title: before.title as string,
            narrative: (before.narrative as string) ?? "",
            scopeJson: (before.scopeJson as string) ?? "{}",
            deletedAt: before.deletedAt ? new Date(String(before.deletedAt)) : null,
          },
        });
      }
      break;
    }
    case "ReportEvent": {
      if (!before) {
        await prisma.reportEvent.deleteMany({ where: { id: rec.entityId } });
      }
      break;
    }
    default:
      return mcpStructuredError("UNSUPPORTED_UNDO", `Undo not supported for ${rec.entityType}.`);
  }

  await prisma.mcpUndoRecord.update({
    where: { id: undoToken },
    data: { undoneAt: new Date() },
  });

  await recordAuditEvent({
    orgId: user.orgId,
    userId: user.id,
    channel: "MCP",
    toolName: "undo_write",
    action: `UNDO_${rec.toolName.toUpperCase()}`,
    target: `${rec.entityType}:${rec.entityId}`,
    metadata: { undoToken, originalTool: rec.toolName },
  });

  return {
    ok: true,
    undoneTool: rec.toolName,
    entityType: rec.entityType,
    entityId: rec.entityId,
    restoredState: before,
  };
}
