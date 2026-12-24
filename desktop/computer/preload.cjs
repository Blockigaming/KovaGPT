const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("computer", (command, data) =>
  ipcRenderer.invoke("computer", command, data),
);
