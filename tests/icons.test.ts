import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import manifest from "../app/manifest";

describe("installable Telegraph Hill icons", () => {
  it("provides opaque PNGs at every manifest size, with a dedicated maskable entry", () => {
    const icons = manifest().icons!;
    expect(icons.filter((icon) => icon.purpose === "maskable")).toHaveLength(1);
    expect(icons.filter((icon) => icon.purpose === "any").map((icon) => icon.sizes)).toEqual(["192x192", "512x512"]);
    for (const icon of icons) {
      expect(icon.type).toBe("image/png");
      const png = readFileSync(`public${icon.src}`);
      expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
      // RGB without an alpha channel or a transparency chunk: every pixel is opaque.
      expect(png[25]).toBe(2);
      for (let offset = 8; offset < png.length; offset += png.readUInt32BE(offset) + 12) {
        expect(png.toString("ascii", offset + 4, offset + 8)).not.toBe("tRNS");
      }
    }
  });
});
