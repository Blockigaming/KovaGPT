import { app, BrowserWindow, desktopCapturer, dialog, ipcMain } from "electron";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { isKovaUrl } from "./policy.mjs";
import { decision, preferences, rules, names, plan, execute } from "./computer-policy.mjs";
import { launch, press } from "./computer/native.mjs";
let panel;
export function showComputer(parent, session) {
  if (panel && !panel.isDestroyed()) {
    panel.show();
    panel.focus();
    return;
  }
  const url = new URL("./computer/index.html", import.meta.url);
  const platform = process.platform;
  const settings = join(app.getPath("userData"), "computer-use.json");
  const win = (panel = new BrowserWindow({
    parent,
    width: 600,
    height: 690,
    minWidth: 420,
    minHeight: 490,
    title: "Computer Use",
    autoHideMenuBar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      partition: "computer-local",
      preload: fileURLToPath(new URL("./computer/preload.cjs", import.meta.url)),
    },
  }));
  if (platform === "win32") win.setMenu(null);
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", (e) => e.preventDefault());
  let current,
    shot,
    choices = [],
    busy = false;
  function stop() {
    current?.abort();
    shot = null;
    choices = [];
  }
  const close = () => {
    if (!win.isDestroyed()) win.destroy();
  };
  parent.webContents.on("did-start-navigation", close);
  const cookieChange = (_event, cookie) => {
    if (cookie.httpOnly && cookie.domain?.replace(/^\./, "") === "kovagpt.com") stop();
  };
  session.cookies.on("changed", cookieChange);
  win.on("closed", () => {
    stop();
    parent.webContents.off("did-start-navigation", close);
    session.cookies.off("changed", cookieChange);
    ipcMain.removeHandler("computer");
    panel = null;
  });
  async function read() {
    try {
      return preferences(JSON.parse(await readFile(settings, "utf8")), platform);
    } catch {
      return preferences(null, platform);
    }
  }
  async function ask(message, detail) {
    const result = await dialog.showMessageBox(win, {
      type: "question",
      message,
      detail,
      buttons: ["Cancel", "Allow"],
      defaultId: 0,
      cancelId: 0,
    });
    return result.response === 1 && !win.isDestroyed();
  }
  const sources = async (size) =>
    (
      await desktopCapturer.getSources({
        types: ["window"],
        thumbnailSize: { width: size, height: size },
      })
    ).filter(
      (s) => s.id !== win.getMediaSourceId() && s.id !== parent.getMediaSourceId() && s.name,
    );
  ipcMain.handle("computer", async (event, command, data) => {
    if (
      event.sender !== wc ||
      event.senderFrame !== wc.mainFrame ||
      wc.getURL() !== url.href ||
      !isKovaUrl(parent.webContents.getURL())
    )
      throw Error("Unavailable");
    if (command === "stop") {
      stop();
      return;
    }
    if (busy) throw Error("Busy");
    busy = true;
    const control = (current = new AbortController()),
      signal = control.signal;
    try {
      if (command === "load") return { prefs: await read(), rules: rules(platform) };
      if (command === "save") {
        const prefs = preferences(data, platform);
        if (
          prefs.mode !== "ask" &&
          !(await ask(
            "Change Computer Use permissions?",
            "These rules apply to every Kova account in this desktop profile. Allowed actions can run without another prompt. You still choose when to share a window.",
          ))
        )
          return await read();
        signal.throwIfAborted();
        await writeFile(settings, JSON.stringify(prefs), { mode: 0o600 });
        return prefs;
      }
      if (command === "list") {
        shot = null;
        choices = await sources(0);
        return choices.map((s) => s.name);
      }
      if (command === "select") {
        shot = null;
        const chosen = choices[data];
        if (!chosen) return null;
        const source = (await sources(1280)).find(
          (s) => s.id === chosen.id && s.name === chosen.name,
        );
        if (!source || source.thumbnail.isEmpty()) throw Error("Unavailable");
        signal.throwIfAborted();
        shot = {
          id: source.id,
          name: source.name,
          image: "data:image/jpeg;base64," + source.thumbnail.toJPEG(82).toString("base64"),
        };
        return shot.image;
      }
      if (command !== "run") throw Error("Invalid");
      const shared = shot;
      shot = null;
      choices = [];
      const prefs = await read();
      const actions = await plan(
        (...args) => session.fetch(...args),
        data,
        platform,
        shared?.image,
        AbortSignal.any([signal, AbortSignal.timeout(90000)]),
      );
      const log = [];
      const count = await execute(
        actions,
        async (action) => {
          const permission = decision(action, prefs);
          if (permission === "block") {
            log.push("Blocked in Settings.");
            return false;
          }
          if (permission === "allow") return true;
          if (action.kind === "open")
            return ask(
              "Open " + names(platform)[action.arg] + "?",
              "Kova will launch this application on your computer.",
            );
          if (action.kind === "draft") return ask("Create a new text document?", action.arg);
          return ask(
            "Press “" + action.arg + "”?",
            "Window: " +
              shared.name +
              "\nCheck the button and its effect before allowing this action.",
          );
        },
        async (action) => {
          const { kind, arg } = action;
          if (kind === "answer") {
            log.push(arg);
            return;
          }
          if (kind === "open") {
            await launch(arg, signal);
            log.push("Requested " + names(platform)[arg]);
            return;
          }
          if (kind === "draft") {
            const dir = await mkdtemp(join(app.getPath("temp"), "Kova-"));
            const path = join(dir, "Draft.txt");
            try {
              await writeFile(path, arg, { flag: "wx", signal, mode: 0o600 });
              await launch("editor", signal, path);
            } catch (e) {
              await rm(dir, { recursive: true, force: true });
              throw e;
            }
            log.push("Opened a temporary draft. Use Save As to keep it.");
            return;
          }
          const match = (await sources(0)).find(
            (s) => s.id === shared.id && s.name === shared.name,
          );
          if (!match) throw Error("Changed");
          signal.throwIfAborted();
          await press(match, arg, signal);
          log.push("Pressed “" + arg + "”.");
        },
        signal,
      );
      if (count !== actions.length) log.push("Stopped. No further actions will run.");
      return log.join("\n");
    } catch (e) {
      if (command !== "run") throw Error("Unavailable");
      if (signal.aborted) return "Stopped. Earlier actions may have finished.";
      return (
        {
          401: "Sign in to Kova first.",
          403: "Access denied. Check your Plus, Pro or paid workspace seat and account permissions.",
          429: "Usage limit reached. Try again later.",
          200: "This server does not support Computer Use yet.",
        }[e.message] ??
        "Could not finish safely. Check your app permissions and the selected window. Earlier actions may have finished."
      );
    } finally {
      busy = false;
      current = null;
    }
  });
  void win.loadURL(url.href);
}
