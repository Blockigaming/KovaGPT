export function inferHostedAnalysisTool(
  text: string,
  attachments?: { kind: string; content?: string; name?: string; fileType?: string }[],
): "data_analysis" | "file_analysis" | null;
