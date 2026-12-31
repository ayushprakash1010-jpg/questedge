import { BadRequestException, ValidationError } from '@nestjs/common';

export interface FieldErrors {
  /** Path of the field in the request, such as "email" or "items.0.name". */
  field: string;
  messages: string[];
}

/** Lists every field that failed, with all of its messages. Submitted values are never included. */
export function listFieldErrors(errors: ValidationError[], parent = ''): FieldErrors[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const messages = Object.values(error.constraints ?? {});
    return [
      ...(messages.length > 0 ? [{ field, messages }] : []),
      ...listFieldErrors(error.children ?? [], field),
    ];
  });
}

/** For ValidationPipe: the usual list of messages, plus which field each one belongs to. */
export function validationException(errors: ValidationError[]): BadRequestException {
  const fields = listFieldErrors(errors);
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    // Messages name the field but not the object it sits in, so nested ones get that in front
    message: fields.flatMap(({ field, messages }) => {
      const parent = field.includes('.') ? `${field.slice(0, field.lastIndexOf('.'))}.` : '';
      return messages.map((message) => `${parent}${message}`);
    }),
    fields,
  });
}
