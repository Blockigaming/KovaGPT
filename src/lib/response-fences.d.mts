export function responseFences(
  content: string,
  includeUnclosed?: boolean,
): Generator<{
  info: string;
  start: number;
  body: string;
  end: number;
  unclosed?: boolean;
}>;
