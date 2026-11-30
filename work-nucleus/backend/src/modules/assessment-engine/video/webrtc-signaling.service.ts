import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';

export interface SignalMessage {
  id: number;
  sender: string; // 'interviewer' | 'candidate'
  type: string;   // 'ready' | 'offer' | 'answer' | 'candidate' | 'bye' | 'chat'
  payload: any;
  timestamp: number;
}

interface RoomSignalState {
  lastActive: number;
  seq: number;
  messages: SignalMessage[];
  candidateAccessToken?: string;
  interviewerToken?: string;
  sessions?: Partial<Record<'interviewer' | 'candidate', string>>;
}

const MAX_ROOMS = 500;
const ALLOWED_SENDERS = new Set(['interviewer', 'candidate']);
const ALLOWED_TYPES = new Set(['ready', 'offer', 'answer', 'candidate', 'candidates', 'bye', 'chat']);
const READY_TTL_MS = 20 * 1000;
const BYE_TTL_MS = 15 * 1000;
const EPHEMERAL_SIGNAL_TTL_MS = 60 * 1000;
const CHAT_TTL_MS = 2 * 60 * 60 * 1000;

function getVideoSignalSecret(): string {
  return (
    process.env.VIDEO_SIGNAL_SECRET ||
    process.env.AUTH0_SYNC_SECRET ||
    process.env.INTERNAL_API_KEY ||
    process.env.DATABASE_URL ||
    'questedge-dev-video-signal-secret'
  );
}

export function computeVideoInterviewerToken(
  interviewId: string,
  roomName: string,
): string {
  return createHmac('sha256', getVideoSignalSecret())
    .update(`video:${interviewId}:${roomName.toLowerCase().trim()}:interviewer`)
    .digest('hex');
}

