"""Run PIGEM on this computer for testing: python archive/tools/local_dev.py, then open http://localhost:3000

It loads the keys from .env.local (never committed), serves the web pages the same way
vercel.json does, and runs the same FastAPI app as production. It uses the production
Supabase database, so anything you submit here is real data.
"""
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]  # archive/tools/ -> project root

# 1. Load .env.local into the environment (lines like KEY=value).
for line in (ROOT / ".env.local").read_text(encoding="utf-8").splitlines():
    if "=" in line and not line.lstrip().startswith("#"):
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"'))

# 2. Import the production API (its modules import each other by plain name).
sys.path.insert(0, str(ROOT / "api"))
from fastapi.responses import FileResponse, RedirectResponse  # noqa: E402
from fastapi import HTTPException  # noqa: E402
import uvicorn  # noqa: E402
from index import app  # noqa: E402

WEB = ROOT / "web"
PAGES = "index|about|apply|privacy|login|activate|customer|staff-login|agent|manager|admin-login|admin|agent-register"


def web_file(folder, name):
    path = (WEB / folder / name).resolve()
    if WEB not in path.parents or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path, headers={"Cache-Control": "no-store"})


# 3. The same page and file routes as vercel.json.
@app.get("/", include_in_schema=False)
def home():
    return web_file("html", "index.html")


@app.get("/{folder}/{name:path}", include_in_schema=False)
def assets(folder: str, name: str):
    if folder == "html" and "/" in name and name.split("/", 1)[0] in ("css", "js"):
        folder, name = name.split("/", 1)
    if folder not in ("css", "js", "html"):
        raise HTTPException(404)
    return web_file(folder, name)


@app.get("/{page}", include_in_schema=False)
def page(page: str):
    name = page[:-5] if page.endswith(".html") else page
    if not re.fullmatch(PAGES, name):
        raise HTTPException(404)
    return web_file("html", name + ".html")


if __name__ == "__main__":
    print("PIGEM local server: http://localhost:3000  (press Ctrl+C to stop)")
    uvicorn.run(app, host="127.0.0.1", port=3000)
