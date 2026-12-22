// A positive whole-number headcount, with a bounded payload for public inquiries.
export const ENTERPRISE_TEAM_SIZE_MAX_LENGTH = 9;
export const ENTERPRISE_TEAM_SIZE_PATTERN = "[1-9][0-9]{0,8}";
const exactSize = new RegExp("^(?:" + ENTERPRISE_TEAM_SIZE_PATTERN + ")$");
const legacyRanges = new Set(["2-49", "50-249", "250-999", "1000+"]);

export function isEnterpriseTeamSize(value) {
  return typeof value === "string" && exactSize.test(value);
}

export function isEnterpriseTeamSizePayload(value) {
  return value === "" || isEnterpriseTeamSize(value) || legacyRanges.has(value);
}
