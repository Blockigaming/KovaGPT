import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { names } from "../computer-policy.mjs";
const run = promisify(execFile);
const win = process.env.SystemRoot || "C:\\Windows";
export async function launch(key, signal, draft) {
  const name = names(process.platform)[key];
  if (!name) throw Error("Unavailable");
  const mac = process.platform === "darwin";
  const program = mac ? "/usr/bin/open" : join(win, key === "files" ? "" : "System32", name);
  const args = [...(mac ? ["-a", name] : []), ...(draft ? [draft] : [])];
  signal.throwIfAborted();
  await new Promise((resolve, reject) => {
    const child = execFile(program, args, { windowsHide: false }, () => {});
    child.once("error", reject);
    child.once("spawn", () => resolve());
  });
}
// No keyboard injection or coordinate fallback. Require exactly one enabled
// accessibility button in the particular window that the user shared.
const windows = String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]([long]$env:KOVA_WINDOW))
if ($root.Current.Name -cne $env:KOVA_TITLE) { throw 'Changed' }
$ui=[System.Windows.Automation.AutomationElement]
$buttons=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.PropertyCondition]::new($ui::ControlTypeProperty,[System.Windows.Automation.ControlType]::Button))
$match=@($buttons | Where-Object { $_.Current.Name -ceq $env:KOVA_BUTTON -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen })
if ($match.Count -ne 1) { throw 'Ambiguous' }
$match[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
`;
const mac = String.raw`
ObjC.import('CoreGraphics')
function run(argv){
 const [id,title,label]=argv
 const rows=ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter(w=>String(w.kCGWindowNumber)===id&&w.kCGWindowName===title)
 if(rows.length!==1)throw Error("Window changed")
 const processes=Application("System Events").applicationProcesses.whose({unixId:rows[0].kCGWindowOwnerPID})()
 if(processes.length!==1)throw Error("Process changed")
 const windows=processes[0].windows.whose({name:title})()
 if(windows.length!==1)throw Error("Window changed")
 const matches=windows[0].entireContents().filter(item=>item.role()==="AXButton"&&item.enabled()&&(item.name()===label||item.description()===label))
 if(matches.length!==1)throw Error("Ambiguous")
 matches[0].actions.byName("AXPress").perform()
}
`;
export async function press(source, label, signal) {
  const id = /^window:(\d+):/.exec(source.id)?.[1];
  if (!id || !source.name || source.name.includes("\0")) throw Error("Missing window");
  const options = { signal, timeout: 10000, windowsHide: true };
  if (process.platform === "darwin")
    return run(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", mac, "--", id, source.name, label],
      options,
    );
  if (process.platform !== "win32") throw Error("Unsupported");
  return run(
    join(win, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", windows],
    {
      ...options,
      env: {
        ...process.env,
        KOVA_WINDOW: id,
        KOVA_TITLE: source.name,
        KOVA_BUTTON: label,
      },
    },
  );
}
