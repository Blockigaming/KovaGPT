export function passwordRules(value, min = 6) {
  return [
    { label: "At least " + min + " characters", met: Array.from(value).length >= min },
    { label: "One uppercase letter", met: /\p{Lu}/u.test(value) },
    { label: "One number or special character", met: /[\p{N}\p{P}\p{S}]/u.test(value) },
  ];
}
export function meetsPasswordRules(value, min = 6) {
  return passwordRules(value, min).every((rule) => rule.met);
}
