import readline from "node:readline";

/**
 * Questions for the terminal scripts. In a real terminal the password is typed without being shown.
 * When the answers are piped in (automation), the lines are read one by one.
 */
export function createPrompter() {
  const tty = !!process.stdin.isTTY;
  const rl = readline.createInterface({ input: process.stdin, output: tty ? process.stdout : undefined, terminal: tty });
  const lines = rl[Symbol.asyncIterator]();
  const piped = async (q: string) => { process.stdout.write(q); const r = await lines.next(); process.stdout.write("\n"); return r.done ? "" : String(r.value); };
  const ask = (q: string) => (tty ? new Promise<string>((res) => rl.question(q, res)) : piped(q));
  const askHidden = (q: string): Promise<string> => {
    if (!tty) return piped(q);
    return new Promise((resolve) => {
      const out = process.stdout;
      const original = out.write.bind(out) as (chunk: string) => boolean;
      let muted = false;
      out.write = ((chunk: string) => (muted ? true : original(chunk))) as typeof out.write;
      rl.question(q, (answer) => { out.write = original as typeof out.write; original("\n"); resolve(answer); });
      muted = true;
    });
  };
  return { ask, askHidden, close: () => rl.close() };
}
