import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FIXTURE_NAMES = ["bike-shop-v1", "bike-shop-v2", "bike-shop-v3"] as const;
export type FixtureName = (typeof FIXTURE_NAMES)[number];

export function fixturePath(name: FixtureName): string {
  return fileURLToPath(new URL(`../../fixtures/runs/${name}.json`, import.meta.url));
}

export function fixtureText(name: FixtureName): string {
  return readFileSync(fixturePath(name), "utf8");
}
