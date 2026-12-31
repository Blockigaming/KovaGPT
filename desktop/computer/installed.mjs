// Only the desktop main process resolves targets. Neither the renderer nor the
// planner chooses a path, a command line, a bundle ID or a shell verb.
import { execFile, spawn } from "node:child_process";
import { readdir, realpath, stat, open as openFile } from "node:fs/promises";
import { homedir } from "node:os";
import { posix, win32 } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const fold = (s) => s.normalize("NFC").toLowerCase();
const unsafe =
  /[\p{C}\\/:"<>|*?`$;]|^[-. ]|--|&&| -[A-Za-z0-9]|\.(?:exe|app|bat|cmd|lnk|ps1|vbs|msi|url|com|sh|scpt)$/iu;
const reserved =
  /^(?:calc(?:ulator)?|calculatorapp|textedit|notepad|finder|file explorer|explorer|calendar|notes|preview|paint|mspaint|system settings|system preferences|control(?: panel)?|settings|files|editor)$/i;
const restricted =
  /(?:terminal|powershell|script editor|scripteditor|automator|shortcuts|osascript|iterm|hyperterm|alacritty|wezterm|ghostty|cmd(?:\.exe)?\b|conhost|mshta|rundll32|regsvr32|wscript|cscript|pwsh|python|msiexec|uninstall|(?:^|[. _-])(?:sh|zsh|bash|fish|wsl|wt|node|javaw?|ruby|perl|lua|kitty|warp|hyper|putty|regedit|sudo|runas|install(?:er)?|setup)(?:[. _-]|$))/i;
const builtinID =
  /^(?:com\.apple\.(?:calculator|textedit|finder|ical|notes|preview|systempreferences)|microsoft\.(?:windowscalculator|windowsnotepad|paint|mspaint)(?:_|$))/i;

export function isInstalledName(name) {
  return (
    typeof name === "string" &&
    name.length > 0 &&
    name.length <= 96 &&
    name === name.trim() &&
    !unsafe.test(name) &&
    !reserved.test(name) &&
    !restricted.test(name)
  );
}

// A fixed Foundation metadata query. No Apple events, automation or app launch.
// Return only exact matches, including localized Finder display names.
const macQuery = String.raw`
ObjC.import("Foundation")
const fm = $.NSFileManager.defaultManager
const wanted = ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey("KOVA_APP_NAME"))
const matches = []
function visit(root, depth) {
  if (!fm.fileExistsAtPath(root)) return
  const names = ObjC.deepUnwrap(fm.contentsOfDirectoryAtPathError(root, Ref())) || []
  names.forEach(function (name) {
    if (name[0] === ".") return
    const path = root + "/" + name
    if (ObjC.unwrap($(path).stringByResolvingSymlinksInPath) !== path) return
    if (!/\.app$/i.test(name)) {
      if (!depth && name.indexOf(".") < 0) {
        const directory = Ref()
        if (fm.fileExistsAtPathIsDirectory(path, directory) && directory[0]) visit(path, 1)
      }
      return
    }
    const label = ObjC.unwrap(fm.displayNameAtPath(path)).replace(/\.app$/i,"")
    if (label.normalize("NFC").toLowerCase() !== wanted) return
    matches.push({label:label, path:path})
  })
}
;["/Applications", ObjC.unwrap($.NSHomeDirectory()) + "/Applications", "/System/Applications"].forEach(function (p) { visit(p, 0) })
JSON.stringify(matches)
`;

const macRoots = ["/Applications", posix.join(homedir(), "Applications"), "/System/Applications"];
// Use only a literal directory-name match if the Finder metadata bridge is
// unavailable. Do not follow symlinks or let a requested name compose a path.
async function macFolders(name, signal) {
  const matches = [];
  async function visit(root, deep) {
    signal?.throwIfAborted();
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EACCES" || error.code === "EPERM") return;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const path = posix.join(root, entry.name);
      if (/\.app$/i.test(entry.name)) {
        const label = entry.name.slice(0, -4);
        if (fold(label) === fold(name)) matches.push({ label, path });
      } else if (deep && !entry.name.includes(".")) await visit(path, false);
    }
  }
  for (const root of macRoots) await visit(root, true);
  return matches;
}

