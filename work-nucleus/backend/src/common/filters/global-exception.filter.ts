import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { reportServerError } from '../monitoring/sentry';
import { FieldErrors } from '../validation/validation-errors';

/**
 * True when Express could not read a request, for example because it is too large. Express marks
 * these errors with `expose`. An error from another service can have a 4xx status too, but that
 * one is for us to fix, not for the person who called.
 */
function isUnreadableRequest(error: unknown): error is Error & { status: number } {
  const { status, expose } = (error ?? {}) as { status?: unknown; expose?: unknown };
  return expose === true && typeof status === 'number' && status >= 400 && status < 500;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<any>();

    const requestId =
      request?.id || (request?.headers?.['x-request-id'] as string) || undefined;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred';
    let details: any = undefined;
    let fields: FieldErrors[] | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object') {
        const raw = (res as any).message || message;
        // Validation sends one message for each problem. Show them all, not only the first
        message = Array.isArray(raw) ? raw.join('; ') : raw;
        details = (res as any).details || res;
        fields = (res as any).fields;
      }
      code = this.getCodeFromStatus(status);
    } else if (isUnreadableRequest(exception)) {
      status = exception.status;
      code = this.getCodeFromStatus(status);
      message =
        status === HttpStatus.PAYLOAD_TOO_LARGE
          ? 'This is too large to send. Please shorten the text or use a smaller file.'
          : exception.message;
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002':
          status = HttpStatus.CONFLICT;
          code = 'DUPLICATE_ENTRY';
          message = 'A record with this data already exists';
          break;
        case 'P2025':
          status = HttpStatus.NOT_FOUND;
          code = 'NOT_FOUND';
          message = 'Record not found';
          break;
        case 'P2003':
          status = HttpStatus.BAD_REQUEST;
          code = 'FOREIGN_KEY_ERROR';
          message = 'Referenced record does not exist';
          break;
        default:
          code = 'DATABASE_ERROR';
          message = 'A database error occurred';
      }
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      status = HttpStatus.BAD_REQUEST;
      code = 'VALIDATION_ERROR';
      message = 'Invalid data provided';
    }

    if (status >= 500) {
      this.logger.error(
        `[${requestId || 'no-id'}] ${code}: ${message}`,
        exception instanceof Error ? exception.stack : undefined,
      );
      reportServerError(exception, requestId);
    }

    response.status(status).json({
      error: {
        code,
        message,
        ...(fields?.length ? { fields } : {}),
        ...(details ? { details } : {}),
      },
      statusCode: status,
      ...(requestId ? { requestId } : {}),
      timestamp: new Date().toISOString(),
    });
  }

  private getCodeFromStatus(status: number): string {
    switch (status) {
      case 400:
        return 'BAD_REQUEST';
      case 401:
        return 'UNAUTHORIZED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 409:
        return 'CONFLICT';
      case 413:
        return 'PAYLOAD_TOO_LARGE';
      case 415:
        return 'UNSUPPORTED_MEDIA_TYPE';
      case 429:
        return 'TOO_MANY_REQUESTS';
      default:
        return 'ERROR';
    }
  }
}
