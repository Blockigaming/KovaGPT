import { lazy } from "react";

const Nothing = () => null;

/**
 * Loads a background part of the page whose file may fail to load: a dropped
 * connection, a page that is closing, or files replaced by a new release.
 * It tries once more, then renders nothing instead of throwing while the
 * page renders (Firefox reported React error 520 on many pages).
 */
export async function loadOptional(load, retryDelayMs = 1500) {
  try {
    return { default: await load() };
  } catch {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    try {
      return { default: await load() };
    } catch {
      return { default: Nothing };
    }
  }
}

export function optionalLazy(load) {
  return lazy(() => loadOptional(load));
}