export function timingSafeTokenEqual(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

@Injectable()
export class WebRtcSignalingService {
  private readonly logger = new Logger(WebRtcSignalingService.name);
  private rooms = new Map<string, RoomSignalState>();

  constructor(@Optional() private readonly prisma?: PrismaService) {
    // Periodically clean up inactive rooms (> 2 hours old)
    const timer = setInterval(() => this.cleanup(), 10 * 60 * 1000);
    if (timer.unref) timer.unref();
  }

  private async ensureAuthorizedRoom(
    cleanRoom: string,
    sender: string,
    roomToken?: string,
  ): Promise<RoomSignalState | undefined> {
    if (!cleanRoom || !/^[a-z0-9_-]{4,80}$/.test(cleanRoom)) {
      throw new BadRequestException('Invalid video room identifier');
    }

    let room = this.rooms.get(cleanRoom);
    if (this.prisma && (!room?.candidateAccessToken || !room?.interviewerToken)) {
      const interview = await this.prisma.videoInterview.findFirst({
        where: {
          roomName: cleanRoom,
          status: { notIn: ['CANCELLED', 'COMPLETED'] },
        },
        select: { id: true, roomName: true, candidateAccessToken: true },
      });
      if (!interview) {
        throw new NotFoundException('Active video room not found');
      }

      const interviewerToken = computeVideoInterviewerToken(
        interview.id,
        interview.roomName,
      );
      if (!room) {
        if (this.rooms.size >= MAX_ROOMS) {
          this.cleanup();
          if (this.rooms.size >= MAX_ROOMS) {
            const oldestKey = this.rooms.keys().next().value;
            if (oldestKey) this.rooms.delete(oldestKey);
          }
        }
        room = {
          lastActive: Date.now(),
          seq: 0,
          messages: [],
          candidateAccessToken: interview.candidateAccessToken,
          interviewerToken,
        };
        this.rooms.set(cleanRoom, room);
      } else {
        room.candidateAccessToken = interview.candidateAccessToken;
        room.interviewerToken = interviewerToken;
      }
    }

    if (this.prisma && room) {
      const expectedToken =
        sender === 'interviewer'
          ? room.interviewerToken
          : room.candidateAccessToken;
      if (!timingSafeTokenEqual(roomToken, expectedToken)) {
        throw new UnauthorizedException('Invalid video room participant token');
      }
    }

    return room;
  }

  async sendSignal(
    roomId: string,
    sender: string,
    type: string,
    payload: any,
    roomToken?: string,
  ): Promise<{ ok: boolean; id: number }> {
    if (!ALLOWED_SENDERS.has(sender) || !ALLOWED_TYPES.has(type)) {
      throw new BadRequestException('Invalid signal sender or type');
    }
    const cleanRoom = (roomId || '').toLowerCase().trim();
    let room = await this.ensureAuthorizedRoom(cleanRoom, sender, roomToken);
    if (!room) {
      if (this.rooms.size >= MAX_ROOMS) {
        this.cleanup();
        if (this.rooms.size >= MAX_ROOMS) {
          const oldestKey = this.rooms.keys().next().value;
          if (oldestKey) this.rooms.delete(oldestKey);
        }
      }
      room = { lastActive: Date.now(), seq: 0, messages: [] };
      this.rooms.set(cleanRoom, room);
    }

    room.lastActive = Date.now();
    this.pruneExpiredMessages(room, room.lastActive);

    const senderRole = sender as 'interviewer' | 'candidate';
    const senderSessionId =
      payload && typeof payload === 'object' && typeof payload.sessionId === 'string'
        ? payload.sessionId
        : undefined;
    const isReset = Boolean(payload && typeof payload === 'object' && payload.reset);

    if (type === 'ready') {
      const prevSessionId = room.sessions?.[senderRole];
      if (isReset || (senderSessionId && prevSessionId && prevSessionId !== senderSessionId)) {
        this.clearSessionMessages(room, senderRole, prevSessionId);
      } else {
        // Keep only the newest 'ready' heartbeat from this sender
        room.messages = room.messages.filter(
          (m) => !(m.sender === senderRole && m.type === 'ready'),
        );
      }
      if (senderSessionId) {
        room.sessions = { ...(room.sessions ?? {}), [senderRole]: senderSessionId };
      }
    } else if (type === 'bye') {
      const targetDeadSession = senderSessionId || room.sessions?.[senderRole];
      this.clearSessionMessages(room, senderRole, targetDeadSession);
      if (room.sessions && (!senderSessionId || room.sessions[senderRole] === senderSessionId)) {
        delete room.sessions[senderRole];
      }
    }

    room.seq += 1;

    const message: SignalMessage = {
      id: room.seq,
      sender,
      type,
      payload,
      timestamp: room.lastActive,
    };

    room.messages.push(message);

    // Keep the last 150 signaling messages per room
    if (room.messages.length > 150) {
      room.messages.splice(0, room.messages.length - 150);
    }

    return { ok: true, id: message.id };
  }

  async getSignals(
    roomId: string,
    sender: string,
    sinceId = 0,
    roomToken?: string,
  ): Promise<SignalMessage[]> {
    if (!ALLOWED_SENDERS.has(sender)) {
      throw new BadRequestException('Invalid signal sender');
    }
    const cleanRoom = (roomId || '').toLowerCase().trim();
    const room = await this.ensureAuthorizedRoom(cleanRoom, sender, roomToken);
    if (!room) return [];

    const now = Date.now();
    room.lastActive = now;
    this.pruneExpiredMessages(room, now);

    // Filter messages where sender is NOT the requester and message id > sinceId
    return room.messages.filter((m) => m.id > sinceId && m.sender !== sender);
  }

  private isMessageAlive(m: SignalMessage, now: number): boolean {
    const age = now - m.timestamp;
    if (m.type === 'chat') return age < CHAT_TTL_MS;
    if (m.type === 'ready') return age < READY_TTL_MS;
    if (m.type === 'bye') return age < BYE_TTL_MS;
    return age < EPHEMERAL_SIGNAL_TTL_MS;
  }

  private pruneExpiredMessages(room: RoomSignalState, now: number) {
    room.messages = room.messages.filter((m) => this.isMessageAlive(m, now));
  }

  private clearSessionMessages(
    room: RoomSignalState,
    sender: 'interviewer' | 'candidate',
    deadSessionId?: string,
  ) {
    room.messages = room.messages.filter((m) => {
      if (m.type === 'chat') return true;
      if (m.sender === sender) return false;
      if (
        deadSessionId &&
        m.type !== 'ready' &&
        m.payload &&
        typeof m.payload === 'object' &&
        m.payload.targetSessionId === deadSessionId
      ) {
        return false;
      }
      return true;
    });
  }

  clearRoom(roomId: string) {
    const cleanRoom = roomId.toLowerCase().trim();
    this.rooms.delete(cleanRoom);
  }

  private cleanup() {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [roomId, data] of this.rooms.entries()) {
      if (data.lastActive < cutoff) {
        this.rooms.delete(roomId);
      }
    }
  }
}
