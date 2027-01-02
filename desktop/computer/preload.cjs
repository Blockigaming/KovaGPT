// Only a session provider can be registered. No page-callable IPC or model markup. All actionable
// controls are created here in the isolated world and require a trusted click.
const { ipcRenderer, contextBridge } = require("electron");
let sessionProvider;
if (process.isMainFrame && location.origin === "https://kovagpt.com") {
  contextBridge.exposeInMainWorld("kovaDesktopSession", (provider) => {
    sessionProvider = typeof provider === "function" ? provider : undefined;
  });
  window.addEventListener("DOMContentLoaded", () => mountComputer(ipcRenderer), { once: true });
}
function mountComputer(ipc) {
  const invoke = (op, data) => ipc.invoke("computer", op, data);
  const mounted = new WeakSet();
  let live = null;
  function make(tag, text, cl) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cl) el.className = cl;
    return el;
  }
  function card(host) {
    const root = host.attachShadow({ mode: "closed" });
    const style = make(
      "style",
      `
 :host{display:block;color:inherit;font:inherit}
 *{box-sizing:border-box}
 section{background:color-mix(in srgb,currentColor 5%,transparent);padding:18px 20px;border-radius:22px;font:inherit;font-size:.94rem;line-height:1.5;overflow-wrap:anywhere}
 strong{font-size:1rem;font-weight:600}
 p{margin:5px 0 12px;white-space:pre-wrap}
 small{display:block;font-size:.86rem;opacity:.78;line-height:1.45;margin:5px 0 12px}
 div,label{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
 label{justify-content:space-between;gap:8px 16px;padding:6px 0}
 .picker{position:relative;display:inline-flex;max-width:100%;min-width:0}
 .picker select{appearance:none;-webkit-appearance:none;width:100%;min-width:0;line-height:20px;padding:10px 40px 10px 16px;text-align:center;text-align-last:center;text-overflow:ellipsis}
 .picker:after{content:"";position:absolute;pointer-events:none;right:16px;top:50%;width:8px;height:8px;box-sizing:border-box;border:solid currentColor;border-width:0 1.6px 1.6px 0;transform:translateY(-70%) rotate(45deg)}
 .settings{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;container-type:inline-size}
 .settings small,.settings output{margin:0}
 .settings strong+small{margin-top:-10px}
 .settings article:empty{display:none}
 .settings>label{padding:0}
 .settings article{margin-block:-6px}
 .settings article .picker{width:7.5rem}
 .settings>div{gap:10px}
 @container (max-width:26rem){.settings>label{display:grid;grid-template-columns:minmax(0,1fr)}.settings>div button{flex:1 1 auto}}
 @media(forced-colors:active){.picker select{appearance:auto;padding-right:16px}.picker:after{display:none}}
 button,select{border:0;cursor:pointer;font:inherit;font-size:.87rem;font-weight:500;padding:9px 15px;border-radius:24px;color:inherit;background:color-mix(in srgb,currentColor 8%,transparent);max-width:100%}
 option{background:Canvas;color:CanvasText}
 button:hover,select:hover{background:color-mix(in srgb,currentColor 14%,transparent)}
 button.primary{background:#1966cb;color:white}
 button.primary:hover{background:#1358b2}
 button:disabled{opacity:.5;cursor:default}
 :focus-visible{outline:3px solid #488af0;outline-offset:3px}
 output{display:block;white-space:pre-wrap;max-height:15rem;overflow:auto;margin:6px 0 12px}
 img{display:block;max-width:100%;max-height:220px;border-radius:12px;margin-block:10px}
 .heading{flex-wrap:nowrap;gap:10px;min-width:0}
 .heading img{width:22px;height:22px;margin:0;border-radius:5px;object-fit:contain;flex:none}
 .heading img[hidden]{display:none}
 .activity{background:none;padding:6px 0;border-radius:0}
 .activity strong{font-size:.94rem;font-weight:500;opacity:.82}
 .activity .heading:after{content:"";width:12px;height:12px;flex:none;border:1.5px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .85s linear infinite;opacity:.65}
 @keyframes spin{to{transform:rotate(1turn)}}
 @media(prefers-reduced-motion:reduce){.activity .heading:after{animation:none}}
 output:empty{display:none}
 @media(forced-colors:active){button,select{border:1px solid ButtonText}}
 @media(prefers-contrast:more){small{opacity:1}}
 `,
    );
    const box = make("section");
    box.setAttribute("aria-label", "Computer Use");
    root.append(style, box);
    return box;
  }
  function button(title, fn, primary = false) {
    const b = make("button", title, primary ? "primary" : "");
    b.type = "button";
    b.onclick = async (e) => {
      if (!e.isTrusted || !b.isConnected || b.disabled) return;
      b.disabled = true;
      try {
        await fn();
      } catch {
        b.parentElement?.append(make("small", "Couldn’t complete this step. Try again."));
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  function picker(title, options, value, fn) {
    const label = make("label", title),
      select = make("select");
    for (const [key, text] of Object.entries(options)) select.add(new Option(text, key));
    select.value = value;
    const commit = (event) => {
      if (event.isTrusted && !select.disabled && select.isConnected) fn(select.value);
    };
    select.onchange = commit;
    // A closed macOS select normally opens a native menu on ArrowDown.
    // Navigate directly like Windows, leaving Space and pointer clicks native.
    if (process.platform === "darwin") {
      select.onkeydown = (event) => {
        if (
          !event.isTrusted ||
          event.defaultPrevented ||
          event.isComposing ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          select.disabled ||
          !select.matches(":focus")
        )
          return;
        const index = select.selectedIndex;
        const last = select.options.length - 1;
        const targets = {
          ArrowUp: Math.max(0, index - 1),
          ArrowDown: Math.min(last, index + 1),
          Home: 0,
          End: last,
        };
        if (!Object.hasOwn(targets, event.key)) return;
        event.preventDefault();
        if (index === targets[event.key]) return;
        select.selectedIndex = targets[event.key];
        commit(event);
      };
    }
    const control = make("span", "", "picker");
    control.append(select);
    label.append(control);
    return label;
  }
  async function settings(box) {
    box.className = "settings";
    const { rules, prefs } = await invoke("load");
    let mode = prefs.mode,
      choices = { ...prefs.choices };
    const fields = make("article"),
      status = make("output");
    status.setAttribute("role", "status");
    function render() {
      fields.replaceChildren();
      if (mode === "custom") {
        for (const [key, title] of Object.entries(rules)) {
          fields.append(
            picker(title, { ask: "Ask", allow: "Allow", block: "Block" }, choices[key], (v) => {
              choices[key] = v;
              status.textContent = "Unsaved changes";
            }),
          );
        }
      }
    }
    const save = async () => {
      const saved = await invoke("save", { mode, choices });
      mode = saved.mode;
      choices = saved.choices;
      box.querySelector("select").value = mode;
      render();
      status.textContent =
        "Current setting · " + box.querySelector("select").selectedOptions[0].textContent;
    };
    const row = make("div");
    row.append(
      button("Save changes", save, true),
      button("Reset to ask", async () => {
        mode = "ask";
        choices = {};
        await save();
      }),
    );
    box.append(
      make("strong", "Computer Use"),
      make(
        "small",
        "Choose when Kova asks before acting on this computer. Applies to all accounts on this desktop profile.",
      ),
      picker(
        "Action permissions",
        { ask: "Ask every time", custom: "Custom permissions", always: "Always allow" },
        mode,
        (v) => {
          mode = v;
          status.textContent = "Unsaved changes";
          render();
        },
      ),
      fields,
      make(
        "small",
        "Always allow covers listed apps, drafts and navigation. Other apps ask every time. You choose what to share and approve edits and other button presses.",
      ),
      row,
      status,
    );
    render();
  }
  function task(host) {
    const requested = host.dataset.kovaComputerTask;
    const box = card(host);
    const title = make("strong", "Use this computer?");
    const detail = make("output", requested);
    detail.setAttribute("role", "status");
    const row = make("div"),
      share = make("article"),
      hint = make(
        "small",
        "Uses standard chat usage. Only this request and any snapshot you choose are sent for planning.",
      );
    const heading = make("div", "", "heading");
    const icon = make("img");
    icon.alt = "";
    icon.hidden = true;
    icon.onerror = () => {
      icon.hidden = true;
    };
    heading.append(icon, title);
    heading.setAttribute("role", "status");
    box.append(heading, detail, hint, share, row);
    const item = { host, step };
    live = item;
    function finish(text) {
      if (live !== item) return;
      live = null;
      // A session provider can fail before the main process receives "run".
      // Clear any selected window before the next chat turn can begin.
      clearTimeout(expiry);
      void invoke("stop").catch(() => {});
      host.dispatchEvent(new CustomEvent("kova-computer-result", { detail: text }));
    }
    function step(data) {
      if (live !== item) return;
      box.classList.toggle("activity", data.busy === true && !data.id);
      icon.hidden = !data.icon?.startsWith("data:image/png;base64,");
      if (icon.hidden) icon.removeAttribute("src");
      else icon.src = data.icon;
      title.textContent = data.title;
      detail.textContent = data.detail || "";
      row.replaceChildren();
      if (data.id) {
        const reply = async (allow, remember = false) => {
          row.replaceChildren();
          await invoke("reply", { id: data.id, allow, remember });
        };
        row.replaceChildren(
          button("Allow once", () => reply(true), true),
          button("Don’t allow", () => reply(false)),
          ...(data.canRemember ? [button("Always Allow", () => reply(true, true))] : []),
        );
      }
    }
    let resume, expiry;
    const start = button(
      "Continue",
      async () => {
        if (live !== item) return;
        clearTimeout(expiry);
        share.replaceChildren();
        hint.remove();
        step({ title: "Planning your request…", busy: true });
        try {
          const authorization = await sessionProvider?.();
          if (live !== item || !host.isConnected) return;
          if (!authorization) return finish("Sign in to Kova before using this computer.");
          const result = await invoke("run", { task: requested, authorization, resume });
          if (!result?.resume) return finish(result);
          if (live !== item || !host.isConnected) return;
          resume = result.resume;
          expiry = setTimeout(() => {
            if (live !== item) return;
            finish(result.summary + "\nWindow sharing expired. Start a new request to continue.");
          }, 120000);
          step({ title: "Share the next window?", detail: result.summary });
          hint.textContent =
            "Choose a fresh snapshot within two minutes. Continuing uses standard chat usage.";
          box.insertBefore(hint, share);
          row.append(
            choose,
            button("Finish here", () => {
              finish(result.summary + "\nStopped. No further actions will run.");
            }),
          );
        } catch {
          finish("Computer Use is unavailable. Try again.");
        }
      },
      true,
    );
    const choose = button("Share a window", async () => {
      start.disabled = true;
      try {
        if (resume) start.remove();
        const list = await invoke("list");
        share.replaceChildren();
        if (!list.length) {
          share.append(make("small", "No windows available."));
          return;
        }
        const preview = make("article");
        const select = picker(
          "Window",
          {
            "-1": "Choose a window",
            ...Object.fromEntries(list.map((name, i) => [String(i), name])),
          },
          "-1",
          async (v) => {
            start.disabled = choose.disabled = true;
            select.querySelector("select").disabled = true;
            preview.replaceChildren();
            if (resume) start.remove();
            try {
              const src = await invoke("select", Number(v));
              if (src) {
                if (resume) row.prepend(start);
                const img = make("img");
                img.src = src;
                img.alt = "Snapshot to share with Kova";
                preview.append(
                  img,
                  make(
                    "small",
                    "Continue shares this snapshot. Check for private information. Standard upload limits apply.",
                  ),
                );
              }
            } catch {
              preview.append(
                make("small", "Can’t share this window. Check screen recording permissions."),
              );
            } finally {
              start.disabled = choose.disabled = false;
              select.querySelector("select").disabled = false;
            }
          },
        );
        share.append(select, preview);
      } finally {
        start.disabled = false;
      }
    });
    row.append(start, choose);
  }
  ipc.on("computer:step", (_event, step) => live?.step(step));
  const selector = "[data-kova-computer-task],[data-kova-computer-settings]";
  const scan = (records) => {
    if (live && !live.host.isConnected) {
      live = null;
      void invoke("stop").catch(() => {});
    }
    if (
      records &&
      !records.some((record) =>
        Array.from(record.addedNodes).some(
          (node) => node.nodeType === 1 && (node.matches(selector) || node.querySelector(selector)),
        ),
      )
    )
      return;
    for (const host of document.querySelectorAll(selector)) {
      if (mounted.has(host) || !host.isConnected) continue;
      mounted.add(host);
      if (host.hasAttribute("data-kova-computer-settings")) {
        const box = card(host);
        void settings(box).catch(() => {
          box.setAttribute("role", "status");
          box.textContent = "Computer Use settings are unavailable.";
        });
      } else if (!live) task(host);
    }
  };
  document.documentElement.dataset.kovaComputer = "desktop";
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  scan();
}
