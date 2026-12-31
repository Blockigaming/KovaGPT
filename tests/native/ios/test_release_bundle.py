"""Negative tests prevent an incomplete archive from becoming a false green."""
import plistlib
import tempfile
import unittest
from pathlib import Path

from check_release_bundle import APP, WIDGET, check_bundle, check_icon


class BundleAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.app = Path(self.temp.name) / "KovaChat.app"
        self.widget = self.app / "PlugIns/KovaChatWidgets.appex"
        self.widget.mkdir(parents=True)
        shared = {
            "CFBundleShortVersionString": "1.0.0",
            "CFBundleVersion": "1",
            "MinimumOSVersion": "17.0",
            "UIDeviceFamily": [1, 2],
        }
        self.info = dict(shared, CFBundleIdentifier=APP, CFBundlePackageType="APPL",
                         CFBundleExecutable="KovaChat", CFBundleDisplayName="KovaGPT",
                         NSCameraUsageDescription="Camera", NSMicrophoneUsageDescription="Voice",
                         NSFaceIDUsageDescription="Lock", UIBackgroundModes=["audio"],
                         CFBundleURLTypes=[{"CFBundleURLSchemes": ["kovagpt-native"]}],
                         KovaChatStagingHost="")
        self.widget_info = dict(shared, CFBundleIdentifier=WIDGET, CFBundlePackageType="XPC!",
                                CFBundleExecutable="KovaChatWidgets",
                                NSExtension={"NSExtensionPointIdentifier": "com.apple.widgetkit-extension"})
        self.privacy = {
            "NSPrivacyAccessedAPITypes": [
                {"NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryUserDefaults",
                 "NSPrivacyAccessedAPITypeReasons": ["CA92.1"]},
                {"NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategorySystemBootTime",
                 "NSPrivacyAccessedAPITypeReasons": ["35F9.1"]},
            ],
        }
        for path in [self.app / "KovaChat", self.widget / "KovaChatWidgets", self.app / "Assets.car"]:
            path.touch()
        self.record()

    def record(self):
        for path, contents in [(self.app / "Info.plist", self.info),
                               (self.widget / "Info.plist", self.widget_info),
                               (self.app / "PrivacyInfo.xcprivacy", self.privacy)]:
            path.write_bytes(plistlib.dumps(contents))

    def test_complete_bundle(self):
        check_bundle(self.app, production=True)
        check_icon(Path("."))

    def test_reject_wrong_app_identity(self):
        self.info["CFBundleIdentifier"] = "com.example.wrong"
        self.record()
        with self.assertRaisesRegex(ValueError, "application bundle identifier"):
            check_bundle(self.app, production=True)

    def test_reject_widget_version_mismatch(self):
        self.widget_info["CFBundleVersion"] = "2"
        self.record()
        with self.assertRaisesRegex(ValueError, "versions differ"):
            check_bundle(self.app, production=True)

    def test_reject_missing_privacy_reason(self):
        self.privacy["NSPrivacyAccessedAPITypes"].pop()
        self.record()
        with self.assertRaisesRegex(ValueError, "Missing privacy reason"):
            check_bundle(self.app, production=True)

    def test_reject_release_staging_origin(self):
        self.info["KovaChatStagingHost"] = "staging.kovagpt.com"
        self.record()
        check_bundle(self.app, production=False)
        with self.assertRaisesRegex(ValueError, "Release bundle"):
            check_bundle(self.app, production=True)

    def test_reject_unsafe_transport(self):
        self.info["NSAppTransportSecurity"] = {"NSAllowsArbitraryLoads": True}
        self.record()
        with self.assertRaisesRegex(ValueError, "ATS exception"):
            check_bundle(self.app, production=True)

    def test_reject_missing_widget_binary(self):
        (self.widget / "KovaChatWidgets").unlink()
        with self.assertRaisesRegex(ValueError, "Missing bundle executable"):
            check_bundle(self.app, production=True)


if __name__ == "__main__":
    unittest.main()
