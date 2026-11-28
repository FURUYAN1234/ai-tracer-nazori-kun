"""Build the standalone skill ZIP from its tracked source."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
source = root / "skills" / "nazori-kun" / "SKILL.md"
output = root / "downloads" / "nazori-kun-skill.zip"
entry = ZipInfo("nazori-kun/SKILL.md")
entry.external_attr = 0o100644 << 16
with ZipFile(output, "w") as archive:
    archive.writestr(entry, source.read_text(encoding="utf-8").encode("utf-8"), compress_type=ZIP_DEFLATED)
