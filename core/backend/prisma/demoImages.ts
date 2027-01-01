import fs from "fs";
import path from "path";

/**
 * Neutral placeholder pictures for the sample content of the seed (no real school, no real people).
 * The seed writes them into backend/uploads ONLY when a file with that name does not exist yet; it never overwrites or deletes anything.
 * An installation replaces them with its own pictures from the admin panel.
 */
interface Art { file: string; hue: number; shape: "building" | "ball" | "book" | "board" | "tree" | "stage" }
export const DEMO_ARTS: Art[] = [
  { file: "demo-school.svg", hue: 215, shape: "building" },
  { file: "demo-classroom.svg", hue: 170, shape: "board" },
  { file: "demo-library.svg", hue: 28, shape: "book" },
  { file: "demo-reading.svg", hue: 340, shape: "book" },
  { file: "demo-sports.svg", hue: 140, shape: "ball" },
  { file: "demo-yard.svg", hue: 100, shape: "tree" },
  { file: "demo-hall.svg", hue: 265, shape: "stage" },
  { file: "demo-chess.svg", hue: 200, shape: "board" },
  { file: "demo-trip.svg", hue: 85, shape: "tree" },
];

function svg({ hue, shape }: Art): string {
  const c1 = `hsl(${hue} 55% 88%)`, c2 = `hsl(${(hue + 35) % 360} 60% 72%)`, ink = `hsl(${hue} 45% 28%)`, soft = `hsl(${hue} 50% 96%)`;
  const glyph: Record<Art["shape"], string> = {
    building: `<rect x="420" y="330" width="360" height="270" rx="8" fill="${ink}"/><path d="M390 330 600 210 810 330Z" fill="${ink}"/><rect x="560" y="470" width="80" height="130" fill="${soft}"/><rect x="460" y="380" width="60" height="60" fill="${soft}"/><rect x="680" y="380" width="60" height="60" fill="${soft}"/>`,
    ball: `<circle cx="600" cy="400" r="150" fill="${soft}" stroke="${ink}" stroke-width="14"/><path d="M600 300 665 350 640 430H560L535 350Z" fill="${ink}"/>`,
    book: `<path d="M600 290C520 250 420 250 340 290V560C420 520 520 520 600 560 680 520 780 520 860 560V290C780 250 680 250 600 290Z" fill="${soft}" stroke="${ink}" stroke-width="14" stroke-linejoin="round"/><path d="M600 290V560" stroke="${ink}" stroke-width="14"/>`,
    board: `<rect x="360" y="270" width="480" height="300" rx="16" fill="${ink}"/><rect x="390" y="300" width="420" height="240" rx="6" fill="${soft}"/><path d="M430 360H620M430 410H740M430 460H560" stroke="${ink}" stroke-width="12" stroke-linecap="round"/>`,
    tree: `<rect x="580" y="430" width="40" height="150" fill="${ink}"/><circle cx="600" cy="360" r="120" fill="${ink}"/><circle cx="520" cy="420" r="70" fill="${ink}"/><circle cx="680" cy="420" r="70" fill="${ink}"/>`,
    stage: `<path d="M330 560V300C330 260 370 240 420 240H780C830 240 870 260 870 300V560Z" fill="${ink}"/><path d="M420 560 470 300H730L780 560Z" fill="${soft}"/><circle cx="600" cy="420" r="46" fill="${c2}"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" width="1200" height="800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="1200" height="800" fill="url(#g)"/><circle cx="180" cy="150" r="110" fill="${soft}" opacity=".55"/><circle cx="1040" cy="660" r="170" fill="${soft}" opacity=".4"/><rect y="610" width="1200" height="190" fill="${ink}" opacity=".12"/>${glyph[shape]}</svg>\n`;
}

/** Creates the sample pictures that are missing. Returns the names it created. */
export function ensureDemoImages(uploadsDir: string): string[] {
  fs.mkdirSync(uploadsDir, { recursive: true });
  const created: string[] = [];
  for (const art of DEMO_ARTS) {
    const target = path.join(uploadsDir, art.file);
    if (fs.existsSync(target)) continue; // never overwrite anything
    fs.writeFileSync(target, svg(art), { flag: "wx" });
    created.push(art.file);
  }
  return created;
}
