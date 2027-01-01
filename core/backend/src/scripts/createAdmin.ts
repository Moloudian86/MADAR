import readline from "node:readline";
import { prisma } from "../config/prisma";
import { createFirstAdmin } from "../modules/auth/adminBootstrap";

/**
 * Creates the FIRST admin of the school from the terminal:   npm run admin:create
 * Nothing is stored in the code or in a seed. The password is typed without being shown. If an admin already exists, nothing happens.
 */
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const ask = (q: string) => new Promise<string>((res) => rl.question(q, res));

/** Reads a line without echoing it (while typing, nothing - not even stars - is shown). */
function askHidden(q: string): Promise<string> {
  if (!process.stdin.isTTY) return ask(q); // piped input (automatic use): nobody is typing
  return new Promise((resolve) => {
    const out = process.stdout as NodeJS.WriteStream & { write: (s: string) => boolean };
    const original = out.write.bind(out);
    let muted = false;
    out.write = ((chunk: string) => (muted ? true : original(chunk))) as typeof out.write;
    rl.question(q, (answer) => { out.write = original; original("\n"); resolve(answer); });
    muted = true;
  });
}

async function main() {
  if ((await prisma.user.count({ where: { role: "ADMIN" } })) > 0) {
    console.log("در این سیستم از قبل یک مدیر وجود دارد. چیزی ساخته یا تغییر داده نشد.");
    return 1;
  }
  console.log("ساخت اولین مدیر مدرسه (نام کاربری را آزادانه انتخاب کنید)\n");
  const firstName = await ask("نام: ");
  const lastName = await ask("نام خانوادگی: ");
  const username = await ask("نام کاربری (هر نام دلخواه، ۳ تا ۵۰ کاراکتر؛ فارسی/انگلیسی/عدد/. _ -): ");
  const phone = await ask("شمارهٔ موبایل برای تماس (اختیاری؛ Enter = بدون شماره): ");
  const password = await askHidden("رمز عبور (حداقل ۸ کاراکتر، شامل حرف انگلیسی و عدد): ");
  const confirmPassword = await askHidden("تکرار رمز عبور: ");
  const r = await createFirstAdmin(prisma, { firstName, lastName, username, phone, password, confirmPassword });
  if (!r.ok) { console.log(`\nانجام نشد: ${r.message}`); return 1; }
  console.log(`\nمدیر ساخته شد. نام کاربری ورود: ${r.username}`);
  return 0;
}

main()
  .then((code) => { rl.close(); return prisma.$disconnect().then(() => process.exit(code)); })
  .catch(async (e) => { rl.close(); console.error("خطا:", e instanceof Error ? e.message : "نامشخص"); await prisma.$disconnect(); process.exit(1); });
