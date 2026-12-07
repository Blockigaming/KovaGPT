"""Generate the small public Japanese/Korean font subsets from pinned OFL sources.

Run with Python 3, fonttools and brotli installed, from the repository root.
The input fonts are downloaded and checked against official Google Fonts Git blob IDs.
No third-party font request is made by the deployed application.
"""
import hashlib
import json
import pathlib
import tempfile
import urllib.request

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "fonts"
UPSTREAM = "4662aa00aa3cbe69de11428b65ead922c2ab9683"
LICENSE_BLOB = "1c9f43281b8f216c5461fe9ac729afbade7724e4"
FONTS = {
    "japanese": ("notosansjp", "NotoSansJP", "cdd8f083c1f5928ff3361f8cda4d3fc9462cbe89"),
    "korean": ("notosanskr", "NotoSansKR", "b386890ba945e1f39448a6b59f20c5d194f58808"),
}


def download(directory, name, expected):
    url = f"https://raw.githubusercontent.com/google/fonts/{UPSTREAM}/ofl/{directory}/{name}"
    with urllib.request.urlopen(url, timeout=90) as response:
        data = response.read()
    blob = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    if blob != expected:
        raise RuntimeError(f"Upstream blob mismatch: {name}: {blob}")
    return data


def authored_characters():
    source = "\n".join(
        (ROOT / file).read_text(encoding="utf-8")
        for file in ("src/lib/locales.ts", "src/lib/website-languages.ts")
    )
    ranges = (
        (0x3000, 0x30FF),  # CJK punctuation, hiragana and katakana
        (0x3400, 0x9FFF),  # CJK ideographs
        (0x1100, 0x11FF),  # Hangul jamo
        (0x3130, 0x318F),  # Hangul compatibility jamo
        (0xAC00, 0xD7AF),  # Hangul syllables
        (0xFF00, 0xFFEF),  # Fullwidth and halfwidth forms
    )
    return {ord(char) for char in source if any(lo <= ord(char) <= hi for lo, hi in ranges)}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    authored = authored_characters()
    manifest = {"upstreamCommit": UPSTREAM, "license": "OFL-1.1", "fonts": []}
    with tempfile.TemporaryDirectory() as directory:
        for language, (folder, family, blob) in FONTS.items():
            data = download(folder, family + "%5Bwght%5D.ttf", blob)
            input_file = pathlib.Path(directory) / f"{language}.ttf"
            input_file.write_bytes(data)
            font = TTFont(input_file, recalcTimestamp=False)
            cmap = font.getBestCmap()
            # Require every authored character of the language's own script.
            if language == "japanese":
                required = {
                    code for code in authored
                    if 0x3000 <= code <= 0x30FF or 0x3400 <= code <= 0x9FFF
                }
            else:
                required = {
                    code for code in authored
                    if 0x1100 <= code <= 0x11FF or 0x3130 <= code <= 0x318F or 0xAC00 <= code <= 0xD7AF
                }
            if not required or not required.issubset(cmap):
                raise RuntimeError(f"Missing authored {language} glyphs: {required - set(cmap)}")
            covered = authored.intersection(cmap)
            options = subset.Options()
            options.flavor = "woff2"
            options.name_IDs = ["*"]
            options.name_legacy = True
            options.name_languages = ["*"]
            options.recalc_timestamp = False
            sub = subset.Subsetter(options=options)
            sub.populate(unicodes=covered)
            sub.subset(font)
            font.flavor = "woff2"
            output = OUT / f"kova-website-{language}.woff2"
            font.save(output)
            font.close()
            with TTFont(output) as final:
                if not required.issubset(final.getBestCmap()):
                    raise RuntimeError(f"Incomplete subset: {language}")
                axes = {axis.axisTag: (axis.minValue, axis.maxValue) for axis in final["fvar"].axes}
                if axes.get("wght") != (100.0, 900.0):
                    raise RuntimeError(f"Unexpected weight range: {axes}")
            result = output.read_bytes()
            if len(result) > 200_000:
                raise RuntimeError(f"Unexpected subset size: {output.name}: {len(result)}")
            manifest["fonts"].append({
                "file": output.name,
                "upstreamGitBlob": blob,
                "sha256": hashlib.sha256(result).hexdigest(),
                "bytes": len(result),
                "codepoints": [f"U+{code:04X}" for code in sorted(covered)],
            })
        # Verify the original bytes first, then normalize trailing spaces only.
        license_text = download("notosansjp", "OFL.txt", LICENSE_BLOB).decode("utf-8")
        license_text = "\n".join(line.rstrip() for line in license_text.splitlines()) + "\n"
        (OUT / "OFL-Noto-CJK.txt").write_text(license_text, encoding="utf-8")
    (OUT / "kova-website-languages-provenance.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