async function macApp(name, options) {
  let rows;
  try {
    const { stdout } = await run(
      "/usr/bin/osascript",
      ["-l", "JavaScript", "-e", macQuery],
      options,
    );
    rows = JSON.parse(stdout);
  } catch (error) {
    if (options.signal?.aborted || error.killed) throw error;
    rows = await macFolders(name, options.signal);
  }
  if (!Array.isArray(rows) || rows.length !== 1) return rows;
  const { label, path } = rows[0];
  const plist = posix.join(path, "Contents/Info.plist");
  if (fold(await realpath(plist)) !== fold(plist)) throw Error("Unsupported bundle");
  let info;
  try {
    const { stdout } = await run(
      "/usr/bin/plutil",
      ["-convert", "json", "-o", "-", plist],
      options,
    );
    info = JSON.parse(stdout);
  } catch (error) {
    if (options.signal?.aborted || error.killed) throw error;
    // Plists with binary data cannot be converted wholesale to JSON. Extract
    // only the launch metadata in that case. Missing required keys fail closed.
    info = {};
    for (const key of [
      "CFBundleIdentifier",
      "CFBundleExecutable",
      "CFBundlePackageType",
      "LSBackgroundOnly",
      "LSUIElement",
    ]) {
      try {
        const { stdout } = await run(
          "/usr/bin/plutil",
          ["-extract", key, "raw", "-o", "-", plist],
          options,
        );
        info[key] = stdout.trimEnd();
      } catch (e) {
        if (!key.startsWith("LS") || e.code !== 1 || options.signal?.aborted) throw e;
      }
    }
  }
  const flag = (value) => /^(1|true|yes)$/i.test(String(value));
  return [
    {
      label,
      path,
      id: info.CFBundleIdentifier,
      binary: info.CFBundleExecutable,
      gui:
        info.CFBundlePackageType === "APPL" &&
        !flag(info.LSBackgroundOnly) &&
        !flag(info.LSUIElement),
    },
  ];
}

