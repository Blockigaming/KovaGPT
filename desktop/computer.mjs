import { app, desktopCapturer, dialog, ipcMain } from "electron";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { isKovaUrl } from "./policy.mjs";
import { decision, preferences, rules, plan, execute } from "./computer-policy.mjs";
import { appPath, launch, press } from "./computer/native.mjs";
import { resolveInstalled } from "./computer/installed.mjs";
export function bindComputer(win, session) {
  const platform = process.platform;
  const icons = new Map();
  async function activity(action, shared) {
    const key = action.kind === "draft" ? "editor" : action.kind === "open" ? action.arg : null;
    if (!key) return action.kind === "answer" ? {} : { icon: shared?.icon };
    const label = rules(platform)["open:" + key].slice(5);
    if (!icons.has(key)) {
      icons.set(
        key,
        app
          .getFileIcon(appPath(key), { size: "normal" })
          .then((icon) => (icon.isEmpty() ? undefined : icon.toDataURL()))
          .catch(() => undefined),
      );
    }
    return { label, icon: await icons.get(key) };
  }
  const settings = join(app.getPath("userData"), "computer-use.json");
  const wc = win.webContents;
  let pending;
  function confirmStep(action, signal) {
    signal.throwIfAborted();
    const id = randomUUID();
    return new Promise((resolve) => {
      const finish = (allow) => {
        if (pending?.id !== id) return;
        pending = null;
        signal.removeEventListener("abort", cancel);
        clearTimeout(timer);
        resolve(allow);
      };
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, 120000);
      pending = { id, finish };
      signal.addEventListener("abort", cancel, { once: true });
      wc.send("computer:step", { id, ...action });
    });
  }
  let continuation;
  let current,
    shot,
    choices = [],
    busy = false;
  function stop() {
    continuation = null;
    current?.abort();
    shot = null;
    choices = [];
  }
  wc.on("did-start-navigation", (_e, _url, inPlace, main) => {
    if (main && !inPlace) stop();
  });
  wc.on("render-process-gone", stop);
  const cookieChange = (_event, cookie) => {
    if (cookie.httpOnly && cookie.domain?.replace(/^\./, "") === "kovagpt.com") stop();
  };
  session.cookies.on("changed", cookieChange);
  win.on("closed", () => {
    stop();

    session.cookies.off("changed", cookieChange);
    ipcMain.removeHandler("computer");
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
        fetchWindowIcons: size > 0,
        thumbnailSize: { width: size, height: size },
      })
    ).filter((s) => s.id !== win.getMediaSourceId() && s.name);
  ipcMain.handle("computer", async (event, command, data) => {
    if (
      event.sender !== wc ||
      event.senderFrame !== wc.mainFrame ||
      !isKovaUrl(wc.getURL()) ||
      !isKovaUrl(event.senderFrame.url)
    )
      throw Error("Unavailable");
    if (command === "stop") {
      stop();
      return;
    }
    if (command === "reply") {
      if (pending && pending.id === data?.id)
        pending.finish(
          data.allow === true && win.isFocused()
            ? data.remember === true
              ? "remember"
              : true
            : false,
        );
      return;
    }
    if (command === "load") return { prefs: await read(), rules: rules(platform) };
    if (busy || !win.isFocused()) throw Error("Busy");
    busy = true;
    const control = (current = new AbortController()),
      signal = control.signal;
    try {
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
          icon:
            source.appIcon?.isEmpty() === false
              ? source.appIcon.resize({ width: 44 }).toDataURL()
              : undefined,
          name: source.name,
          image: "data:image/jpeg;base64," + source.thumbnail.toJPEG(82).toString("base64"),
        };
        return shot.image;
      }
      if (command !== "run") throw Error("Invalid");
      // Consume the selection once, even if identity or continuation checks fail.
      const previous = continuation;
      const shared = shot;
      continuation = null;
      shot = null;
      choices = [];
      if (
        typeof data?.authorization !== "string" ||
        !/^[a-zA-Z0-9_.-]{16,16384}$/.test(data.authorization)
      )
        throw Error("401");
      const history = [];
      let round = 1;
      if (data.resume) {
        if (
          !previous ||
          previous.id !== data.resume ||
          previous.task !== data.task ||
          previous.authorization !== data.authorization ||
          Date.now() > previous.expires ||
          !shared
        )
          throw Error("Expired");
        history.push(...previous.history);
        round = previous.round + 1;
      }
      const prefs = await read();
      signal.throwIfAborted();
      const actions = await plan(
        (url, init) => {
          if (!isKovaUrl(url) || new URL(url).pathname !== "/api/chat")
            throw Error("Invalid destination");
          return session.fetch(url, {
            ...init,
            headers: { ...init.headers, Authorization: "Bearer " + data.authorization },
          });
        },
        data.task,
        platform,
        shared?.image,
        AbortSignal.any([signal, AbortSignal.timeout(90000)]),
        history,
      );
      const review = actions.at(-1)?.kind === "review";
      if (review) actions.pop();
      // Resolve only after the authenticated planning request. The executable,
      // identity and launch closure never leave this process or survive this turn.
      if (actions.length === 1 && actions[0].kind === "installed") {
        const name = actions[0].arg;
        signal.throwIfAborted();
        let target;
        try {
          target = await resolveInstalled(platform, name, signal);
        } catch {
          signal.throwIfAborted();
          return (
            "I couldn’t verify a unique app named “" +
            name +
            "”. Open it yourself and share its window."
          );
        }
        signal.throwIfAborted();
        if (!target || target.label.normalize("NFC").toLowerCase() !== name.toLowerCase())
          return (
            "I couldn’t find “" +
            name +
            "”. Check its installed name or open it yourself and share its window."
          );
        const label = target.label;
        const icon = target.iconPath
          ? await app
              .getFileIcon(target.iconPath, { size: "normal" })
              .then((image) => (image.isEmpty() ? undefined : image.toDataURL()))
              .catch(() => undefined)
          : undefined;
        const approved = await confirmStep(
          {
            icon,
            label,
            canRemember: false,
            title: "Open " + label + "?",
            detail: "Open this installed app once. Kova will ask again next time.",
          },
          signal,
        );
        signal.throwIfAborted();
        if (approved !== true) return "Stopped. No app was opened.";
        wc.send("computer:step", { icon, label, busy: true, title: "Opening " + label + "…" });
        await target.launch(signal);
        return (platform === "darwin" ? "Opened " : "Started ") + label + ".";
      }
      const log = [...history];
      const count = await execute(
        actions,
        async (action) => {
          const permission = decision(action, prefs);
          if (permission === "block") {
            log.push("Blocked in Settings.");
            return false;
          }
          if (permission === "allow") return true;
          const key = action.kind === "open" ? "open:" + action.arg : action.kind;
          const canRemember = decision(action, { mode: "always" }) === "allow";
          const target = {
            fill: "Replace text in “" + action.arg + "”?",
            toggle: "Toggle “" + action.arg + "”?",
            scroll: "Scroll " + action.arg + " one page?",
          }[action.kind];
          const meta = await activity(action, shared);
          signal.throwIfAborted();
          const answer = await confirmStep(
            {
              ...meta,
              canRemember,
              title:
                target ??
                (action.kind === "open"
                  ? rules(platform)["open:" + action.arg] + "?"
                  : action.kind === "draft"
                    ? "Create a text draft?"
                    : "Press “" + action.arg + "”?"),
              detail: target
                ? shared.name + (action.kind === "fill" ? "\nNew text: " + action.text : "")
                : action.kind === "draft"
                  ? action.arg
                  : action.kind === "press"
                    ? shared.name
                    : "Kova will open this app on your computer.",
            },
            signal,
          );
          if (answer !== "remember") return answer;
          if (!canRemember) return false;
          signal.throwIfAborted();
          if (
            !(await ask(
              "Always allow this action?",
              rules(platform)[key] +
                " will be allowed for all accounts on this desktop profile. You can change this in Settings → Security → Computer Use.",
            ))
          )
            return false;
          signal.throwIfAborted();
          const next = preferences(prefs.mode === "custom" ? prefs : null, platform);
          next.mode = "custom";
          next.choices[key] = "allow";
          await writeFile(settings, JSON.stringify(next), { mode: 0o600, signal });
          Object.assign(prefs, next);
          return true;
        },
        async (action) => {
          const { kind, arg } = action;
          const meta = await activity(action, shared);
          signal.throwIfAborted();
          wc.send("computer:step", {
            ...meta,
            busy: true,
            title:
              {
                fill: "Entering text in “" + arg + "”…",
                toggle: "Toggling “" + arg + "”…",
                scroll: "Scrolling " + arg + "…",
                open: "Opening " + meta.label + "…",
                draft: "Creating a draft in " + meta.label + "…",
                press: "Pressing “" + arg + "”…",
              }[kind] ?? "Finishing…",
          });
          if (kind === "answer") {
            log.push(arg);
            return;
          }
          if (kind === "open") {
            await launch(arg, signal);
            log.push((platform === "darwin" ? "Opened " : "Started ") + meta.label + ".");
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
          await press(match, arg, signal, kind, action.text);
          log.push(
            kind === "fill"
              ? "Updated “" + arg + "”."
              : kind === "scroll"
                ? "Scrolled " + arg + "."
                : kind === "toggle"
                  ? "Toggled “" + arg + "”."
                  : "Pressed “" + arg + "”.",
          );
        },
        signal,
      );
      if (count !== actions.length) log.push("Stopped. No further actions will run.");
      signal.throwIfAborted();
      if (review && count === actions.length) {
        if (round >= 6) log.push("Reached the task limit. Start a new request to continue.");
        else {
          const id = randomUUID();
          continuation = {
            id,
            task: data.task,
            authorization: data.authorization,
            round,
            history: log,
            expires: Date.now() + 120000,
          };
          setTimeout(() => {
            if (continuation?.id === id && Date.now() >= continuation.expires) stop();
          }, 120001).unref();
          return { resume: id, summary: log.join("\n") };
        }
      }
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
}
