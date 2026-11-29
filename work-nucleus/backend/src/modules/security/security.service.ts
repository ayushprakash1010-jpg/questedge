import { Injectable } from '@nestjs/common';
import { Prisma, SecurityEventType } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export interface SecurityEvent {
  orgId: string;
  eventType: SecurityEventType;
  userId?: string;
  ipAddress?: string;
  userAgent?: string;
  payload?: Record<string, unknown>;
}

/** Recursively sort object keys so Postgres jsonb reordering never alters hashes. */
function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const prop = (value as Record<string, unknown>)[key];
      if (prop !== undefined) {
        out[key] = canonicalizeJson(prop);
      }
    }
    return out;
  }
  return value;
}

function computeSecurityEntryHash(
  prevHash: string | null,
  entry: {
    eventType: SecurityEventType;
    userId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    payload?: unknown;
    orgId: string;
    ts: string;
  },
): string {
  const body = JSON.stringify({
    eventType: entry.eventType,
    userId: entry.userId ?? null,
    ipAddress: entry.ipAddress ?? null,
    userAgent: entry.userAgent ?? null,
    payload: canonicalizeJson(entry.payload ?? {}),
    orgId: entry.orgId,
    ts: entry.ts,
  });
  return createHash('sha256')
    .update((prevHash ?? '') + body)
    .digest('hex');
}

/**
 * Tamper-evident security log: every row carries `hash = sha256(prevHash || payload)`.
 * A break anywhere in the chain reveals tampering. SOC 2 control SC-12.
 */
@Injectable()
export class SecurityService {
  constructor(private readonly prisma: PrismaService) {}

  async append(event: SecurityEvent) {
    const writeEntry = async (tx: any) => {
      // Serialize concurrent appends per orgId so prevHash links cannot fork.
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${event.orgId}))`;
      }

      const last = await tx.securityLog.findFirst({
        where: { orgId: event.orgId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { hash: true },
      });
      const prevHash = last?.hash ?? null;
      const createdAt = new Date();
      const canonicalPayload = canonicalizeJson(event.payload ?? {});
      const hash = computeSecurityEntryHash(prevHash, {
        eventType: event.eventType,
        userId: event.userId,
        ipAddress: event.ipAddress,
        userAgent: event.userAgent,
        payload: canonicalPayload,
        orgId: event.orgId,
        ts: createdAt.toISOString(),
      });

      return tx.securityLog.create({
        data: {
          orgId: event.orgId,
          eventType: event.eventType,
          userId: event.userId,
          ipAddress: event.ipAddress,
          userAgent: event.userAgent,
          payload: canonicalPayload as Prisma.InputJsonValue,
          prevHash,
          hash,
          createdAt,
        },
      });
    };

    if (typeof (this.prisma as any).$transaction === 'function') {
      return this.prisma.$transaction((tx) => writeEntry(tx));
    }
    return writeEntry(this.prisma);
  }

  /**
   * Verify the chain back to the start. Returns the first index where the
   * chain is broken, or -1 if intact.
   */
  async verifyChain(
    orgId: string,
  ): Promise<{ ok: boolean; brokenAtIndex: number; total: number }> {
    const rows = await this.prisma.securityLog.findMany({
      where: { orgId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    let lastHash: string | null = null;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if ((row.prevHash ?? null) !== lastHash) {
        return { ok: false, brokenAtIndex: i, total: rows.length };
      }
      const expected = computeSecurityEntryHash(lastHash, {
        eventType: row.eventType,
        userId: row.userId,
        ipAddress: row.ipAddress,
        userAgent: row.userAgent,
        payload: row.payload,
        orgId: row.orgId,
        ts: row.createdAt.toISOString(),
      });
      // Verify the stored hash matches our recomputed hash — mismatch = tampering detected.
      if (expected !== row.hash) {
        return { ok: false, brokenAtIndex: i, total: rows.length };
      }
      lastHash = row.hash;
    }
    return { ok: true, brokenAtIndex: -1, total: rows.length };
  }

  // ── Access reviews (SOC 2 AC-2.6) ─────────────────────────────

  async accessReviewExport(orgId: string) {
    const users = await this.prisma.user.findMany({
      where: { orgId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        isActive: true,
        updatedAt: true,
      },
    });
    return {
      generatedAt: new Date().toISOString(),
      orgId,
      userCount: users.length,
      activeCount: users.filter((u) => u.isActive).length,
      byRole: users.reduce(
        (acc, u) => {
          acc[u.role] = (acc[u.role] ?? 0) + 1;
          return acc;
        },
        {} as Record<string, number>,
      ),
      users,
    };
  }
}