// Match registered Start entries and signed desktop App Paths. Some Windows
// Server images do not expose StartLayout or shell:AppsFolder at all. Never
// execute a shortcut, use a registry command line or inherit its arguments.
const windowsQuery = String.raw`
$ErrorActionPreference = 'Stop'
$WarningPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
# This process is Windows PowerShell, even when Electron was started by pwsh.
# Resolve Windows' own desktop modules before any discovery or signature check.
$env:PSModulePath = $PSHOME + '\Modules'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
function Exact([string]$text) {
  return $text -and $text.Normalize().ToLowerInvariant() -ceq $env:KOVA_APP_NAME
}
$matchesFound = @()
try { $matchesFound = @(Get-StartApps | Where-Object { Exact $_.Name }) } catch { $matchesFound = @() }
if ($matchesFound.Count -gt 1) { '[{},{}]'; exit }
$item = $matchesFound[0]
$label = [string]$item.Name
$id = [string]$item.AppID
$packaged = $id -match '^[a-z0-9.-]+_[a-z0-9]+![a-z0-9.-]+$'
if ($packaged) {
  $family,$entry = $id.Split('!')
  $pkg = @(Get-AppxPackage | Where-Object { $_.PackageFamilyName -eq $family })
  if ($pkg.Count -ne 1 -or $pkg[0].IsDevelopmentMode -or $pkg[0].SignatureKind -notin 'System','Store') { throw 'Unsupported package' }
  $manifest = Get-AppxPackageManifest -Package $pkg[0].PackageFullName
  $app = @($manifest.Package.Applications.Application | Where-Object { $_.Id -eq $entry })
  if ($app.Count -ne 1 -or !$app[0].Executable) { throw 'Unknown app' }
  $root = $pkg[0].InstallLocation + '\'
  $path = [IO.Path]::GetFullPath($root + $app[0].Executable)
  if (!$path.StartsWith($root,[StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid app' }
  $publisher = $pkg[0].PackageFullName
} else {
  $roots = @([Environment]::GetFolderPath('ProgramFiles'), [Environment]::GetFolderPath('ProgramFilesX86'),
    ([Environment]::GetFolderPath('LocalApplicationData') + '\Programs'))
  $localRoot = [Environment]::GetFolderPath('LocalApplicationData') + '\'
  function TrustedLocation([string]$candidate) {
    if ($candidate -notmatch '^[a-z]:\\[^:]+\.exe$' -or [IO.Path]::GetFullPath($candidate) -ne $candidate) { return $false }
    foreach ($base in $roots) {
      if ($base -and $candidate.StartsWith(($base + '\'),[StringComparison]::OrdinalIgnoreCase)) { return $true }
    }
    # Signed per-user applications with a vendor-specific application folder.
    if ($candidate.StartsWith($localRoot, [StringComparison]::OrdinalIgnoreCase)) {
      $suffix = $candidate.Substring($localRoot.Length)
      return $suffix -match '^(?!Temp\\|Packages\\)(?:[^\\]+\\){1,3}(?:Application|app-[0-9.]+)\\[^\\]+\.exe$'
    }
    return $false
  }
  $path = $null
  if ($id -and $id -notmatch '[:\\/]') {
    try {
      $folder = (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder')
      $link = $folder.ParseName($id)
      if ($link -and !$link.ExtendedProperty('System.Link.Arguments')) {
        $candidate = [string]$link.ExtendedProperty('System.Link.TargetParsingPath')
        if (TrustedLocation $candidate) { $path = $candidate }
      }
    } catch { $path = $null }
  }
  if (!$path) {
    $found = @{}
    foreach ($hive in 'HKLM:', 'HKCU:') {
      foreach ($branch in 'SOFTWARE', 'SOFTWARE\WOW6432Node') {
        $key = $hive + '\' + $branch + '\Microsoft\Windows\CurrentVersion\App Paths'
        foreach ($entry in (Get-ChildItem -LiteralPath $key -ErrorAction SilentlyContinue)) {
          try {
            $candidate = ([string]$entry.GetValue('')).Trim('"')
            if (!(TrustedLocation $candidate) -or [IO.Path]::GetFileName($candidate) -ne $entry.PSChildName) { continue }
            $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($candidate)
            foreach ($display in $version.FileDescription, $version.ProductName) {
              if (Exact $display) { $found[$candidate] = $display }
            }
          } catch { continue }
        }
      }
    }
    if (!$found.Count) { '[]'; exit }
    if ($found.Count -ne 1) { '[{},{}]'; exit }
    $path = @($found.Keys)[0]
    $label = $found[$path]
    $id = 'AppPaths.' + [IO.Path]::GetFileName($path)
  }
  Import-Module ($PSHOME + '\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop
  $signature = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $path
  if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate) { throw 'Unverified app' }
  $publisher = $signature.SignerCertificate.Thumbprint
}
if ($path -notmatch '^[a-z]:\\[^:]+\.exe$') { throw 'Invalid executable' }
$file = Get-Item -LiteralPath $path
$reader = [IO.BinaryReader]::new([IO.File]::OpenRead($path))
try {
  if ($reader.ReadUInt16() -ne 0x5a4d) { throw 'Missing executable' }
  $reader.BaseStream.Position = 60
  $offset = $reader.ReadInt32()
  $reader.BaseStream.Position = $offset
  if ($reader.ReadUInt32() -ne 0x4550) { throw 'Invalid executable' }
  $reader.BaseStream.Position = $offset + 24 + 68
  if ($reader.ReadUInt16() -ne 2) { throw 'Not a GUI application' }
} finally { $reader.Dispose() }
$row = @{label=$label; path=$path; id=$id; gui=$true; binary=$file.Name; original=$file.VersionInfo.OriginalFilename; publisher=$publisher; packaged=$packaged}
ConvertTo-Json -InputObject @($row) -Compress
`;

