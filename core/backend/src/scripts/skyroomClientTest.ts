/* Unit test of the Skyroom client with a fake web service (no network, no database): npm run skyroom:test */
import { createSkyroomClient, SkyroomError, SkyroomConfig } from "../modules/online-sessions/skyroom.client";

let passed = 0, failed = 0;
const check = (name: string, ok: boolean, detail = "") => { if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? " → " + detail : ""}`); } };
const KEY = "SECRET-KEY-123";
const cfg: SkyroomConfig = { apiKey: KEY, apiUrl: "https://sky.example/skyroom/api", linkTtlSeconds: 900, maxRequestsPerMinute: 5, timeoutMs: 2000 };

type Call = { url: string; body: any };
function fake(handler: (c: Call) => { status?: number; json?: any } | "throw") {
  const calls: Call[] = [];
  const f = (async (url: string, init: any) => {
    const c = { url, body: JSON.parse(init.body) }; calls.push(c);
    const r = handler(c);
    if (r === "throw") throw new Error(`connect ECONNREFUSED ${url}`);
    return { status: r.status ?? 200, json: async () => r.json } as any;
  }) as unknown as typeof fetch;
  return { calls, f };
}
const ok = (result: unknown) => ({ json: { ok: true, result } });

async function main() {
  console.log("A. wire format");
  let t = fake((c) => (c.body.action === "getRooms" ? ok([{ id: 7, name: "class-1" }, { id: "8", title: "T" }, { name: "no id" }]) : ok("https://sky.example/l/abc")));
  let c = createSkyroomClient(cfg, () => t.f);
  const rooms = await c.getRooms();
  check("getRooms: POST {apiUrl}/{key}, action getRooms", t.calls[0].url === `${cfg.apiUrl}/${KEY}` && t.calls[0].body.action === "getRooms");
  check("getRooms keeps only rooms with a numeric id", rooms.length === 2 && rooms[0].id === 7 && rooms[1].id === 8 && rooms[1].name === "T");
  const url = await c.createLoginUrl({ skyroomRoomId: 7, userId: 42, nickname: "علی رضایی", access: 1, ttlSeconds: 5000 });
  const p = t.calls[1].body.params;
  check("createLoginUrl sends room_id, user_id (string), nickname, access, ttl", p.room_id === 7 && p.user_id === "42" && p.nickname === "علی رضایی" && p.access === 1 && Object.keys(p).sort().join() === "access,nickname,room_id,ttl,user_id");
  check("ttl is capped by the configured link life (900) and returned URL is https", p.ttl === 900 && url === "https://sky.example/l/abc");

  console.log("B. ttl never longer than the lesson, never shorter than 60 s");
  t = fake(() => ok("https://sky.example/l/x")); c = createSkyroomClient(cfg, () => t.f);
  await c.createLoginUrl({ skyroomRoomId: 1, userId: 1, nickname: "a", access: 3, ttlSeconds: 300 });
  await c.createLoginUrl({ skyroomRoomId: 1, userId: 2, nickname: "a", access: 3, ttlSeconds: 5 });
  check("300 s left -> ttl 300", t.calls[0].body.params.ttl === 300);
  check("5 s left -> ttl 60 (floor)", t.calls[1].body.params.ttl === 60);

  console.log("C. cache and request sharing (class start with many students)");
  let now = 1_000_000; t = fake(() => ok("https://sky.example/l/u")); c = createSkyroomClient({ ...cfg, maxRequestsPerMinute: 500 }, () => t.f, () => now);
  const a1 = await c.createLoginUrl({ skyroomRoomId: 1, userId: 5, nickname: "x", access: 1, ttlSeconds: 900 });
  const a2 = await c.createLoginUrl({ skyroomRoomId: 1, userId: 5, nickname: "x", access: 1, ttlSeconds: 900 });
  check("same user + room twice -> ONE request", t.calls.length === 1 && a1 === a2);
  await c.createLoginUrl({ skyroomRoomId: 1, userId: 6, nickname: "y", access: 1, ttlSeconds: 900 });
  check("another user -> its own request (a link is personal)", t.calls.length === 2);
  now += 850_000; await c.createLoginUrl({ skyroomRoomId: 1, userId: 5, nickname: "x", access: 1, ttlSeconds: 900 });
  check("a link close to its expiry is not reused -> a fresh one", t.calls.length === 3);
  t = fake(() => ok("https://sky.example/l/p")); c = createSkyroomClient({ ...cfg, maxRequestsPerMinute: 500 }, () => t.f, () => now);
  await Promise.all(Array.from({ length: 20 }, () => c.createLoginUrl({ skyroomRoomId: 1, userId: 9, nickname: "z", access: 1, ttlSeconds: 900 })));
  check("20 identical simultaneous requests share ONE call", t.calls.length === 1);

  console.log("D. request limiter");
  now = 5_000_000; t = fake(() => ok([])); c = createSkyroomClient({ ...cfg, maxRequestsPerMinute: 3 }, () => t.f, () => now);
  await c.getRooms(); await c.getRooms(); await c.getRooms();
  let e: any; try { await c.getRooms(); } catch (x) { e = x; }
  check("the 4th request in a minute is refused locally (RATE_LIMITED) without calling Skyroom", e instanceof SkyroomError && e.kind === "RATE_LIMITED" && t.calls.length === 3);
  now += 61_000; await c.getRooms();
  check("a minute later requests work again", t.calls.length === 4);

  console.log("E. errors: clear, never hidden, never leaking the key");
  t = fake(() => ({ status: 401, json: { ok: false, error_code: 1, error_message: `bad key ${KEY} at https://sky.example/skyroom/api/${KEY}` } }));
  c = createSkyroomClient(cfg, () => t.f);
  let st = await c.status();
  const dump = JSON.stringify(st);
  check("invalid key (401) -> INVALID_KEY with the service's own code", st.configured && !st.ok && st.error?.kind === "INVALID_KEY" && st.error.code === 1 && st.error.httpStatus === 401);
  check("the key and URLs are cleaned out of the service message", !dump.includes(KEY) && !dump.includes("https://") && dump.includes("***"));
  t = fake(() => ({ status: 503, json: { ok: false, error_message: "web service is disabled" } })); c = createSkyroomClient(cfg, () => t.f);
  st = await c.status();
  check("web service disabled (503) -> SERVICE_DISABLED, message passed on", st.error?.kind === "SERVICE_DISABLED" && st.error.serviceMessage === "web service is disabled");
  t = fake(() => "throw"); c = createSkyroomClient(cfg, () => t.f);
  e = undefined; try { await c.createLoginUrl({ skyroomRoomId: 1, userId: 1, nickname: "a", access: 1, ttlSeconds: 600 }); } catch (x) { e = x; }
  check("network failure -> UNREACHABLE and the original error (with the URL = key) is dropped", e instanceof SkyroomError && e.kind === "UNREACHABLE" && !String(e.message + JSON.stringify(e.detail)).includes(KEY));
  t = fake(() => ({ json: { ok: false, error_code: 9, error_message: "room not found" } })); c = createSkyroomClient(cfg, () => t.f);
  e = undefined; try { await c.createLoginUrl({ skyroomRoomId: 1, userId: 1, nickname: "a", access: 1, ttlSeconds: 600 }); } catch (x) { e = x; }
  check("an API error (ok:false) is an error, not a link", e instanceof SkyroomError && e.kind === "API_ERROR" && e.detail?.code === 9);
  t = fake(() => ok("http://insecure/l/1")); c = createSkyroomClient(cfg, () => t.f);
  e = undefined; try { await c.createLoginUrl({ skyroomRoomId: 1, userId: 1, nickname: "a", access: 1, ttlSeconds: 600 }); } catch (x) { e = x; }
  check("a non-https link from the service is refused", e instanceof SkyroomError);
  t = fake(() => ok("https://sky.example/l/1")); c = createSkyroomClient({ ...cfg, apiKey: "" }, () => t.f);
  st = await c.status(); e = undefined; try { await c.getRooms(); } catch (x) { e = x; }
  check("no key: configured=false, no request is ever sent", !st.configured && !c.isConfigured() && e?.kind === "NOT_CONFIGURED" && t.calls.length === 0);
  let failedCall: SkyroomError | undefined; t = fake(() => ({ status: 200, json: { ok: true, result: [] } })); c = createSkyroomClient(cfg, () => t.f);
  st = await c.status();
  check("status ok -> roomCount", st.ok && st.roomCount === 0);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main();
