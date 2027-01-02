import { Injectable } from '@nestjs/common';
import { readDate } from '../../common/read-date.util';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(data: {
    orgId: string;
    userId: string;
    action: string;
    entityType: string;
    entityId?: string;
    changes?: any;
    ipAddress?: string;
    userAgent?: string;
  }) {
    return this.prisma.auditLog.create({ data });
  }

  async logSafe(data: {
    orgId?: string;
    userId?: string;
    action: string;
    entityType: string;
    entityId?: string;
    changes?: any;
    ipAddress?: string;
    userAgent?: string;
  }) {
    try {
      if (!data.orgId || !data.userId) return null;
      return await this.log({
        orgId: data.orgId,
        userId: data.userId,
        action: data.action,
        entityType: data.entityType,
        entityId: data.entityId,
        changes: data.changes,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      });
    } catch {
      return null;
    }
  }

  async findAll(
    orgId: string,
    opts: {
      page?: number;
      limit?: number;
      userId?: string;
      action?: string;
      entityType?: string;
      from?: string;
      to?: string;
    } = {},
  ) {
    const { page = 1, limit = 50, userId, action, entityType, from, to } = opts;

    const where: any = { orgId };
    if (userId) where.userId = userId;
    if (action) where.action = { contains: action, mode: 'insensitive' };
    if (entityType) where.entityType = entityType;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = readDate(from, 'from');
      if (to) where.createdAt.lte = readDate(to, 'to');
    }

    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }
}
