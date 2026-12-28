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
  document.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const action = e.submitter?.textContent ?? "Rewrite";
    if (!input.value.trim()) return;
    const buttons = document.querySelectorAll("form button");
    buttons.forEach((b) => (b.disabled = true));
    status.textContent = "Working on this device…";
    try {
      const result = await ipcRenderer.invoke(
        "kova-quick",
        (action === "Check syntax" ? "Check the syntax of" : action) +
          " the following text. Return the result only.\n" +
          input.value,
      );
      if (!result) throw Error();
      input.value = result;
      input.select();
      status.textContent = "Ready to copy";
    } catch {
      status.textContent = "Could not run locally. Check the model or shorten the text.";
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  };
});
