/** With NODE_ENV=production the login cookie must be Secure. */
process.env.TEST_NODE_ENV = "production"; // must be set BEFORE the test kit is loaded (hence require below, not import)
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PASSWORD, boot, check, finish, section } = require("./testkit") as typeof import("./testkit");

export {}; // makes this file a module (its names stay local)

(async () => {
  const ctx = await boot();
  section("Production mode");
  await ctx.mods.accounts.createFirstOwner({ username: "owner", displayName: "مالک", password: PASSWORD });
  const r = await ctx.call("POST", "/auth/login", { username: "owner", password: PASSWORD });
  const c = r.setCookie.find((x) => x.startsWith("madar_central_token=")) ?? "";
  check("login works", r.status === 200);
  check("the cookie is HttpOnly + Secure + SameSite=Strict", /HttpOnly/i.test(c) && /Secure/i.test(c) && /SameSite=Strict/i.test(c), c);
  await finish(ctx);
})().catch((e) => { console.error(e); process.exit(1); });
