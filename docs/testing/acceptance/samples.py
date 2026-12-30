"""Small deterministic test inputs. Does not connect to either service."""

from pathlib import Path
from zipfile import ZipFile, ZipInfo


def archive(path, entries):
    with ZipFile(path, "x") as z:
        for name, body in entries.items():
            z.writestr(ZipInfo(name), body)


def pdf(path, station, count):
    # Separate page streams and a standard font keep the test independent of OCR.
    pages = " ".join(f"{4 + 2 * i} 0 R" for i in range(count))
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{pages}] /Count {count} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for i in range(count):
        label = f"Station {station} - Page {i + 1} of {count}"
        if count == 3 and i == 1:
            label += " - Pressure limit: 47 kPa."
        content = f"BT /F1 15 Tf 48 750 Td ({label}) Tj ET"
        objects.extend(
            [
                (
                    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
                    f"/Resources << /Font << /F1 3 0 R >> >> /Contents {5 + 2 * i} 0 R >>"
                ),
                f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
            ]
        )
    data = bytearray(b"%PDF-1.4\n")
    offsets = []
    for n, obj in enumerate(objects, 1):
        offsets.append(len(data))
        data.extend(f"{n} 0 obj\n{obj}\nendobj\n".encode("ascii"))
    start = len(data)
    size = len(objects) + 1
    data.extend(f"xref\n0 {size}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        data.extend(f"{offset:010} 00000 n \n".encode())
    data.extend(
        f"trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n".encode()
    )
    path.write_bytes(data)


def generate(root: Path):
    files = {
        "A/harbor.md": "# 海港应急规程\n\n海港应急频道为 VHF-16。\n海港泊位代码为 DOCK-884。\n",
        "B/marker.md": "标记文档的标记为 copper owl。\n",
        "C/functions.py": """def _cuda_backend_enabled():
    return get_backend() in ('rawmodule', 'auto')

class MatMul:
    def forward(self, x, W):
        W_data = W.data if isinstance(W, Tensor) else W
        xp = get_array_module(W_data)
        x_data = to_xp(x, xp)
        return x_data.dot(W_data)

    def backward(self, x, W, gys):
        gx = matmul(gys, W.T)
        gW = matmul(x.T, gys)
        return gx, gW

def matmul(x, W):
    return MatMul()(x, W)

class Softmax:
    def __init__(self, axis=1):
        self.axis = axis

    def forward(self, x):
        e = exp(x - x.max(axis=self.axis, keepdims=True))
        return e / e.sum(axis=self.axis, keepdims=True)

use_cuda = _cuda_backend_enabled()
""",
        "V/v1/shift.md": "# 交接记录\n\n交接时间为 08:43。\nMarker: amber kite.\n",
        "V/v2/shift.md": "# 交接记录\n\n交接时间为 09:26。\nMarker: silver pine.\n",
        "V/v3/shift.html": "<html><body><p>交接时间为 10:20。</p></body></html>",
        "Q/queue.md": "Queue sample. Marker: violet oak.\n",
        "X/east.md": "# Jasper\n\nJasper 标准版保修 14 天。\n",
        "X/west.md": "# Jasper\n\nJasper 标准版保修 60 天。\n",
        "X/same.md": "# Jasper 售后\n\nJasper 标准版保修期是 14 天。\n",
        "X/enterprise.md": "# Jasper\n\nJasper 企业版保修 60 天。\n",
        "F/brief.txt": "The TXT checkpoint is LIME-57.\n",
        "F/web.html": "<html><body><h1>Field guide</h1><p>HTML key: MIST-41.</p></body></html>",
        "F/outline.md": "# 检修规程\n\n## 站点 PORT-762\n\n### 超压处理\n\n先切断供给，再泄压。\n",
    }
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8", newline="\n")
    for lib, station, count in [
        ("P", "GAMMA", 3),
        ("P1", "ALPHA", 65),
        ("P2", "BETA", 65),
    ]:
        (root / lib).mkdir()
        pdf(
            root / lib / ("three_page.pdf" if count == 3 else "计网笔记.pdf"),
            station,
            count,
        )
    for version, value in (("v1", 3), ("v2", 8)):
        directory = root / "F" / version
        directory.mkdir()
        archive(
            directory / "project.zip",
            {
                "core.py": f"def scale(x, factor={value}):\n    return x * factor\n",
                "app.py": "from core import scale\n\ndef convert(x):\n    return scale(x)\n",
                "docs/reference/long_directory_for_search_check/guide.md": "# Project\n\nZIP key: PINE-24.\n",
            },
        )
    archive(root / "F" / "no_text.zip", {"metadata.bin": b"1234"})
    archive(
        root / "F" / "memo.docx",
        {
            "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            "</Types>",
            "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Target="word/document.xml" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"/>'
            "</Relationships>",
            "word/document.xml": '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:p><w:r><w:t>DOCX code: RIVER-33.</w:t></w:r></w:p></w:body></w:document>",
        },
    )
