import {
  app,
  BrowserWindow,
  dialog,
  clipboard,
  globalShortcut,
  ipcMain,
  screen,
  systemPreferences,
} from "electron";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
const here = fileURLToPath(new URL("./", import.meta.url));
const run = promisify(execFile);
async function selection() {
  const options = { timeout: 4000, maxBuffer: 65536, windowsHide: true };
  if (process.platform === "darwin") {
    if (!systemPreferences.isTrustedAccessibilityClient(true)) return "";
    const script = `tell application "System Events"
 set frontProcess to first application process whose frontmost is true
 set focused to value of attribute "AXFocusedUIElement" of frontProcess
 if value of attribute "AXSubrole" of focused is "AXSecureTextField" then return ""
 return value of attribute "AXSelectedText" of focused
end tell`;
    return (await run("/usr/bin/osascript", ["-e", script], options)).stdout.trim().slice(0, 8000);
  }
  if (process.platform === "win32") {
    const script = `Add-Type -AssemblyName UIAutomationClient
 [Console]::OutputEncoding = [Text.Encoding]::UTF8
 $focus=[Windows.Automation.AutomationElement]::FocusedElement
 if ($focus -and !$focus.Current.IsPassword) {
 $p=$focus.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
 foreach ($range in $p.GetSelection()) { $range.GetText(8000) }
 }`;
    return (
      await run(
        join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        ["-NoProfile", "-NonInteractive", "-Command", script],
        options,
      )
    ).stdout
      .trim()
      .slice(0, 8000);
  }
  return "";
}
export function startPalette(openApp) {
  let palette,
    enabled = false;
  const hotkey = "CommandOrControl+Shift+Space";
  async function open() {
    if (palette && !palette.isDestroyed()) {
      palette.focus();
      return;
    }
    const cursor = screen.getCursorScreenPoint(),
      area = screen.getDisplayNearestPoint(cursor).workArea;
    const text = await selection().catch(() => "");
    if (!enabled) return;
    const width = Math.min(area.width, 440),
      height = Math.min(area.height, 360);
    const view = new BrowserWindow({
      width,
      height,
      x: Math.max(area.x, Math.min(cursor.x, area.x + area.width - width)),
      y: Math.max(area.y, Math.min(cursor.y, area.y + area.height - height)),
      frame: false,
      alwaysOnTop: true,
      show: false,
      resizable: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        preload: join(here, "palette.cjs"),
        partition: "kova-quick",
      },
    });
    palette = view;
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    view.webContents.on("will-navigate", (event) => event.preventDefault());
    await view.loadFile(join(here, "palette.html"));
    if (!view.isDestroyed()) {
      view.webContents.send("selected", text);
      view.show();
    }
  }
  ipcMain.handle("kova-quick", async (event, text) => {
    if (
      event.sender !== palette?.webContents ||
      event.senderFrame !== palette?.webContents.mainFrame
    )
      return "";
    if (typeof text !== "string" || !text.trim() || text.length > 8500) return false;
    clipboard.writeText(text);
    palette.close();
    openApp();
    return true;
  });
  app.once("will-quit", () => globalShortcut.unregister(hotkey));
  return {
    label: "Quick command palette",
    type: "checkbox",
    checked: false,
    click: async (item) => {
      if (!item.checked) {
        enabled = false;
        globalShortcut.unregister(hotkey);
        palette?.close();
        return;
      }
      const { response } = await dialog.showMessageBox({
        type: "question",
        message: "Use selected text with KovaGPT?",
        detail:
          "Press Ctrl or Command + Shift + Space to read selected text in the focused app on Windows or Mac. Copy a prompt and paste it into chat to review before sending. No background reading. Avoid sensitive selections.",
        buttons: ["Cancel", "Enable shortcut"],
        cancelId: 0,
        defaultId: 0,
      });
      enabled = response === 1 && globalShortcut.register(hotkey, () => void open());
      item.checked = enabled;
      if (response === 1 && !enabled)
        dialog.showErrorBox("Shortcut unavailable", "Another app may be using this shortcut.");
    },
  };
}
