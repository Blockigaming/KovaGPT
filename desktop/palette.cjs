const { ipcRenderer } = require("electron");
ipcRenderer.once("selected", (_, text) => {
  const input = document.querySelector("textarea"),
    status = document.querySelector("output");
  input.value = text;
  input.focus();
  document.querySelector("#dismiss").onclick = () => window.close();
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") window.close();
  });
  function showConnection() {
    status.textContent = navigator.onLine
      ? "Choose an action to copy the prompt and open chat."
      : "No internet connection";
    document.querySelectorAll("form button").forEach((b) => (b.disabled = !navigator.onLine));
  }
  window.addEventListener("online", showConnection);
  window.addEventListener("offline", showConnection);
  showConnection();
  document.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const action = e.submitter?.textContent ?? "Rewrite";
    if (!navigator.onLine || !input.value.trim()) return;
    const buttons = document.querySelectorAll("form button");
    buttons.forEach((b) => (b.disabled = true));
    status.textContent = "Copying prompt…";
    try {
      const result = await ipcRenderer.invoke(
        "kova-quick",
        (action === "Check syntax" ? "Check the syntax of" : action) +
          " the following text. Return the result only.\n" +
          input.value,
      );
      if (!result) throw Error();
    } catch {
      status.textContent = "Could not copy prompt.";
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  };
});
