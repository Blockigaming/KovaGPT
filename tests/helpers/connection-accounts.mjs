// Synthetic, read-only Drive accounts shared by the local Playwright and Safari previews.
const accounts = ["first", "second"].map((name, index) => ({
  id: index ? "33333333-3333-4333-8333-333333333333" : "11111111-1111-4111-8111-111111111111",
  email: name + "@example.test",
  state: "connected",
  connected: true,
  connectionRevision: 3,
  scopes: ["https://www.googleapis.com/auth/drive.readonly"],
  has: { gmail: false, gmailWrite: false, calendar: false, calendarWrite: false, drive: true },
}));

export const driveStatus = {
  ...accounts[0],
  accounts,
  selectedConnectionId: accounts[0].id,
  selectionRevision: 1,
};
