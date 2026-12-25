export declare function linkSyncSignals(
  first: AbortSignal,
  second: AbortSignal,
): {
  signal: AbortSignal;
  dispose(): void;
};
