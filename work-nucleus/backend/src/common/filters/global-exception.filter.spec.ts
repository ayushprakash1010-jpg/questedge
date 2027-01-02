import { Body, Controller, Get, INestApplication, Logger, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as express from 'express';
import { AddressInfo } from 'net';
import { GlobalExceptionFilter } from './global-exception.filter';

@Controller()
class TestController {
  @Post('echo')
  echo(@Body() body: unknown) {
    return body;
  }

  @Get('refused-elsewhere')
  refusedElsewhere() {
    // What the clients of Gemini, Auth0 and others throw when our key is refused
    throw Object.assign(new Error('API key not valid'), { status: 403 });
  }
}

describe('GlobalExceptionFilter', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const module = await Test.createTestingModule({ controllers: [TestController] }).compile();
    app = module.createNestApplication({ bodyParser: false, logger: false });
    app.use(express.json({ limit: '1kb' }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.listen(0);
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  const send = async (body: string, contentType = 'application/json') => {
    const res = await fetch(`${url}/echo`, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    });
    return { status: res.status, body: await res.json() };
  };

  it('accepts a request within the limit', async () => {
    expect(await send('{"note":"short"}')).toEqual({ status: 201, body: { note: 'short' } });
  });

  it('says so when a request is too large', async () => {
    const { status, body } = await send(JSON.stringify({ note: 'x'.repeat(5000) }));
    expect(status).toBe(413);
    expect(body).toMatchObject({
      statusCode: 413,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'This is too large to send. Please shorten the text or use a smaller file.',
      },
    });
  });

  it('answers with a 4xx to a body it cannot read', async () => {
    expect((await send('{not json')).status).toBe(400);
    const { status, body } = await send('{}', 'application/json; charset=unknown');
    expect(status).toBe(415);
    expect(body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('does not blame the caller when another service refuses us', async () => {
    const res = await fetch(`${url}/refused-elsewhere`);
    expect(res.status).toBe(500);
    expect((await res.json()).error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    });
  });
});