const system = process.env.SystemRoot || "C:\\Windows";
async function discover(platform, name, signal) {
  const options = {
    signal,
    timeout: 20000,
    windowsHide: true,
    env: { ...process.env, KOVA_APP_NAME: fold(name) },
  };
  if (platform === "darwin") return macApp(name, options);
  const { stdout } = await run(
    win32.join(system, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-Command", windowsQuery],
    options,
  );
  return JSON.parse(stdout.trim());
}

// Some installed applications acquire Finder attributes after signing. Never
// delete attributes or alter the bundle. Only this specific diagnostic can use
// the installed-app checks. Both the full signature and Gatekeeper must pass.
export async function verifyMacBundle(path, signal, check = run) {
  const options = { signal, env: { ...process.env, LC_ALL: "C" } };
  async function verify(program, flags, timeout) {
    signal?.throwIfAborted();
    const started = Date.now();
    try {
      await check(program, flags, { ...options, timeout });
    } catch (error) {
      signal?.throwIfAborted();
      if (error.killed) {
        throw new Error(
          program + " " + flags[0] + " stopped after " + (Date.now() - started) + " ms",
          { cause: error },
        );
      }
      throw error;
    }
  }
  const args = ["--verify", "--all-architectures", "-R=anchor apple generic", path];
  try {
    await verify("/usr/bin/codesign", ["--strict", ...args], 45000);
  } catch (error) {
    signal?.throwIfAborted();
    const diagnostic = String(error.stderr || "").split(/\r?\n/, 1)[0];
    if (
      error.killed ||
      error.code !== 1 ||
      diagnostic !== path + ": resource fork, Finder information, or similar detritus not allowed"
    )
      throw error;
    // A cold recursive check reads every architecture of every nested helper.
    await verify("/usr/bin/codesign", ["--deep", ...args], 90000);
    // Gatekeeper performs its own assessment after the recursive check.
    // On a cold Intel Mac a large signed bundle can take over 45 seconds
    // in this phase alone. A timeout still rejects the entire launch.
    await verify("/usr/sbin/spctl", ["--assess", "--type", "execute", path], 120000);
  }
}

async function fingerprint(platform, row, signal) {
  const mac = platform === "darwin";
  const file = mac ? posix.join(row.path, "Contents/MacOS", row.binary) : row.path;
  if (fold(await realpath(file)) !== fold(file)) throw Error("Unsupported link");
  if (mac) {
    // Launch Services accepts document bundles and script applets as well as
    // apps. Only signed Mach-O applications are valid here.
    const handle = await openFile(file, "r");
    try {
      const magic = Buffer.alloc(4);
      await handle.read(magic, 0, 4, 0);
      if (
        !["cffaedfe", "feedfacf", "cafebabe", "bebafeca", "cafebabf", "bfbafeca"].includes(
          magic.toString("hex"),
        )
      )
        throw Error("Unsupported executable");
    } finally {
      await handle.close();
    }
    await verifyMacBundle(row.path, signal);
  }
  const st = await stat(file, { bigint: true });
  if (!st.isFile()) throw Error("Unsupported target");
  return [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].map(String).join(":");
}

async function start(platform, row, signal) {
  signal.throwIfAborted();
  if (platform === "darwin") {
    await run("/usr/bin/open", [row.path], { signal, timeout: 15000 });
    return;
  }
  const child = row.packaged
    ? spawn(win32.join(system, "explorer.exe"), ["shell:AppsFolder\\" + row.id], {
        stdio: "ignore",
      })
    : spawn(row.path, [], { stdio: "ignore" });
  await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

// The dependency boundary lets offline tests check identity changes without
// opening real applications. Never expose this factory through IPC.
export function installedResolver(list = discover, inspect = fingerprint, open = start) {
  return async function resolve(platform, name, signal) {
    if (!["win32", "darwin"].includes(platform) || !isInstalledName(name)) return null;
    signal?.throwIfAborted();
    const rows = await list(platform, name, signal);
    if (!Array.isArray(rows) || rows.length > 1) throw Error("Ambiguous app");
    if (!rows.length) return null;
    const row = Object.freeze({ ...rows[0] });
    const { label, id, path, binary, original, publisher, packaged } = row;
    const mac = platform === "darwin";
    if (
      row.gui !== true ||
      !isInstalledName(label) ||
      fold(label) !== fold(name) ||
      typeof id !== "string" ||
      !id ||
      builtinID.test(id) ||
      restricted.test(id) ||
      typeof path !== "string" ||
      !path ||
      typeof binary !== "string" ||
      !binary ||
      !isInstalledName(binary.replace(/\.exe$/i, "")) ||
      (original && !isInstalledName(original.replace(/\.exe$/i, ""))) ||
      (mac
        ? !macRoots.some((root) => path.startsWith(root + "/")) ||
          !/\.app$/i.test(path) ||
          posix.normalize(path) !== path ||
          !isInstalledName(posix.basename(path).slice(0, -4))
        : typeof packaged !== "boolean" ||
          !publisher ||
          !/^[a-z]:\\[^:]+\.exe$/i.test(path) ||
          win32.normalize(path) !== path ||
          fold(win32.basename(path)) !== fold(binary) ||
          (packaged && !/^[a-z0-9.-]+_[a-z0-9]+![a-z0-9.-]+$/i.test(id)))
    )
      throw Error("Unsupported app");
    const stamp = await inspect(platform, row, signal);
    const identity = JSON.stringify([
      platform,
      label,
      id,
      path,
      binary,
      publisher,
      packaged,
      stamp,
    ]);
    let used = false;
    return Object.freeze({
      label,
      identity,
      iconPath: path,
      async launch(approvalSignal) {
        approvalSignal.throwIfAborted();
        if (used) throw Error("Launch already requested");
        used = true;
        const current = await resolve(platform, name, approvalSignal);
        if (current?.identity !== identity) throw Error("App changed");
        approvalSignal.throwIfAborted();
        await open(platform, row, approvalSignal);
      },
    });
  };
}

const local = installedResolver();
export async function resolveInstalled(platform, name, signal) {
  return platform === process.platform ? local(platform, name, signal) : null;
}
