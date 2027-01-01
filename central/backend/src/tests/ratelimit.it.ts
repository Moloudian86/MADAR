/** The login rate limit (per address) of MADAR Central. Own file: it uses up the limit of this test server. */
process.env.LOGIN_RATE_LIMIT_MAX = "10"; // set BEFORE the test kit is loaded (hence require below)
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { boot, check, finish, section } = require("./testkit") as typeof import("./testkit");

export {}; // makes this file a module (its names stay local)

(async () => {
  const ctx = await boot();
  const { call } = ctx;
  section("Login rate limit: 10 failed attempts per 15 minutes per address");
  let last: any;
  for (let i = 1; i <= 10; i++) { last = await call("POST", "/auth/login", { username: `nobody${i}`, password: "Wrong-Passw0rd" }); }
  check("the first 10 failed attempts are answered normally (401)", last.status === 401);
  last = await call("POST", "/auth/login", { username: "nobody11", password: "Wrong-Passw0rd" });
  check("the 11th failed attempt is stopped (429)", last.status === 429, String(last.status));
  check("with a clear Persian message", /تلاش/.test(last.json?.message ?? ""));
  await finish(ctx);
})().catch((e) => { console.error(e); process.exit(1); });
