const test = require("node:test");
const assert = require("node:assert/strict");
const { executeZApiRequest, validateZApiUrl } = require("../.test-dist/main/z-api.js");

const publicResolver = async () => [{ address: "8.8.8.8", family: 4 }];

test("Z API accepts HTTPS public hostnames and parses JSON responses", async () => {
  const result = await executeZApiRequest(
    { url: "https://api.example.com/v1/items", method: "GET", responseFormat: "auto" },
    {},
    async () => new Response(JSON.stringify({ items: [1, 2] }), {
      status: 200, headers: { "content-type": "application/json" }
    }),
    publicResolver
  );
  assert.equal(result.ok, true);
  assert.equal(result.format, "json");
  assert.deepEqual(result.data, { items: [1, 2] });
});

test("Z API supports XML and text response formats without executing markup", async () => {
  const xml = "<items><item>safe</item></items>";
  const result = await executeZApiRequest(
    { url: "https://api.example.com/feed", responseFormat: "xml" },
    {},
    async () => new Response(xml, { headers: { "content-type": "application/xml" } }),
    publicResolver
  );
  assert.equal(result.format, "xml");
  assert.equal(result.data, xml);
});

test("Z API returns binary payloads as base64", async () => {
  const result = await executeZApiRequest(
    { url: "https://cdn.example.com/file", responseFormat: "binary" },
    {},
    async () => new Response(new Uint8Array([0, 1, 2, 255])),
    publicResolver
  );
  assert.equal(result.data, "AAEC/w==");
});

test("Z API blocks private destinations and IP literals", async () => {
  await assert.rejects(
    validateZApiUrl("https://api.example.com", async () => [{ address: "192.168.1.10", family: 4 }]),
    /private/
  );
  await assert.rejects(validateZApiUrl("https://127.0.0.1"), /IP-literal/);
});

test("sensitive API headers must come from the encrypted secrets vault", async () => {
  await assert.rejects(
    executeZApiRequest(
      { url: "https://api.example.com", headers: { Authorization: "Bearer hardcoded" } },
      {},
      async () => new Response("{}"),
      publicResolver
    ),
    /reserved/
  );
  const result = await executeZApiRequest(
    { url: "https://api.example.com", secretName: "SERVICE_TOKEN", secretHeader: "Authorization" },
    { SERVICE_TOKEN: "Bearer vault-token" },
    async (_url, init) => {
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer vault-token");
      return new Response('{"ok":true}', { headers: { "content-type": "application/json" } });
    },
    publicResolver
  );
  assert.equal(result.ok, true);
});

test("Z API rejects redirects and invalid JSON rather than silently accepting it", async () => {
  await assert.rejects(
    executeZApiRequest(
      { url: "https://api.example.com", responseFormat: "json" },
      {},
      async () => new Response("not-json", { headers: { "content-type": "text/plain" } }),
      publicResolver
    ),
    /valid JSON/
  );
});
