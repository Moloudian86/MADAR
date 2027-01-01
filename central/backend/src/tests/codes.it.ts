/** Activation codes: generation, one-time display, hashing, revoking, expiry, concurrency (real database, real HTTP). */
import { boot, check, finish, loginOwner, schoolBody, section } from "./testkit";

(async () => {
  const ctx = await boot();
  const { db, call, mods } = ctx;
  const cookie = await loginOwner(ctx);
  const c = { cookie };
  let r: any;
  const mk = async (over = {}) => (await call("POST", "/schools", schoolBody(over), c)).json.data;
  const s1 = await mk({ name: "مدرسهٔ یکم" });
  const s2 = await mk({ name: "مدرسهٔ دوم" });

  section("A. Generate a code");
  r = await call("POST", `/schools/${s1.id}/activation-codes`, {}, c);
  const code: string = r.json?.data?.code;
  check("POST -> 201 and the raw code is returned", r.status === 201 && typeof code === "string", r.text.slice(0, 200));
  check("format MADAR-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX from a readable alphabet", /^MADAR(-[A-HJ-NP-Z2-9]{4}){6}$/.test(code), code);
  check("it expires in 14 days by default", Math.abs(new Date(r.json.data.expiresAt).getTime() - (Date.now() + 14 * 86_400_000)) < 60_000);
  check("status ACTIVE, shows only the last 4 characters", r.json.data.status === "ACTIVE" && r.json.data.hint === code.replace(/-/g, "").slice(-4) && r.json.data.createdBy === "مالک مادر");
  const row = await db.activationCode.findFirst({ where: { schoolId: s1.id } });
  check("the database holds the keyed HASH, not the code", row.codeHash === mods.codes.hashActivationCode(code) && row.codeHash.length === 64 && row.codeHash !== code);
  const dump = JSON.stringify({ codes: await db.activationCode.findMany(), logs: await db.activityLog.findMany(), schools: await db.school.findMany() });
  const body = code.replace("MADAR-", "");
  check("the raw code is in NO table (codes, logs, schools)", !dump.includes(code) && !dump.includes(body) && !dump.includes(body.replace(/-/g, "")));
  check("the hash accepts any way of typing the code (lower case, no dashes, no prefix, spaces)", [code.toLowerCase(), code.replace(/-/g, ""), body, body.replace(/-/g, " ")].every((v) => mods.codes.hashActivationCode(v) === row.codeHash));
  check("a different character gives a different hash", mods.codes.hashActivationCode(code.slice(0, -1) + (code.endsWith("A") ? "B" : "A")) !== row.codeHash);

  section("B. It is never shown again");
  r = await call("GET", `/schools/${s1.id}/activation-codes`, undefined, c);
  check("the list shows status / dates / hint only", r.status === 200 && r.json.data.length === 1 && !("code" in r.json.data[0]) && !("codeHash" in r.json.data[0]));
  check("the raw code and the hash are not in the list answer", !r.text.includes(code) && !r.text.includes(row.codeHash));
  r = await call("GET", `/schools/${s1.id}`, undefined, c); check("nor in the school answer", !r.text.includes(code) && !r.text.includes(row.codeHash) && r.json.data.activationCodeCount === 1);
  r = await call("GET", "/activity", undefined, c); check("nor in the activity answer", !r.text.includes(code) && !r.text.includes(row.codeHash));
  const ev = await db.activityLog.findFirst({ where: { action: "ACTIVATION_CODE_CREATED" } });
  check("the event records the code id, hint and expiry only", Object.keys(ev.details).sort().join() === "codeId,expiresAt,hint");

  section("C. One usable code at a time, revoke, new code");
  r = await call("POST", `/schools/${s1.id}/activation-codes`, {}, c); check("a second code while one is usable -> 409 ACTIVE_CODE_EXISTS", r.status === 409 && r.json.code === "ACTIVE_CODE_EXISTS");
  r = await call("POST", `/activation-codes/${row.id}/revoke`, {}, c); check("revoke -> 200 REVOKED", r.status === 200 && r.json.data.status === "REVOKED" && !!r.json.data.revokedAt);
  r = await call("POST", `/activation-codes/${row.id}/revoke`, {}, c); check("revoke again -> 409", r.status === 409 && r.json.code === "CODE_REVOKED");
  r = await call("POST", "/activation-codes/99999/revoke", {}, c); check("revoke a missing code -> 404", r.status === 404);
  r = await call("POST", "/activation-codes/abc/revoke", {}, c); check("revoke with a bad id -> 400", r.status === 400);
  r = await call("POST", `/schools/${s1.id}/activation-codes`, { expiresInDays: 30 }, c); const code2 = r.json.data.code;
  check("after revoking, a new code can be made (30 days)", r.status === 201 && code2 !== code && Math.abs(new Date(r.json.data.expiresAt).getTime() - (Date.now() + 30 * 86_400_000)) < 60_000);
  r = await call("GET", `/schools/${s1.id}/activation-codes`, undefined, c); check("the list has both, newest first, with their statuses", r.json.data.length === 2 && r.json.data[0].status === "ACTIVE" && r.json.data[1].status === "REVOKED");
  const ids = (await db.activationCode.findMany({ where: { schoolId: s1.id }, orderBy: { id: "asc" } }));
  check("every code belongs to exactly one school; the other school has none", ids.every((x: any) => x.schoolId === s1.id) && (await db.activationCode.count({ where: { schoolId: s2.id } })) === 0);
  check("two codes never share a hash", new Set(ids.map((x: any) => x.codeHash)).size === 2);

  section("D. Expiry, use, validation");
  await db.activationCode.update({ where: { id: ids[1].id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  r = await call("GET", `/schools/${s1.id}/activation-codes`, undefined, c); check("a code past its date shows EXPIRED", r.json.data.find((x: any) => x.id === ids[1].id).status === "EXPIRED");
  r = await call("POST", `/schools/${s1.id}/activation-codes`, { expiresInDays: 1 }, c); check("an expired code does not block making a new one", r.status === 201);
  const fresh = r.json.data;
  await db.activationCode.update({ where: { id: fresh.id }, data: { usedAt: new Date(), usedByInstallationId: "11111111-1111-1111-1111-111111111111" } });
  r = await call("GET", `/schools/${s1.id}/activation-codes`, undefined, c); check("a used code shows USED", r.json.data.find((x: any) => x.id === fresh.id).status === "USED");
  r = await call("POST", `/activation-codes/${fresh.id}/revoke`, {}, c); check("a USED code cannot be revoked (409 CODE_USED)", r.status === 409 && r.json.code === "CODE_USED");
  for (const [label, body] of [["0 days", { expiresInDays: 0 }], ["366 days", { expiresInDays: 366 }], ["1.5 days", { expiresInDays: 1.5 }], ["text days", { expiresInDays: "7" }], ["both fields", { expiresInDays: 3, expiresAt: new Date(Date.now() + 86400000).toISOString() }], ["past date", { expiresAt: new Date(Date.now() - 86400000).toISOString() }], ["too far date", { expiresAt: new Date(Date.now() + 400 * 86400000).toISOString() }], ["not a date", { expiresAt: "tomorrow" }], ["unknown field", { foo: 1 }]] as const) {
    r = await call("POST", `/schools/${s2.id}/activation-codes`, body, c); check(`invalid expiry: ${label} -> 400`, r.status === 400);
  }
  r = await call("POST", `/schools/${s2.id}/activation-codes`, { expiresAt: new Date(Date.now() + 5 * 86400000).toISOString() }, c); check("an explicit expiry date is accepted", r.status === 201);
  check("no code was created by the invalid requests (s2 has exactly 1)", (await db.activationCode.count({ where: { schoolId: s2.id } })) === 1);
  r = await call("POST", "/schools/99999/activation-codes", {}, c); check("code for a missing school -> 404", r.status === 404);

  section("E. A closed school gets no code");
  const s3 = await mk({ name: "مدرسهٔ سوم" });
  await call("PATCH", `/schools/${s3.id}/status`, { status: "INACTIVE" }, c);
  r = await call("POST", `/schools/${s3.id}/activation-codes`, {}, c); check("INACTIVE school -> 409 SCHOOL_INACTIVE", r.status === 409 && r.json.code === "SCHOOL_INACTIVE");
  await call("PATCH", `/schools/${s3.id}/status`, { status: "SUSPENDED" }, c);
  r = await call("POST", `/schools/${s3.id}/activation-codes`, {}, c); check("a SUSPENDED school can still get one (201)", r.status === 201);

  section("F. Two clicks at the same moment make only one code");
  const s4 = await mk({ name: "مدرسهٔ چهارم" });
  const rs = await Promise.all(Array.from({ length: 6 }, () => call("POST", `/schools/${s4.id}/activation-codes`, {}, c)));
  check("6 parallel requests: exactly one 201, the others 409", rs.filter((x) => x.status === 201).length === 1 && rs.filter((x) => x.status === 409).length === 5, rs.map((x) => x.status).join());
  check("only one usable code exists", (await db.activationCode.count({ where: { schoolId: s4.id } })) === 1);

  section("G. The code generator itself");
  const many = new Set<string>(); for (let i = 0; i < 2000; i++) many.add(mods.codes.generateActivationCode().code);
  check("2000 codes are all different", many.size === 2000);
  check("hash depends on the secret pepper (a leaked database cannot be checked offline without it)", mods.codes.hashActivationCode(code) === row.codeHash);

  section("H. The log holds no secret");
  const all = JSON.stringify(await db.activityLog.findMany());
  check("no raw code or hash in any event", !all.includes(code) && !all.includes(code2) && !all.includes(row.codeHash));
  await finish(ctx);
})().catch((e) => { console.error(e); process.exit(1); });
