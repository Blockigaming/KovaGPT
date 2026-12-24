const el = (id) => document.getElementById(id);
const api = window.computer;
let prefs;
const mode = () => document.querySelector("input:checked").value;
function render(next) {
  prefs = next;
  document.querySelector('input[value="' + next.mode + '"]').checked = true;
  el("rules").hidden = next.mode !== "custom";
  for (const select of el("rules").querySelectorAll("select"))
    select.value = next.choices[select.name] ?? "ask";
  el("summary").textContent = {
    ask: "Ask every time",
    custom: "Custom permissions",
    always: "Always allow",
  }[next.mode];
}
function screen(settings) {
  el("settings").hidden = !settings;
  el("home").hidden = settings;
  el("toggle").textContent = settings ? "Back" : "Settings";
  render(prefs);
  window.scrollTo(0, 0);
}
function resetShot() {
  el("preview").hidden = true;
  el("preview").removeAttribute("src");
  el("windows").hidden = true;
  el("share").textContent = "Share a window…";
  el("notice").textContent =
    "Only your task is sent to Kova. Each request counts toward standard usage.";
}
function busy(value) {
  for (const id of ["toggle", "share", "windows", "run", "task", "save", "reset"])
    el(id).disabled = value;
}
function bind(id, event, fn) {
  el(id).addEventListener(event, async () => {
    el("error").textContent = "";
    busy(true);
    try {
      await fn();
    } catch {
      el("error").textContent = "Could not complete this step. Check permissions and try again.";
    } finally {
      busy(false);
    }
  });
}
async function init() {
  busy(true);
  resetShot();
  const data = await api("load");
  for (const [key, name] of Object.entries(data.rules)) {
    const label = document.createElement("label");
    label.textContent = name;
    const select = document.createElement("select");
    select.name = key;
    for (const value of ["ask", "allow", "block"])
      select.add(new Option(value[0].toUpperCase() + value.slice(1), value));
    label.append(select);
    el("rules").append(label);
  }
  render(data.prefs);
  bind("toggle", "click", () => screen(el("settings").hidden));
  document.querySelector("fieldset").onchange = () => {
    el("rules").hidden = mode() !== "custom";
  };
  bind("save", "click", async () => {
    const choices = Object.fromEntries(
      [...el("rules").querySelectorAll("select")].map((s) => [s.name, s.value]),
    );
    render(await api("save", { mode: mode(), choices }));
    screen(false);
  });
  bind("reset", "click", async () => {
    render(await api("save", { mode: "ask", choices: {} }));
    screen(false);
  });
  bind("share", "click", async () => {
    if (!el("windows").hidden) {
      await api("stop");
      resetShot();
      return;
    }
    const list = await api("list");
    if (!list.length) throw Error();
    const select = el("windows");
    select.replaceChildren(new Option("Choose window", ""));
    list.forEach((name, i) => select.add(new Option(name, String(i))));
    select.hidden = false;
    el("share").textContent = "Remove";
  });
  bind("windows", "change", async () => {
    const index = el("windows").value;
    if (!index) {
      await api("stop");
      resetShot();
      return;
    }
    el("preview").hidden = true;
    const shot = await api("select", Number(index));
    if (!shot) throw Error();
    el("preview").src = shot;
    el("preview").hidden = false;
    el("notice").textContent =
      "Starting sends this snapshot and your task to Kova. Check for private information. Standard usage and upload limits apply.";
  });
  el("stop").onclick = () => api("stop");
  bind("run", "click", async () => {
    if (!el("task").value.trim()) {
      el("error").textContent = "Enter a task first.";
      return;
    }
    el("stop").hidden = false;
    el("run").hidden = true;
    el("status").textContent = "Planning…";
    try {
      el("status").textContent = await api("run", el("task").value);
    } finally {
      el("stop").hidden = true;
      el("run").hidden = false;
      resetShot();
    }
  });
  busy(false);
}
init().catch(() => {
  el("error").textContent = "Open Computer Use again from Kova.";
});
