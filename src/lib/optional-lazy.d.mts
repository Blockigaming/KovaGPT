import type { ComponentType, LazyExoticComponent } from "react";

export function loadOptional<P extends object>(
  load: () => Promise<ComponentType<P>>,
  retryDelayMs?: number,
): Promise<{ default: ComponentType<P> }>;

export function optionalLazy<P extends object>(
  load: () => Promise<ComponentType<P>>,
): LazyExoticComponent<ComponentType<P>>;
