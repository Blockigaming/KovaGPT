"""Credential-free checks of the actual iOS build and archive, not App Store validation."""
import argparse
import json
import plistlib
import re
import struct
from pathlib import Path

APP = "com.kovagpt.chat"
WIDGET = APP + ".widgets"
REQUIRED_REASONS = {
    "NSPrivacyAccessedAPICategoryUserDefaults": "CA92.1",
    "NSPrivacyAccessedAPICategorySystemBootTime": "35F9.1",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def plist(path):
    with path.open("rb") as stream:
        return plistlib.load(stream)


def check_icon(root):
    catalog = root / "ios/KovaChat/Assets.xcassets/AppIcon.appiconset"
    content = json.loads((catalog / "Contents.json").read_text())
    entries = [entry for entry in content["images"] if entry.get("size") == "1024x1024"]
    require(len(entries) == 1, "Expected exactly one 1024px App Store icon")
    data = (catalog / entries[0]["filename"]).read_bytes()
    require(data[:8] == b"\x89PNG\r\n\x1a\n", "App icon must be PNG")
    width, height, _, color = struct.unpack(">IIBB", data[16:26])
    require((width, height) == (1024, 1024), "App icon must be 1024x1024")
    require(color in (0, 2, 3), "App icon must not have an alpha channel")
    offset = 8
    while offset + 12 <= len(data):
        length = int.from_bytes(data[offset:offset + 4], "big")
        name = data[offset + 4:offset + 8]
        require(name != b"tRNS", "App icon must not have transparency")
        offset += length + 12
        if name == b"IEND":
            require(offset == len(data), "Unexpected bytes after App Store icon")
            return
    raise ValueError("Invalid PNG chunks")


def check_bundle(app, *, production):
    info = plist(app / "Info.plist")
    widget = app / "PlugIns/KovaChatWidgets.appex"
    widget_info = plist(widget / "Info.plist")
    require(info.get("CFBundleIdentifier") == APP, "Incorrect application bundle identifier")
    require(widget_info.get("CFBundleIdentifier") == WIDGET, "Incorrect widget bundle identifier")
    require(info.get("CFBundlePackageType") == "APPL", "App is not an application bundle")
    require(widget_info.get("CFBundlePackageType") == "XPC!", "Widget is not an app extension")
    require(info.get("CFBundleDisplayName") == "KovaGPT", "Incorrect application display name")
    require(widget_info.get("NSExtension", {}).get("NSExtensionPointIdentifier") ==
            "com.apple.widgetkit-extension", "Incorrect widget extension point")
    for key in ("CFBundleShortVersionString", "CFBundleVersion"):
        value = info.get(key, "")
        require(isinstance(value, str) and bool(re.fullmatch(r"\d+(\.\d+){0,2}", value)),
                "Invalid " + key)
        require(widget_info.get(key) == value, "App and widget versions differ: " + key)
    for bundle, metadata in ((app, info), (widget, widget_info)):
        executable = metadata.get("CFBundleExecutable")
        require(isinstance(executable, str) and (bundle / executable).is_file(),
                "Missing bundle executable: " + str(bundle))
        require(metadata.get("MinimumOSVersion") == "17.0", "Unexpected minimum iOS version")
        require(set(metadata.get("UIDeviceFamily", [])) == {1, 2}, "iPhone/iPad support missing")
    require((app / "Assets.car").is_file(), "Missing compiled assets")
    for key in ("NSCameraUsageDescription", "NSMicrophoneUsageDescription", "NSFaceIDUsageDescription"):
        require(bool(info.get(key)), "Missing privacy permission explanation: " + key)
    require("audio" in info.get("UIBackgroundModes", []), "Missing native voice background audio mode")
    schemes = {item for record in info.get("CFBundleURLTypes", [])
               for item in record.get("CFBundleURLSchemes", [])}
    require("kovagpt-native" in schemes, "Native OAuth and widget callback scheme missing")
    ats = info.get("NSAppTransportSecurity", {})
    for key in ("NSAllowsArbitraryLoads", "NSAllowsArbitraryLoadsInWebContent",
                "NSAllowsArbitraryLoadsForMedia"):
        require(not ats.get(key), "Unexpected broad ATS exception: " + key)
    if production:
        require(not info.get("KovaChatStagingHost"), "Release bundle must not select a staging host")
    privacy = plist(app / "PrivacyInfo.xcprivacy")
    reasons = {record["NSPrivacyAccessedAPIType"]: record["NSPrivacyAccessedAPITypeReasons"]
               for record in privacy["NSPrivacyAccessedAPITypes"]}
    for category, reason in REQUIRED_REASONS.items():
        require(reason in reasons.get(category, []), "Missing privacy reason: " + category)
    print("Bundle checks passed:", app.name, info["CFBundleShortVersionString"],
          info["CFBundleVersion"])


def check_archive(archive):
    app = archive / "Products/Applications/KovaChat.app"
    require(app.is_dir(), "Archive is missing its distributable application")
    check_bundle(app, production=True)
    applications = list((archive / "Products/Applications").glob("*.app"))
    require(applications == [app], "Archive must contain exactly one top-level application")
    require((archive / "Info.plist").is_file(), "Missing Xcode archive metadata")
    for name in ("KovaChat.app", "KovaChatWidgets.appex"):
        require((archive / "dSYMs" / (name + ".dSYM")).is_dir(), "Missing dSYM: " + name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path("."))
    artifact = parser.add_mutually_exclusive_group(required=True)
    artifact.add_argument("--app", type=Path)
    artifact.add_argument("--archive", type=Path)
    args = parser.parse_args()
    check_icon(args.root)
    if args.archive:
        check_archive(args.archive)
    else:
        check_bundle(args.app, production=False)
