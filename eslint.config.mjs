import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  // The only <img> elements are small Google profile pictures, and the image optimizer is off.
  { rules: { "@next/next/no-img-element": "off" } },
  // Today's screens load their data in effects. Turn this back on with the redesign.
  { rules: { "react-hooks/set-state-in-effect": "off" } },
  globalIgnores([".next/**", "next-env.d.ts"]),
]);
