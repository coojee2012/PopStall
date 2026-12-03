#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///

# ─── How to run ───
# 1. Install uv (if not installed):
#      curl -LsSf https://astral.sh/uv/install.sh | sh
# 2. Run directly (no venv, no pip install needed):
#      uv run scripts/android-post-init.py
# 3. Or make executable and run:
#      chmod +x scripts/android-post-init.py && ./scripts/android-post-init.py
# ──────────────────

from __future__ import annotations

import io
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Final

ANDROID_NS = "http://schemas.android.com/apk/res/android"
PROJECT = Path(__file__).resolve().parents[1]
OVERLAY = PROJECT / "src-tauri" / "android"
GENERATED_ANDROID = PROJECT / "src-tauri" / "gen" / "android"
GENERATED_MAIN = GENERATED_ANDROID / "app" / "src" / "main"

NETWORK_CONFIG_ATTR: Final[str] = f"{{{ANDROID_NS}}}networkSecurityConfig"
NETWORK_CONFIG_VALUE: Final[str] = "@xml/network_security_config"
ACTIVITY_NAME_ATTR: Final[str] = f"{{{ANDROID_NS}}}name"
ACTIVITY_EXPORTED_ATTR: Final[str] = f"{{{ANDROID_NS}}}exported"
SOFT_INPUT_MODE_ATTR: Final[str] = f"{{{ANDROID_NS}}}windowSoftInputMode"
SOFT_INPUT_MODE_VALUE: Final[str] = "adjustResize"
HARDWARE_ACCELERATED_ATTR: Final[str] = f"{{{ANDROID_NS}}}hardwareAccelerated"
HARDWARE_ACCELERATED_VALUE: Final[str] = "true"
STAGE_ACTIVITY_NAME: Final[str] = "app.popstall.android.StageActivity"
GRADLE_PROPERTIES = GENERATED_ANDROID / "gradle.properties"
APP_BUILD_GRADLE = GENERATED_ANDROID / "app" / "build.gradle.kts"
MLKIT_DEPENDENCY: Final[str] = (
    '    implementation("com.google.mlkit:text-recognition-chinese:16.0.1")'
)
MLKIT_MARKER: Final[str] = "com.google.mlkit:text-recognition-chinese"
RELEASE_SIGNING_START: Final[str] = "    // android-post-init: release signing start"
RELEASE_SIGNING_END: Final[str] = "    // android-post-init: release signing end"
RELEASE_SIGNING_BLOCK: Final[str] = f"""    // android-post-init: release signing start
    signingConfigs {{
        create("release") {{
            // Local builds default to the Android debug keystore so the APK is installable.
            // Production builds should override these with a dedicated release keystore.
            val keystorePath = System.getenv("POPSTALL_ANDROID_KEYSTORE")
                ?: "${{System.getProperty("user.home")}}/.android/debug.keystore"
            keyAlias = System.getenv("POPSTALL_ANDROID_KEY_ALIAS") ?: "androiddebugkey"
            keyPassword = System.getenv("POPSTALL_ANDROID_KEY_PASSWORD") ?: "android"
            storeFile = file(keystorePath)
            storePassword = System.getenv("POPSTALL_ANDROID_KEYSTORE_PASSWORD") ?: "android"
        }}
    }}
    // android-post-init: release signing end"""
SYSTEM_PROPERTIES: Final[dict[str, str]] = {
    "systemProp.java.net.useSystemProxies": "false",
    "systemProp.http.proxyHost": "",
    "systemProp.https.proxyHost": "",
}


class AndroidPostInitError(Exception):
    """Raised when a generated Android project cannot be patched."""


def fail(message: str) -> int:
    print(f"android-post-init: {message}", file=sys.stderr)
    return 1


def local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def write_bytes_if_changed(target: Path, data: bytes) -> bool:
    """Write data only when target differs; return True when bytes changed."""
    if target.exists() and target.read_bytes() == data:
        return False
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return True


def patch_manifest(manifest: Path) -> int | None:
    source_config = OVERLAY / "network_security_config.xml"
    target_config = GENERATED_MAIN / "res" / "xml" / "network_security_config.xml"
    if not source_config.exists():
        return fail(f"missing tracked overlay: {source_config}")

    ET.register_namespace("android", ANDROID_NS)
    tree = ET.parse(manifest)
    application = next(
        (
            element
            for element in tree.getroot().iter()
            if local_name(element.tag) == "application"
        ),
        None,
    )
    if application is None:
        return fail(f"no <application> element in {manifest}")

    changed = False
    if application.get(NETWORK_CONFIG_ATTR) != NETWORK_CONFIG_VALUE:
        application.set(NETWORK_CONFIG_ATTR, NETWORK_CONFIG_VALUE)
        changed = True
    activity_names = {
        element.get(ACTIVITY_NAME_ATTR)
        for element in application.iter()
        if local_name(element.tag) == "activity"
    }
    if STAGE_ACTIVITY_NAME not in activity_names:
        ET.SubElement(
            application,
            "activity",
            {
                ACTIVITY_NAME_ATTR: STAGE_ACTIVITY_NAME,
                ACTIVITY_EXPORTED_ATTR: "false",
                HARDWARE_ACCELERATED_ATTR: HARDWARE_ACCELERATED_VALUE,
            },
        )
        changed = True
    for element in application.iter():
        if local_name(element.tag) != "activity":
            continue
        if element.get(SOFT_INPUT_MODE_ATTR) != SOFT_INPUT_MODE_VALUE:
            element.set(SOFT_INPUT_MODE_ATTR, SOFT_INPUT_MODE_VALUE)
            changed = True
        # Stage WebView media needs GPU; pin it even if the OEM application default flips.
        if (
            element.get(ACTIVITY_NAME_ATTR) == STAGE_ACTIVITY_NAME
            and element.get(HARDWARE_ACCELERATED_ATTR) != HARDWARE_ACCELERATED_VALUE
        ):
            element.set(HARDWARE_ACCELERATED_ATTR, HARDWARE_ACCELERATED_VALUE)
            changed = True

    if changed:
        buffer = io.BytesIO()
        tree.write(buffer, encoding="utf-8", xml_declaration=True)
        write_bytes_if_changed(manifest, buffer.getvalue())
        print(f"android-post-init: patched {manifest}")
    else:
        print(f"android-post-init: already patched {manifest}")

    copied = write_bytes_if_changed(target_config, source_config.read_bytes())
    print(f"android-post-init: {'wrote' if copied else 'unchanged'} {target_config}")
    return None


