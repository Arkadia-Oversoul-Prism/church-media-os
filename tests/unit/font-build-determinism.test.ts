import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");
const LAYOUT = path.join(SRC, "app/layout.tsx");

/**
 * `next/font/google` downloads the font CSS and files from fonts.googleapis.com
 * during `next build`. When the build runner cannot reach Google the build fails
 * with an error that names `layout.tsx` and no changed source, so it reads as a
 * source regression and is not attributable to any commit. Fonts are vendored
 * under `src/app/fonts` and loaded with `next/font/local` instead.
 */
const REMOTE_GOOGLE_FONT = /from\s+["']next\/font\/google["']/;
const LOCAL_FONT_IMPORT = /from\s+["']next\/font\/local["']/;
const LOCAL_FONT_SRC = /src:\s*["'](\.\/fonts\/[^"']+)["']/g;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry) ? [full] : [];
  });
}

const layoutSource = readFileSync(LAYOUT, "utf8");
const declaredFonts = [...layoutSource.matchAll(LOCAL_FONT_SRC)].map((m) => m[1]);

describe("the production build does not depend on a live Google Fonts fetch", () => {
  it("no source file imports next/font/google", () => {
    const offenders = sourceFiles(SRC).filter((file) =>
      REMOTE_GOOGLE_FONT.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("the root layout loads its fonts locally", () => {
    expect(LOCAL_FONT_IMPORT.test(layoutSource)).toBe(true);
    expect(declaredFonts.length).toBeGreaterThan(0);
  });

  it("every font the layout declares is a real woff2 file", () => {
    for (const relative of declaredFonts) {
      const file = path.join(SRC, "app", relative);
      const bytes = readFileSync(file);
      expect(bytes.subarray(0, 4).toString("latin1"), relative).toBe("wOF2");
      expect(bytes.length, relative).toBeGreaterThan(1024);
    }
  });

  it("the detector flags the remote-font form it exists to catch", () => {
    const preRepair = 'import { Inter, Newsreader } from "next/font/google";';
    expect(REMOTE_GOOGLE_FONT.test(preRepair)).toBe(true);
    expect(REMOTE_GOOGLE_FONT.test(layoutSource)).toBe(false);
  });
});
