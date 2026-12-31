const assert = require("node:assert/strict");
const { afterEach, beforeEach, describe, mock, test } = require("node:test");
const load = require("./load-ts.cjs");

const { ConnectionError, READ_TIMEOUT_MS, SERVER_WAKING_MESSAGE, sendRequest } =
  load("lib/request.ts");
const { apiClient } = load("lib/api.ts");

const json = (body, status = 200) => Response.json(body, { status });
const hostPage = (status) =>
  new Response("<html>Bad gateway</html>", { status, headers: { "content-type": "text/html" } });
const dropped = () => Promise.reject(new TypeError("fetch failed"));

let answers;
let calls;

/** Runs the timers a request is waiting on until it has finished. */
async function settle(promise) {
  let isDone = false;
  const finished = promise.finally(() => {
    isDone = true;
  });
  finished.catch(() => {});
  for (let i = 0; i < 200 && !isDone; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    if (!isDone) mock.timers.tick(1_000);
  }
  return finished;
}

const originalFetch = globalThis.fetch;

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  answers = [];
  calls = [];
  globalThis.fetch = (url, init) => {
    calls.push({ url, init });
    const answer = answers.shift();
    if (!answer) throw new Error("Unexpected request");
    return answer(init);
  };
});

afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = originalFetch;
});

/** A server that never answers, until the request is given up on. */
const silent = (init) =>
  new Promise((_, reject) => {
    init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });

describe("reads", () => {
  test("are tried again after a dropped connection", async () => {
    answers = [dropped, dropped, async () => json({ id: 1 })];
    assert.deepEqual(await settle(apiClient("/api/v1/mandates")), { id: 1 });
    assert.equal(calls.length, 3);
  });

  test("are tried again while the host wakes the server up", async () => {
    answers = [async () => hostPage(502), async () => json({ id: 1 })];
    assert.deepEqual(await settle(apiClient("/api/v1/mandates")), { id: 1 });
  });

  test("give up after three tries with a message people can act on", async () => {
    answers = [dropped, dropped, dropped];
    await assert.rejects(settle(apiClient("/api/v1/mandates")), (err) => {
      assert.ok(err instanceof ConnectionError);
      assert.match(err.message, /check your internet connection/i);
      return true;
    });

    answers = [1, 2, 3].map(() => async () => hostPage(503));
    await assert.rejects(settle(apiClient("/api/v1/mandates")), {
      message: SERVER_WAKING_MESSAGE,
      status: 503,
    });
  });

  test("stop waiting for a server that never answers", async () => {
    answers = [silent, silent];
    const startedAt = Date.now();
    await assert.rejects(settle(apiClient("/api/v1/mandates")), { reason: "timeout" });
    assert.equal(calls.length, 2);
    assert.ok(Date.now() - startedAt < READ_TIMEOUT_MS * 2 + 5_000);
  });

  test("are not repeated when our server itself said no", async () => {
    answers = [async () => json({ message: "AI is busy" }, 503)];
    await assert.rejects(settle(apiClient("/api/v1/mandates")), { message: "AI is busy", status: 503 });

    answers = [async () => json({ message: "Not found" }, 404)];
    await assert.rejects(settle(apiClient("/api/v1/mandates")), { message: "Not found", status: 404 });
    assert.equal(calls.length, 2);
  });

  test("stop at once when the caller cancels", async () => {
    answers = [silent];
    const controller = new AbortController();
    const request = sendRequest("/x", { signal: controller.signal }, (res) => res.json());
    controller.abort();
    await assert.rejects(settle(request), { name: "AbortError" });
    assert.equal(calls.length, 1);
  });
});

describe("writes", () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
    test(`${method} is sent once, whatever goes wrong`, async () => {
      answers = [dropped];
      await assert.rejects(settle(apiClient("/api/v1/mandates", { method })), {
        reason: "network",
        message: /may have been saved/,
      });
      answers = [async () => hostPage(502)];
      await assert.rejects(settle(apiClient("/api/v1/mandates", { method })), { status: 502 });
      answers = [silent];
      await assert.rejects(settle(apiClient("/api/v1/mandates", { method })), { reason: "timeout" });
      assert.equal(calls.length, 3);
    });
  }
});

test("an empty answer is not an error", async () => {
  answers = [async () => new Response(null, { status: 204 }), async () => new Response("")];
  assert.equal(await settle(apiClient("/x", { method: "DELETE" })), undefined);
  assert.equal(await settle(apiClient("/x")), undefined);
});
