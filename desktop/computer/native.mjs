import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { names } from "../computer-policy.mjs";
const run = promisify(execFile);
const win = process.env.SystemRoot || "C:\\Windows";
// Resolve icons only for the same fixed targets as launch, never from model paths.
export function appPath(key, platform = process.platform) {
  const name = names(platform)[key];
  if (typeof name !== "string") throw Error("Unavailable");
  if (platform === "darwin")
    return key === "files"
      ? "/System/Library/CoreServices/Finder.app"
      : "/System/Applications/" + name + ".app";
  return join(win, key === "files" ? "" : "System32", name);
}
export async function launch(key, signal, draft) {
  const name = names(process.platform)[key];
  if (!name) throw Error("Unavailable");
  const mac = process.platform === "darwin";
  const program = mac ? "/usr/bin/open" : appPath(key);
  const args = [...(mac ? ["-a", name] : []), ...(draft ? [draft] : [])];
  signal.throwIfAborted();
  if (mac) {
    // Wait for Launch Services to accept the request, including nonzero exit errors.
    await run(program, args, { signal, timeout: 15000 });
    return;
  }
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
$kind=$env:KOVA_KIND
$types=@{press=[System.Windows.Automation.ControlType]::Button;fill=[System.Windows.Automation.ControlType]::Edit;toggle=[System.Windows.Automation.ControlType]::CheckBox}
if ($kind -eq 'scroll') {
 $candidates=$root.FindAll([System.Windows.Automation.TreeScope]::Subtree,[System.Windows.Automation.PropertyCondition]::new($ui::IsScrollPatternAvailableProperty,$true))
 $targets=@($candidates | Where-Object { !$_.Current.IsOffscreen -and $_.Current.IsEnabled -and $_.GetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern).Current.VerticallyScrollable })
 if($targets.Count -ne 1){throw 'Ambiguous'}
 $amount=if($env:KOVA_BUTTON -eq 'down'){'LargeIncrement'}else{'LargeDecrement'}
 $targets[0].GetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern).Scroll('NoAmount',$amount)
 exit
}
$items=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.PropertyCondition]::new($ui::ControlTypeProperty,$types[$kind]))
$match=@($items | Where-Object { $_.Current.Name -ceq $env:KOVA_BUTTON -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and !$_.Current.IsPassword })
if ($match.Count -ne 1) { throw 'Ambiguous' }
switch($kind){
 'fill' {
 $value=$match[0].GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
 if($value.Current.IsReadOnly){throw 'Read only'}
 $value.SetValue($env:KOVA_TEXT)
 # Chromium posts the change to its renderer. Re-read the UIA provider
 # without ever sending the write twice.
 for($attempt=0; $attempt -lt 30 -and $value.Current.Value -cne $env:KOVA_TEXT; $attempt++){
   Start-Sleep -Milliseconds 50
   $value=$match[0].GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
 }
 if($value.Current.Value -cne $env:KOVA_TEXT){throw 'Not applied'}
 }
 'toggle' { $match[0].GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle() }
 'press' { $match[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() }
 default {throw 'Unsupported'}
}
`;
export async function press(source, label, signal, kind = "press", text = "") {
  if (!["press", "toggle", "scroll", "fill"].includes(kind)) throw Error("Unsupported");
  const id = /^window:(\d+):/.exec(source.id)?.[1];
  if (!id || !source.name || source.name.includes("\0")) throw Error("Missing window");
  const options = {
    signal,
    timeout: 10000,
    windowsHide: true,
    env: { ...process.env, KOVA_TEXT: text },
  };
  if (process.platform === "darwin") {
    const helper = process.defaultApp
      ? fileURLToPath(new URL("../native-build/kova-ax", import.meta.url))
      : join(process.resourcesPath, "kova-ax");
    return run(helper, [id, source.name, label, kind], options);
  }
  if (process.platform !== "win32") throw Error("Unsupported");
  return run(
    join(win, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", windows],
    {
      ...options,
      env: {
        ...options.env,
        KOVA_KIND: kind,
        KOVA_WINDOW: id,
        KOVA_TITLE: source.name,
        KOVA_BUTTON: label,
      },
    },
  );
}
