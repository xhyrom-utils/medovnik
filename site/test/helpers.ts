import { createApp } from "../src/app";
import type { AppDeps } from "../src/deps";

export const BASE = "http://localhost:8787";

export function makeApp(deps?: Partial<AppDeps>) {
  return createApp(deps);
}
