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
 if($value.Current.Value -cne $env:KOVA_TEXT){throw 'Not applied'}
 }
 'toggle' { $match[0].GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle() }
 'press' { $match[0].GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() }
 default {throw 'Unsupported'}
}
`;
const mac = String.raw`
ObjC.import('CoreGraphics')
ObjC.import('Foundation')
function run(argv){
 const [id,title,label,kind]=argv
 const input=ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('KOVA_TEXT'))
 const rows=ObjC.deepUnwrap($.CGWindowListCopyWindowInfo(1,0)).filter(w=>String(w.kCGWindowNumber)===id&&w.kCGWindowName===title)
 if(rows.length!==1)throw Error("Window changed")
 const processes=Application("System Events").applicationProcesses.whose({unixId:rows[0].kCGWindowOwnerPID})()
 if(processes.length!==1)throw Error("Process changed")
 const windows=processes[0].windows.whose({name:title})()
 if(windows.length!==1)throw Error("Window changed")
 const roles={fill:"AXTextField",press:"AXButton",toggle:"AXCheckBox",scroll:"AXScrollBar"}
 const matches=windows[0].entireContents().filter(item=>{
   try{
    if(item.role()!==roles[kind]||!item.enabled())return false
    if(kind==="scroll")return item.attributes.byName("AXOrientation").value()==="AXVerticalOrientation"
    if(kind==="fill"&&item.subrole()==="AXSecureTextField")return false
    return item.name()===label||item.description()===label||item.attributes.byName("AXTitle").value()===label
   }catch{return false}
 })
 if(matches.length!==1)throw Error("Ambiguous")
 const item=matches[0]
 if(kind==="fill"){
   item.value=input
   if(item.value()!==input)throw Error("Not applied")
 }else if(kind==="scroll"){
   item.actions.byName(label==="down"?"AXIncrement":"AXDecrement").perform()
 }else item.actions.byName("AXPress").perform()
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
  if (process.platform === "darwin")
    return run(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", mac, "--", id, source.name, label, kind],
      options,
    );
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
