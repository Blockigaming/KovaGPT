/** Select existing hosted analysis only for a concrete execution request or supplied data. */
export function inferHostedAnalysisTool(text, attachments = []) {
  const request = String(text ?? "")
    .trim()
    .slice(0, 20_000);
  if (
    !request ||
    /\b(?:do\s+not|don['’]?t|without|avoid|never)\s+(?:(?:use|using|run|running|execute)\s+)?(?:python|code|tools|data\s+analysis|file\s+search)\b/iu.test(
      request,
    )
  )
    return null;
  if (
    /^(?:please\s+)?(?:explain|describe|what\s+(?:is|are)|how\s+(?:do|does|can|to)|teach|write\s+(?:me\s+)?(?:some\s+)?(?:python|code))\b/iu.test(
      request,
    )
  )
    return null;
  if (
    /\b(?:run|execute|use)\s+(?:(?:the|this|some)\s+)?(?:python|code\s+interpreter|data\s+analysis)\b/iu.test(
      request,
    )
  )
    return "data_analysis";
  const files = attachments.filter(
    (attachment) =>
      (attachment?.kind === "text_file" &&
        typeof attachment.content === "string" &&
        attachment.content.trim()) ||
      attachment?.kind === "library_file",
  );
  const dataFile = files.some(
    (attachment) =>
      /\.(?:csv|tsv|json|jsonl|xlsx?)$/iu.test(attachment.name ?? "") ||
      /(?:csv|tab-separated|spreadsheet|json)/iu.test(attachment.fileType ?? ""),
  );
  const dataRequest =
    /\b(?:analy[sz]e|calculat\w*|comput\w*|aggregate|correlat\w*|regress\w*|statistics|statistical|mean|median|standard\s+deviation|trend|outliers?)\b/iu.test(
      request,
    );
  const inlineData =
    /\b(?:dataset|data|table|csv|values|numbers)\b/iu.test(request) &&
    (request.match(/-?\d+(?:\.\d+)?/gu)?.length ?? 0) >= 3 &&
    /[,|\n]/u.test(request);
  if (
    dataRequest &&
    (dataFile ||
      inlineData ||
      (files.length && /\b(?:data|dataset|spreadsheet|statistics|statistical)\b/iu.test(request)))
  )
    return "data_analysis";
  if (
    files.length &&
    /\b(?:search|find|locate|extract|summari[sz]e|analy[sz]e|compare|read|review)\b/iu.test(
      request,
    ) &&
    (/\b(?:attached|uploaded|files?|documents?|pdfs?|spreadsheets?|reports?)\b/iu.test(request) ||
      /^(?:please\s+)?(?:summari[sz]e|analy[sz]e|read|review)\s+(?:this|these|it)\b/iu.test(
        request,
      ))
  )
    return "file_analysis";
  return null;
}
