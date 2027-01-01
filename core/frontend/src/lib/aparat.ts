// Copy of backend/src/modules/video-library/videoLibrary.rules.ts (pure code). It only gives instant feedback in the form; the SERVER checks again and is the authority.
/**
 * Aparat rules (pure code, no imports -> easy to test).
 *
 * The school never stores video files and never stores the text the teacher pasted. From any accepted input we keep ONLY the
 * Aparat video id ("hash"), and the player address is REBUILT here from the official pattern. So even a hostile paste can never
 * put HTML, JavaScript or another website into a page of the school.
 *
 * Accepted input (anything else is refused):
 *   1. the bare id                       zjd7q4k
 *   2. share link                        https://www.aparat.com/v/zjd7q4k   (aparat.com / www.aparat.com, https only)
 *   3. official player link              https://www.aparat.com/video/video/embed/videohash/zjd7q4k/vt/frame
 *   4. the official embed code           ONE <iframe src="(3)" ...></iframe> and nothing else around it
 */

export const APARAT_HOSTS = ["www.aparat.com", "aparat.com"] as const;
const ID = /^[A-Za-z0-9]{3,30}$/;

export function aparatEmbedUrl(hash: string): string {
  return `https://www.aparat.com/video/video/embed/videohash/${hash}/vt/frame`;
}
export function aparatWatchUrl(hash: string): string {
  return `https://www.aparat.com/v/${hash}`;
}

/** Takes an address (https:, http: or protocol-relative) and returns the video id, or null if it is not an official Aparat video address. */
function hashFromUrl(raw: string): string | null {
  let value = raw.trim();
  if (value.startsWith("//")) value = "https:" + value;
  let u: URL;
  try { u = new URL(value); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null; // old embed codes still carry http
  if (u.username || u.password || u.port) return null;
  if (!(APARAT_HOSTS as readonly string[]).includes(u.hostname.toLowerCase())) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  // /v/<id>   (a trailing title part is allowed: /v/<id>/<slug>)
  if (parts[0] === "v" && parts.length >= 2 && ID.test(parts[1])) return parts[1];
  // /video/video/embed/videohash/<id>/vt/frame   (the /vt/frame tail may be missing)
  if (parts[0] === "video" && parts[1] === "video" && parts[2] === "embed" && parts[3] === "videohash" && parts.length >= 5 && ID.test(parts[4])) return parts[4];
  return null;
}

export type AparatParse = { ok: true; hash: string } | { ok: false; error: string };

export function parseAparatInput(input: string): AparatParse {
  const text = (input ?? "").trim();
  if (!text) return { ok: false, error: "لینک یا کد جاسازی آپارات را وارد کنید" };
  if (text.length > 2000) return { ok: false, error: "ورودی بیش از حد طولانی است" };

  if (text.startsWith("<")) {
    // The embed code: exactly one <iframe ...></iframe>. Any other tag, script, or text around it => refused.
    const m = /^<iframe\b([^<>]*)>\s*<\/iframe>$/i.exec(text);
    if (!m) return { ok: false, error: "فقط کد رسمی جاسازی (iframe) آپارات پذیرفته می‌شود" };
    const attrs = m[1];
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let src: string | null = null;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrs))) {
      const name = a[1].toLowerCase();
      const val = a[2] ?? a[3] ?? a[4] ?? "";
      if (name.startsWith("on")) return { ok: false, error: "کد جاسازی شامل ویژگی‌های غیرمجاز است" };
      if (name === "srcdoc") return { ok: false, error: "کد جاسازی شامل ویژگی‌های غیرمجاز است" };
      if (name === "src") src = val;
    }
    if (!src) return { ok: false, error: "آدرس (src) در کد جاسازی پیدا نشد" };
    const h = hashFromUrl(src.replace(/&amp;/g, "&"));
    return h ? { ok: true, hash: h } : { ok: false, error: "آدرس کد جاسازی، آدرس رسمی ویدئوی آپارات نیست" };
  }

  if (/^https?:\/\/|^\/\//i.test(text) || /^(www\.)?aparat\.com/i.test(text)) {
    const withScheme = /^(www\.)?aparat\.com/i.test(text) ? "https://" + text : text;
    const h = hashFromUrl(withScheme);
    return h ? { ok: true, hash: h } : { ok: false, error: "این آدرس، لینک ویدئوی آپارات نیست" };
  }

  if (ID.test(text)) return { ok: true, hash: text };
  return { ok: false, error: "لینک ویدئوی آپارات، کد جاسازی رسمی یا شناسهٔ ویدئو را وارد کنید" };
}
