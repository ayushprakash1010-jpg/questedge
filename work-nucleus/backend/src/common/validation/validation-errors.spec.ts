import { ArgumentsHost, ConflictException, ValidationPipe } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsString, MinLength, ValidateNested } from 'class-validator';
import { GlobalExceptionFilter } from '../filters/global-exception.filter';
import { validationException } from './validation-errors';

class ItemDto {
  @IsString()
  title!: string;
}
class FormDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsInt()
  age!: number;

  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items!: ItemDto[];
}

/** The same settings as main.ts. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  exceptionFactory: validationException,
});

/** What the API answers when a request fails with this error. */
function answer(error: unknown) {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  new GlobalExceptionFilter().catch(error, {
    switchToHttp: () => ({ getResponse: () => ({ status }), getRequest: () => ({ headers: {} }) }),
  } as unknown as ArgumentsHost);
  return { status: (status.mock.calls as any)[0][0], ...json.mock.calls[0][0].error };
}
const submit = (form: object) =>
  pipe.transform(form, { type: 'body', metatype: FormDto }).then(
    () => null,
    (error) => answer(error),
  );

describe('validation errors', () => {
  it('lists every field that is wrong, in the message and by field', async () => {
    const error = await submit({ email: 'nope', password: 'short', age: 'x', items: [] });

    expect(error).toMatchObject({ status: 400, code: 'BAD_REQUEST' });
    expect(error.message).toBe(
      'email must be an email; password must be longer than or equal to 8 characters; age must be an integer number',
    );
    expect(error.fields).toEqual([
      { field: 'email', messages: ['email must be an email'] },
      { field: 'password', messages: ['password must be longer than or equal to 8 characters'] },
      { field: 'age', messages: ['age must be an integer number'] },
    ]);
  });

  it('says where a problem inside a list is', async () => {
    const error = await submit({
      email: 'asha@example.com',
      password: 'long enough',
      age: 3,
      items: [{ title: 'ok' }, { title: 5 }],
    });
    expect(error.message).toBe('items.1.title must be a string');
    expect(error.fields).toEqual([
      { field: 'items.1.title', messages: ['title must be a string'] },
    ]);
  });

  it('never repeats what was submitted', async () => {
    const error = await submit({ email: 'secret-value', password: 'secret', age: 'secret', extra: 'secret' });
    expect(JSON.stringify(error)).not.toContain('secret');
    expect(error.message).toContain('property extra should not exist');
  });

  it('accepts a valid form, and leaves other errors as they were', async () => {
    expect(await submit({ email: 'asha@example.com', password: 'long enough', age: 3, items: [] })).toBeNull();
    const conflict = answer(new ConflictException('You have already applied'));
    expect(conflict).toMatchObject({ status: 409, message: 'You have already applied' });
    expect(conflict).not.toHaveProperty('fields');
  });
});
