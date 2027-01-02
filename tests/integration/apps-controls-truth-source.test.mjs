import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const apps = await readFile(new URL("../../src/routes/apps.tsx", import.meta.url), "utf8");
const button = await readFile(
  new URL("../../src/components/ui/button.tsx", import.meta.url),
  "utf8",
);

test("Apps validates principal-scoped recent activity before rendering it", () => {
  assert.match(apps, /const parsed: unknown = JSON\.parse\(raw\)/);
  assert.match(apps, /if \(!Array\.isArray\(parsed\)\) return \[\]/);
  assert.match(apps, /typeof entry\.app !== "string"/);
  assert.match(apps, /typeof entry\.action !== "string"/);
  assert.match(apps, /Number\.isFinite\(Date\.parse\(entry\.at\)\)/);
  assert.match(apps, /activity\.length >= MAX_APP_ACTIVITY/);
  assert.doesNotMatch(apps, /setActivity\(JSON\.parse/);
  assert.match(apps, /storedActivity = parseAppActivity\(storage\.getItem\(activityKey\)\)/);
  assert.match(apps, /catch \{\s+setActivityPersistenceError\(true\)/);
  assert.match(
    apps,
    /<GitHubManager\s+key=\{principal \?\? "unresolved"\}\s+data=\{visibleGithubData\}/,
  );
  assert.match(apps, /const visibleGithubData = activityReady \? githubData : null/);
});

test("Recent activity exposes browser persistence failures without losing session state", () => {
  assert.match(apps, /activityRef\.current = next;\s+setActivity\(next\);/);
  assert.match(apps, /if \(!storage\) throw new Error\("browser_storage_unavailable"\)/);
  assert.match(apps, /setActivityPersistenceError\(true\)/);
  assert.match(apps, /Recent connection activity could not be saved in this browser/);
  assert.match(apps, /leave or reload this page/);
});

test("GitHub actions are busy-gated and report request failures", () => {
  assert.match(
    apps,
    /<GitHubManager\b[^>]*loading=\{githubLoading\}\s+loadError=\{githubLoadError\}/,
  );
  assert.match(apps, /const busy = busyAction !== null \|\| loading \|\| loadError;/);
  assert.match(apps, /<ConnectionReadCheck\s+owner=\{owner\}\s+disabled=\{busy\}/);
  assert.match(apps, /if \(!data && loadError\)[\s\S]*?GitHub connection status is unavailable/);
  assert.match(apps, /GitHub authorization could not be started\. Try again\./);
  assert.match(apps, /GitHub installations could not be refreshed\. Try again\./);
  assert.match(apps, /The disconnect outcome could not be confirmed/);
  assert.match(apps, /const statusLoaded = await reload\(false\)/);
  assert.match(apps, /disabled=\{busy\}/);
  assert.match(apps, /aria-busy=\{busy\}/);
  assert.doesNotMatch(apps, /refresh\(\)\.then\(reload\)/);
  assert.doesNotMatch(apps, /disconnect\([^)]*\)\.then\(reload\)/);
});

test("the directory and both GitHub sign-in paths use the active user ID", () => {
  assert.match(apps, /useConnectedAccounts\(userKey, Boolean\(isLoaded && isSignedIn\)\)/);
  const owners = Array.from(
    apps.matchAll(/authFetch\("\/api\/github\/auth", \{\s*headers: \{ "X-Kova-Owner": (\w+) \}/g),
    (match) => match[1],
  );
  assert.deepEqual(owners, ["owner", "userKey"]);
});

test("GitHub OAuth navigation accepts only the provider authorization endpoint", () => {
  assert.match(apps, /url\.protocol !== "https:"/);
  assert.match(apps, /url\.hostname !== "github\.com"/);
  assert.match(apps, /url\.pathname !== "\/login\/oauth\/authorize"/);
  assert.match(apps, /location\.assign\(authorizationUrl\)/);
  assert.doesNotMatch(apps, /location\.assign\(result\.url\)/);
});

test("Connector management keeps destructive state until the server confirms success", () => {
  assert.match(
    apps,
    /await disconnect\(\{ data: \{ accountId, removeData: false \} \}\);\s+setDisconnectAccount\(null\)/,
  );
  assert.match(apps, /if \(!open\) setDisconnectAccount\(null\)/);
  assert.doesNotMatch(apps, /if \(!busy\) setDisconnect/);
  const footer = apps.match(
    /<DialogFooter className="gap-2 sm:justify-end">([\s\S]*?)<\/DialogFooter>/,
  )?.[1];
  assert.ok(footer, "The disconnect dialog retains its two explicit confirmation controls");
  assert.equal((footer.match(/<Button\b/g) ?? []).length, 2);
  assert.match(
    footer,
    /<Button\s+variant="outline"\s+onClick=\{\(\) => setDisconnectAccount\(null\)\}/,
  );
  assert.match(
    footer,
    /<Button\s+variant="destructive"\s+disabled=\{busy\}\s+onClick=\{\(\) => void performDisconnect\(\)\}/,
  );
  assert.match(apps, /import \{ Button \} from "@\/components\/ui\/button"/);
  assert.match(button, /data-ui-reference="chatgpt\.button\.pill"/);
  assert.match(button, /default: "h-9 px-\[15\.96px\] py-0"/);
  assert.match(button, /\[@media\(pointer:coarse\)\]:min-h-11/);
  assert.match(apps, /className="flex min-h-11 min-w-11 items-center justify-center"/);
});
