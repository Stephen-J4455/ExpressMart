import test from "node:test";
import assert from "node:assert/strict";
import {
  createDraftCache,
  runProductCreationAgent,
} from "../src/services/productCreationAgent.js";

const run = (options) =>
  runProductCreationAgent({
    prepare: () => "photo",
    signal: new AbortController().signal,
    onEvent() {},
    delay: async () => {},
    ...options,
  });

test("an edge failure does not restart provider retries", async () => {
  let calls = 0;
  await assert.rejects(
    run({
      request() {
        calls++;
        return { success: false, error: "provider exhausted" };
      },
    }),
    /provider exhausted/,
  );
  assert.equal(calls, 1);
});

test("transport retries stop after one retry", async () => {
  let calls = 0;
  await assert.rejects(
    run({
      request() {
        calls++;
        throw new Error("offline");
      },
    }),
    /offline/,
  );
  assert.equal(calls, 2);
});

test("invalid draft retries once with the prepared image", async () => {
  let prepared = 0;
  let calls = 0;
  const product = {
    title: "Hat",
    description: "Blue hat",
    category: "Clothing",
    tags: [],
    specifications: [],
  };
  assert.equal(
    await run({
      prepare() {
        prepared++;
        return "photo";
      },
      request() {
        return { success: true, product: calls++ ? product : {} };
      },
    }),
    product,
  );
  assert.equal(prepared, 1);
});

test("cancellation stops the active request", async () => {
  const controller = new AbortController();
  await assert.rejects(
    run({
      signal: controller.signal,
      request(_, signal) {
        controller.abort();
        assert.ok(signal.aborted);
      },
    }),
    { name: "AbortError" },
  );
});

import {
  productEvents,
  readVisionStream,
} from "../supabase/functions/_shared/productStream.ts";

test("recent draft is scoped to the same photo and categories, without inventory", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const cache = createDraftCache();
  const draft = {
    title: "Hat",
    description: "Blue hat",
    category: "Clothing",
    tags: [],
    specifications: [],
  };
  cache.save("photo", "clothes", { ...draft, quantity: 10, price: 22 });
  assert.deepEqual(cache.read("photo", "clothes"), draft);
  assert.equal(createDraftCache().read("photo", "clothes"), null);
  assert.equal(cache.read("photo", "other"), null);
  assert.equal(cache.read("other", "clothes"), null);
  t.mock.timers.tick(300000);
  assert.equal(cache.read("photo", "clothes"), null);
});

test("split SSE bytes produce complete preview fields before final JSON", async () => {
  const title = 'Blue "café" cup';
  const chunks = [
    '{"title":',
    JSON.stringify(title),
    ',"category":"Kitchen",',
    '"description":"Blue mug"',
    ',"tags":[],"specifications":[]}',
  ];
  const data = chunks.map((content) =>
    "data: " +
    JSON.stringify({ model: "vision", choices: [{ delta: { content } }] }) +
    "\r\n\r\n"
  ).join("");
  const response = new Response(
    new ReadableStream({
      start(controller) {
        for (
          const byte of new TextEncoder().encode(data + "data: [DONE]\n\n")
        ) {
          controller.enqueue(Uint8Array.of(byte));
        }
        controller.close();
      },
    }),
  );
  const previews = [];
  const result = await readVisionStream(
    response,
    (fields) => previews.push(fields),
  );
  assert.deepEqual(previews, [{ title }, { title, category: "Kitchen" }, {
    title,
    category: "Kitchen",
    description: "Blue mug",
  }]);
  assert.equal(result.choices[0].message.content, chunks.join(""));
  assert.equal(result.model, "vision");
});

test("provider errors never become completed drafts", async () => {
  await assert.rejects(
    readVisionStream(new Response('data: {"error":"failed"}\n'), () => {}),
  );
  const result = await Array.fromAsync(
    productEvents(new Response(': ping\ndata: {"result":{"success":false}}')),
  );
  assert.deepEqual(result, [{ result: { success: false } }]);
});

import { draftFailureMessage } from "../src/services/productCreationAgent.js";
test("rate limits give a retry message without exposing provider payloads", () => {
  const message = draftFailureMessage(new Error('Vision model error (429): private payload'));
  assert.match(message, /Try again in a minute/);
  assert.doesNotMatch(message, /private payload/);
});
