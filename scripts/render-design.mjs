// Render supplied design HTML locally for visual comparison; does not fetch the canvas.
import { chromium } from "@playwright/test";
import { readFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [source, output] = process.argv.slice(2);
if (!source || !output)
  throw Error(
    "Usage: node scripts/render-design.mjs <boards folder> <output folder>",
  );
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
for (const file of readdirSync(source).filter((name) =>
  name.endsWith(".dc.html"),
)) {
  const raw = readFileSync(join(source, file), "utf8");
  const dimensions = raw.match(/"width":(\d+),"height":(\d+)/);
  if (dimensions)
    await page.setViewportSize({
      width: Number(dimensions[1]),
      height: Number(dimensions[2]),
    });
  const html = raw
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<link[^>]+>/g, "")
    .replace("<helmet>", "<div>")
    .replace("</helmet>", "</div>");
  await page.setContent(html);
  await page.addStyleTag({
    content: readFileSync("public/fonts/fonts.css", "utf8").replaceAll(
      "/fonts/",
      "http://127.0.0.1:3187/fonts/",
    ),
  });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(output, file.replace(".dc.html", ".png")),
  });
}
await browser.close();