def patch_kotlin_sources() -> int | None:
    sources = sorted((OVERLAY / "kotlin").glob("*.kt"))
    if not sources:
        return fail(f"missing tracked Kotlin overlays: {OVERLAY / 'kotlin'}")
    package_match = re.search(
        r"^package\s+([\w.]+)", sources[0].read_text(), flags=re.MULTILINE
    )
    if package_match is None:
        raise AndroidPostInitError(f"no package declaration: {sources[0]}")
    package = package_match.group(1)
    package_dir = Path(*package.split("."))

    for source_root in (GENERATED_MAIN / "java", GENERATED_MAIN / "kotlin"):
        if not source_root.is_dir():
            continue
        for source in sources:
            target = source_root / package_dir / source.name
            copied = write_bytes_if_changed(target, source.read_bytes())
            print(f"android-post-init: {'wrote' if copied else 'unchanged'} {target}")
        return None

    return fail(f"no generated Kotlin/Java source root under {GENERATED_MAIN}")


def patch_gradle_properties() -> int | None:
    if not GRADLE_PROPERTIES.exists():
        return fail(f"missing generated Gradle properties: {GRADLE_PROPERTIES}")

    lines = GRADLE_PROPERTIES.read_text().splitlines()
    seen: set[str] = set()
    patched: list[str] = []
    for line in lines:
        match = re.match(r"^\s*([^#=]+?)\s*=", line)
        if match and match.group(1) in SYSTEM_PROPERTIES:
            key = match.group(1)
            patched.append(f"{key}={SYSTEM_PROPERTIES[key]}")
            seen.add(key)
        else:
            patched.append(line)
    for key, value in SYSTEM_PROPERTIES.items():
        if key not in seen:
            patched.append(f"{key}={value}")

    data = ("\n".join(patched) + "\n").encode()
    if write_bytes_if_changed(GRADLE_PROPERTIES, data):
        print(f"android-post-init: patched {GRADLE_PROPERTIES}")
    else:
        print(f"android-post-init: already patched {GRADLE_PROPERTIES}")
    return None


def patch_release_signing() -> int | None:
    if not APP_BUILD_GRADLE.exists():
        return fail(f"missing generated Gradle build file: {APP_BUILD_GRADLE}")

    source = APP_BUILD_GRADLE.read_text()
    patched = source

    if RELEASE_SIGNING_START not in patched:
        anchor = "    buildTypes {"
        if anchor not in patched:
            return fail(f"missing buildTypes block in {APP_BUILD_GRADLE}")
        patched = patched.replace(
            anchor,
            f"{RELEASE_SIGNING_BLOCK}\n\n{anchor}",
            1,
        )

    signing_config_line = '            signingConfig = signingConfigs.getByName("release")'
    if signing_config_line.strip() not in patched:
        release_anchor = '        getByName("release") {\n'
        if release_anchor not in patched:
            return fail(f"missing release build type in {APP_BUILD_GRADLE}")
        patched = patched.replace(
            release_anchor,
            f"{release_anchor}{signing_config_line}\n",
            1,
        )

    if write_bytes_if_changed(APP_BUILD_GRADLE, patched.encode()):
        print(f"android-post-init: patched {APP_BUILD_GRADLE}")
    else:
        print(f"android-post-init: already patched {APP_BUILD_GRADLE}")
    return None


def patch_mlkit_dependency() -> int | None:
    """Add the offline Chinese text-recognition model to the generated app."""
    if not APP_BUILD_GRADLE.exists():
        return fail(f"missing generated Gradle build file: {APP_BUILD_GRADLE}")

    source = APP_BUILD_GRADLE.read_text()
    if MLKIT_MARKER in source:
        print(f"android-post-init: already patched {APP_BUILD_GRADLE} (ML Kit)")
        return None

    anchor = "dependencies {"
    if anchor not in source:
        return fail(f"missing dependencies block in {APP_BUILD_GRADLE}")
    patched = source.replace(anchor, f"{anchor}\n{MLKIT_DEPENDENCY}", 1)
    if write_bytes_if_changed(APP_BUILD_GRADLE, patched.encode()):
        print(f"android-post-init: patched {APP_BUILD_GRADLE} (ML Kit)")
    return None


def main() -> int:
    manifest = GENERATED_MAIN / "AndroidManifest.xml"
    if not manifest.exists():
        return fail(f"missing generated manifest: {manifest}")
    for step in (
        patch_manifest(manifest),
        patch_kotlin_sources(),
        patch_gradle_properties(),
        patch_release_signing(),
        patch_mlkit_dependency(),
    ):
        if step is not None:
            return step
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
