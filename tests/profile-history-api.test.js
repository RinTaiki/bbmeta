import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";

async function withSupabaseFixture(t, onRequest, run) {
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_KEY;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    onRequest(req, res, Buffer.concat(chunks).toString());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  process.env.SUPABASE_URL =
    `http://127.0.0.1:${server.address().port}`;
  process.env.SUPABASE_SERVICE_KEY = "fixture-service-key";

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (priorUrl == null) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = priorUrl;
    if (priorKey == null) delete process.env.SUPABASE_SERVICE_KEY;
    else process.env.SUPABASE_SERVICE_KEY = priorKey;
  });

  await run();
}

function response() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      return this;
    },
  };
}

test("history handler loads and returns snapshots for the requested tag", async (t) => {
  const point = { captured_at: "2026-11-24T12:00:00Z", rank: 12, trophies: 7300 };
  await withSupabaseFixture(
    t,
    (req, res) => {
      const url = new URL(req.url, "http://localhost");
      res.setHeader("Content-Type", "application/json");
      if (url.pathname === "/rest/v1/seasons") {
        res.end("[]");
        return;
      }
      assert.equal(url.pathname, "/rest/v1/player_snapshots");
      assert.equal(url.searchParams.get("player_tag"), "eq.#2RJPCPYQ");
      res.end(JSON.stringify([point]));
    },
    async () => {
      const { default: handler } = await import(
        `../api/history.js?test=${Date.now()}`
      );
      const res = response();
      await handler({ method: "GET", query: { tag: "#2RJPCPYQ" } }, res);

      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.body.points, [point]);
      assert.equal(res.body.summary.count, 1);
    },
  );
});

test("profile visits insert a snapshot with the supported date and column names", async (t) => {
  let inserted;
  await withSupabaseFixture(
    t,
    (req, res, body) => {
      const url = new URL(req.url, "http://localhost");
      res.setHeader("Content-Type", "application/json");
      if (req.method === "GET") {
        res.end("[]");
        return;
      }
      assert.equal(req.method, "POST");
      inserted = JSON.parse(body);
      res.writeHead(201);
      res.end("[]");
    },
    async () => {
      const { default: handler } = await import(
        `../api/track-visit.js?test=${Date.now()}`
      );
      const res = response();
      await handler(
        {
          method: "POST",
          body: {
            tag: "#2RJPCPYQ",
            rank: 12,
            trophies: 7300,
            exp_level: 31,
          },
        },
        res,
      );

      assert.equal(res.statusCode, 200);
      assert.equal(inserted.player_tag, "#2RJPCPYQ");
      assert.equal(inserted.trophies, 7300);
      assert.equal(inserted.exp_level, 31);
      assert.equal("exp_Level" in inserted, false);
    },
  );
});
