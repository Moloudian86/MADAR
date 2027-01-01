/** Owner authentication and access control of MADAR Central (real database, real HTTP). */
import jwt from "jsonwebtoken";
import { B, PASSWORD, boot, check, finish, loginOwner, section } from "./testkit";

(async () => {
  const ctx = await boot();
  const { db, call, mods } = ctx;
  let r;

  section("A. The owner account exists only through the terminal service");
  for (const p of ["/auth/register", "/auth/signup", "/owners", "/users", "/auth/owner"]) { r = await call("POST", p, { username: "hacker", password: PASSWORD }); check(`no public sign-up: POST ${p} -> 404 (${r.status})`, r.status === 404 || r.status === 401); }
  check("nobody exists yet (no built-in account)", (await db.ownerUser.count()) === 0);
  let e: any = null; try { await mods.accounts.createFirstOwner({ username: "ab", displayName: "x", password: PASSWORD }); } catch (x) { e = x; }
  check("a too short username is refused", !!e);
  for (const bad of ["short1", "onlyletterspassword", "1234567890123"]) { e = null; try { await mods.accounts.createFirstOwner({ username: "owner", displayName: "مالک", password: bad }); } catch (x) { e = x; } check(`weak password "${bad}" is refused`, !!e); }
  check("nothing was created by the refusals", (await db.ownerUser.count()) === 0);
  const cookie = await loginOwner(ctx);
  const row = await db.ownerUser.findFirst();
  check("the password is stored only as a bcrypt hash", row.passwordHash.startsWith("$2") && !row.passwordHash.includes(PASSWORD));
  e = null; try { await mods.accounts.createFirstOwner({ username: "second", displayName: "دوم", password: PASSWORD }); } catch (x) { e = x; }
  check("a second account cannot be created with the first-owner command (409)", e?.statusCode === 409);

  section("B. Login and the cookie");
  r = await call("POST", "/auth/login", { username: "owner", password: PASSWORD });
  const sc = r.setCookie.find((c) => c.startsWith("madar_central_token=")) ?? "";
  check("login works (200) and does not put the token in the body", r.status === 200 && r.json.data.owner.username === "owner" && !r.text.includes(sc.split(";")[0].split("=")[1]));
  check("cookie is HttpOnly, SameSite=Strict, Path=/ (not Secure outside production)", /HttpOnly/i.test(sc) && /SameSite=Strict/i.test(sc) && /Path=\//i.test(sc) && !/Secure/i.test(sc), sc);
  check("the response never contains the password hash", !r.text.includes("$2"));
  r = await call("GET", "/auth/me", undefined, { cookie }); check("GET /auth/me with the cookie -> 200", r.status === 200 && r.json.data.owner.displayName === "مالک مادر");
  r = await call("GET", "/auth/me"); check("GET /auth/me without cookie -> 401", r.status === 401);
  r = await call("GET", "/auth/me", undefined, { cookie: "madar_central_token=garbage" }); check("a garbage cookie -> 401", r.status === 401);
  r = await call("POST", "/auth/logout", undefined, { cookie }); check("logout clears the cookie", r.status === 200 && r.setCookie.some((c) => c.startsWith("madar_central_token=;") && /Expires=Thu, 01 Jan 1970/i.test(c)));

  section("C. Wrong credentials give one uniform answer");
  const wrong = await call("POST", "/auth/login", { username: "owner", password: "Wrong-Passw0rd" });
  const unknown = await call("POST", "/auth/login", { username: "nobody", password: "Wrong-Passw0rd" });
  check("wrong password -> 401", wrong.status === 401 && wrong.setCookie.length === 0);
  check("unknown user -> the SAME status and message (no hint which usernames exist)", unknown.status === 401 && unknown.json.message === wrong.json.message);
  for (const [label, body] of [["missing password", { username: "owner" }], ["missing username", { password: "x" }], ["empty body", {}], ["extra field", { username: "owner", password: PASSWORD, role: "ADMIN" }], ["username too long", { username: "x".repeat(60), password: "x" }]] as const) { r = await call("POST", "/auth/login", body); check(`validation: ${label} -> 400`, r.status === 400); }
  r = await call("POST", "/auth/login", undefined, { raw: "{not json" }); check("broken JSON -> 400", r.status === 400);

  section("D. Lock after 5 wrong passwords");
  await db.ownerUser.update({ where: { id: row.id }, data: { failedLoginCount: 0, lockedUntil: null } });
  for (let i = 0; i < 5; i++) await call("POST", "/auth/login", { username: "owner", password: "Wrong-Passw0rd" });
  const locked = await db.ownerUser.findUnique({ where: { id: row.id } });
  check("the account is locked for ~15 minutes", !!locked.lockedUntil && locked.lockedUntil.getTime() - Date.now() > 14 * 60_000 && locked.lockedUntil.getTime() - Date.now() <= 15 * 60_000 + 2000);
  r = await call("POST", "/auth/login", { username: "owner", password: PASSWORD }); check("even the CORRECT password is refused while locked (401, same message)", r.status === 401 && r.json.message === wrong.json.message);
  await db.ownerUser.update({ where: { id: row.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
  r = await call("POST", "/auth/login", { username: "owner", password: PASSWORD }); check("after the lock time passes the correct password works again", r.status === 200);
  check("and the counters are reset", (await db.ownerUser.findUnique({ where: { id: row.id } })).failedLoginCount === 0);

  section("E. Every management API needs the owner's login");
  const cookie2 = (r.setCookie.find((c: string) => c.startsWith("madar_central_token=")) ?? "").split(";")[0];
  const guarded: [string, string, unknown?][] = [
    ["GET", "/dashboard"], ["GET", "/catalog/modules"], ["GET", "/schools"], ["POST", "/schools", {}], ["GET", "/schools/1"], ["PUT", "/schools/1", {}], ["PATCH", "/schools/1/status", {}],
    ["GET", "/schools/1/subscription"], ["PUT", "/schools/1/subscription", {}], ["GET", "/schools/1/features"], ["PUT", "/schools/1/features", {}],
    ["GET", "/schools/1/activation-codes"], ["POST", "/schools/1/activation-codes", {}], ["POST", "/activation-codes/1/revoke", {}], ["GET", "/activity"],
  ];
  for (const [m, p, b] of guarded) { r = await call(m, p, b); check(`${m} ${p} without login -> 401`, r.status === 401); }
  r = await call("GET", "/dashboard", undefined, { cookie: cookie2 }); check("the same API with the login -> 200", r.status === 200);

  section("F. A MADAR School login (or any other token) is worth nothing here");
  const schoolStyle = jwt.sign({ id: 1, role: "ADMIN", passwordChangedAt: null }, "dev-secret-change-me", { expiresIn: "7d" });
  r = await call("GET", "/dashboard", undefined, { cookie: `farhang_token=${schoolStyle}` }); check("the School cookie name (farhang_token) is ignored -> 401", r.status === 401);
  r = await call("GET", "/dashboard", undefined, { cookie: `madar_central_token=${schoolStyle}` }); check("a School-signed token in Central's cookie -> 401", r.status === 401);
  const foreign = jwt.sign({ pc: 0 }, "another-secret-another-secret-another-0000", { subject: String(row.id), issuer: "madar-central", audience: "madar-central-owner", expiresIn: "1h" });
  r = await call("GET", "/dashboard", undefined, { cookie: `madar_central_token=${foreign}` }); check("a token signed with another secret -> 401", r.status === 401);
  const noAud = jwt.sign({ pc: 0 }, process.env.CENTRAL_JWT_SECRET!, { subject: String(row.id), expiresIn: "1h" });
  r = await call("GET", "/dashboard", undefined, { cookie: `madar_central_token=${noAud}` }); check("a token without Central's issuer/audience -> 401", r.status === 401);
  const expired = jwt.sign({ pc: 0 }, process.env.CENTRAL_JWT_SECRET!, { subject: String(row.id), issuer: "madar-central", audience: "madar-central-owner", expiresIn: -10 });
  r = await call("GET", "/dashboard", undefined, { cookie: `madar_central_token=${expired}` }); check("an expired token -> 401", r.status === 401);
  const none = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url") + "." + Buffer.from(JSON.stringify({ sub: String(row.id), iss: "madar-central", aud: "madar-central-owner", exp: Math.floor(Date.now() / 1000) + 3600, pc: 0 })).toString("base64url") + ".";
  r = await call("GET", "/dashboard", undefined, { cookie: `madar_central_token=${none}` }); check("an unsigned (alg=none) token -> 401", r.status === 401);
  r = await call("GET", "/dashboard"); check("no token at all -> 401", r.status === 401);

  section("G. Disabled account, new password");
  await db.ownerUser.update({ where: { id: row.id }, data: { isActive: false } });
  r = await call("GET", "/dashboard", undefined, { cookie: cookie2 }); check("a valid cookie of a DISABLED owner -> 401", r.status === 401);
  r = await call("POST", "/auth/login", { username: "owner", password: PASSWORD }); check("a disabled owner cannot log in", r.status === 401);
  await db.ownerUser.update({ where: { id: row.id }, data: { isActive: true } });
  r = await call("GET", "/dashboard", undefined, { cookie: cookie2 }); check("re-enabled: the cookie works again", r.status === 200);
  await new Promise((s) => setTimeout(s, 1100));
  await mods.accounts.resetOwnerPassword("owner", "N3w-Passw0rd-xyz");
  r = await call("GET", "/dashboard", undefined, { cookie: cookie2 }); check("after a password reset every OLD login stops working", r.status === 401);
  r = await call("POST", "/auth/login", { username: "owner", password: PASSWORD }); check("the old password no longer works", r.status === 401);
  r = await call("POST", "/auth/login", { username: "OWNER ", password: "N3w-Passw0rd-xyz" }); check("the new password works (username is case-insensitive / trimmed)", r.status === 200);
  e = null; try { await mods.accounts.resetOwnerPassword("owner", "weak"); } catch (x) { e = x; } check("reset refuses a weak password", !!e);
  e = null; try { await mods.accounts.resetOwnerPassword("ghost", "N3w-Passw0rd-xyz"); } catch (x) { e = x; } check("reset of an unknown user -> 404", e?.statusCode === 404);

  section("H. Cross-site requests are refused");
  const good = (await call("POST", "/auth/login", { username: "owner", password: "N3w-Passw0rd-xyz" })).setCookie.find((c: string) => c.startsWith("madar_central_token="))!.split(";")[0];
  r = await call("POST", "/schools", { name: "دبستان", phone: "02112345678", contactName: "مسئول" }, { cookie: good, origin: "https://evil.example" }); check("a change request from another website (Origin) -> 403 BAD_ORIGIN", r.status === 403 && r.json.code === "BAD_ORIGIN");
  r = await call("POST", "/schools", { name: "دبستان", phone: "02112345678", contactName: "مسئول" }, { cookie: good, referer: "https://evil.example/page" }); check("... or from another Referer -> 403", r.status === 403);
  r = await call("POST", "/auth/login", { username: "owner", password: "N3w-Passw0rd-xyz" }, { origin: "https://evil.example" }); check("login from another website -> 403", r.status === 403);
  r = await call("POST", "/schools", { name: "دبستان", phone: "02112345678", contactName: "مسئول" }, { cookie: good, origin: "http://localhost:5174" }); check("the Central website's own origin is accepted (201)", r.status === 201);
  check("the refused requests created nothing (1 school)", (await db.school.count()) === 1);
  r = await call("GET", "/dashboard", undefined, { cookie: good, origin: "https://evil.example" }); check("reading (GET) is not affected by the origin rule", r.status === 200);
  r = await call("OPTIONS", "/schools"); check("preflight does not crash (204)", r.status === 204 || r.status === 200);

  section("I. Health and unknown addresses");
  r = await call("GET", "/health"); check("GET /health is public (200)", r.status === 200);
  r = await call("GET", "/health/db"); check("GET /health/db works (200)", r.status === 200);
  r = await call("GET", "/nothing-here"); check("an unknown address -> 401 (needs login first) or 404", r.status === 401 || r.status === 404);
  r = await call("GET", "/nothing-here", undefined, { cookie: good }); check("an unknown address with login -> 404 JSON", r.status === 404 && r.json?.success === false);

  void B;
  await finish(ctx);
})().catch((e) => { console.error(e); process.exit(1); });
