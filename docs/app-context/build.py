"""Builds Bibliogram-App-Context-Guide.pdf from part1-3.html (needs Microsoft Edge for printing).

    python docs/app-context/build.py
"""
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

HEAD = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Bibliogram App Context Guide</title>
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,400&family=Poppins:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
<style>
  @page { size: A4; margin: 15mm 14mm 15mm 14mm; }
  :root { --ink:#141414; --muted:#5f5f5f; --line:#dedcd6; --soft:#f6f4ef; --amber:#b45309; --amber-bg:#fff4e2; --indigo-bg:#eef0ff; --green-bg:#e9f7ee; --gray-bg:#f3f4f6; }
  * { box-sizing: border-box; }
  html, body { margin:0; background:#fff; color:var(--ink); font-family:Poppins, Arial, sans-serif; font-size:9.3pt; line-height:1.5; }
  h1,h2,h3 { font-family:"Playfair Display", Georgia, serif; line-height:1.2; margin:0; break-after:avoid; break-inside:avoid; }
  h2 .num { display:inline-block; margin-right:7pt; }
  h2 { font-size:17pt; margin:0 0 6pt; } h3 { font-size:11.3pt; margin:10pt 0 4pt; }
  p { margin:0 0 6pt; } ul,ol { margin:2pt 0 7pt 16pt; padding:0; } li { margin:0 0 3pt; }
  .num { color:var(--amber); font-weight:700; font-size:10pt; letter-spacing:1px; display:block; margin-bottom:2pt; font-family:Poppins; }
  .part { font-size:8.5pt; font-weight:700; letter-spacing:2px; color:#fff; background:#141414; display:inline-block; padding:2pt 9pt; border-radius:999px; margin:0 0 8pt; }
  .page { break-before:page; } .flow { margin-top:15pt; } .flow h2 { border-top:1.5px solid #141414; padding-top:9pt; }
  .lead { font-size:10.3pt; color:#333; } .muted { color:var(--muted); }
  code { font-family:"JetBrains Mono", Consolas, monospace; font-size:8pt; background:var(--soft); padding:0 3px; border-radius:3px; word-break:break-word; }
  pre { font-family:"JetBrains Mono", Consolas, monospace; font-size:7.8pt; background:var(--soft); border:1px solid var(--line); border-radius:8px; padding:8pt 10pt; white-space:pre-wrap; margin:5pt 0 8pt; line-height:1.4; break-inside:avoid; }
  table { width:100%; border-collapse:collapse; margin:4pt 0 9pt; font-size:8.6pt; }
  th { text-align:left; background:var(--soft); border-bottom:1.5px solid #c9c6bd; padding:4pt 6pt; font-weight:600; }
  td { border-bottom:1px solid var(--line); padding:4pt 6pt; vertical-align:top; } tr { break-inside:avoid; }
  table.mini td { padding:3pt 5pt; font-size:8.3pt; } table.mini td:first-child { color:var(--muted); width:17%; white-space:nowrap; }
  .card { border:1px solid var(--line); border-radius:10px; padding:8pt 11pt; margin:5pt 0 9pt; break-inside:avoid; }
  .card.amber { background:var(--amber-bg); border-color:#f0cf98; } .card.gray { background:var(--gray-bg); }
  .card h4 { margin:0 0 3pt; font-size:9.6pt; }
  .grid3 { display:grid; grid-template-columns:1fr 1fr 1fr; gap:8pt; }
  figure { margin:6pt 0 9pt; break-inside:avoid; } figcaption { font-size:7.8pt; color:var(--muted); text-align:center; margin-top:3pt; }
  .shot img { width:100%; display:block; border:1px solid #cfcdc6; border-radius:9px; box-shadow:0 2px 8px rgba(0,0,0,.12); }
  .cap { font-size:7.6pt; color:var(--muted); text-align:center; margin-top:3pt; }
  .screen { display:grid; grid-template-columns:50mm 1fr; gap:11pt; align-items:start; margin:4pt 0 6pt; break-inside:avoid; }
  .screens2 { display:grid; grid-template-columns:50mm 50mm; gap:10pt; justify-content:center; margin:4pt 0 8pt; break-inside:avoid; }
  .screens3 { display:grid; grid-template-columns:repeat(3, 40mm); gap:10pt; justify-content:center; margin:4pt 0 8pt; break-inside:avoid; }
  .screens4 { display:grid; grid-template-columns:repeat(4, 31mm); gap:8pt; justify-content:center; margin:4pt 0 8pt; break-inside:avoid; }
  .cover { height:265mm; display:flex; flex-direction:column; justify-content:space-between; }
  .cover .brand { font-family:"Playfair Display"; font-size:13pt; letter-spacing:4px; }
  .cover h1 { font-size:38pt; margin-top:38mm; } .cover .sub { font-size:12.5pt; color:#444; margin-top:8pt; max-width:150mm; }
  .cover .tag { font-family:"Playfair Display"; font-style:italic; color:#555; font-size:11pt; }
  .cover .meta td { border:none; padding:2pt 10pt 2pt 0; font-size:9.3pt; }
  .toc { columns:2; column-gap:12mm; font-size:9.3pt; } .toc div { break-inside:avoid; padding:2pt 0; border-bottom:1px dotted #ccc; }
</style></head><body>
"""

body = "".join((HERE / f"part{i}.html").read_text(encoding="utf-8") for i in (1, 2, 3))
(HERE / "_build.html").write_text(HEAD + body + "</body></html>", encoding="utf-8")
out = HERE / "Bibliogram-App-Context-Guide.pdf"
subprocess.run([EDGE, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=15000",
                f"--print-to-pdf={out}", (HERE / "_build.html").as_uri()], capture_output=True, timeout=240)
(HERE / "_build.html").unlink(missing_ok=True)
print("written", out, out.stat().st_size // 1024, "KB")
