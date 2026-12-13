"""Stage the FastAPI entrypoint, shared server modules and a Vite production build."""

import argparse
from pathlib import Path
from shutil import copyfile


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
APP = ROOT / "server" / "app"
DIST = ROOT / "client" / "dist"
DEPLOY_FILES = (
    "main.py", "remote.py", "initialize.py", "requirements.txt", ".python-version",
    ".vercelignore", "vercel.json",
)
APP_FILES = (
    "__init__.py", "admission.py", "auth.py", "booking.py", "booking_routes.py",
    "database.py", "events.py", "seating.py", "schema.sql", "seed_events.py",
)
STATIC_TYPES = {
    ".js", ".css", ".woff", ".woff2", ".ttf", ".svg", ".ico",
    ".jpg", ".jpeg", ".png", ".webp", ".avif",
}


def bundle(target: Path):
    target = target.expanduser().resolve()
    if not (DIST / "index.html").is_file() or not (DIST / "assets").is_dir():
        raise SystemExit("Run npm --prefix client run build before packaging.")
    if target == ROOT or any(target.is_relative_to(source) for source in (APP, DIST, HERE)):
        raise SystemExit("Choose a separate staging directory.")
    if target.exists() and any(target.iterdir()) and not (target / ".vercel").is_dir():
        raise SystemExit("Use an empty directory or an existing Vercel staging directory.")

    files = {Path(name): HERE / name for name in DEPLOY_FILES}
    files.update({Path("app") / name: APP / name for name in APP_FILES})
    files[Path("index.html")] = DIST / "index.html"
    for asset in DIST.rglob("*"):
        relative = asset.relative_to(DIST)
        if asset.suffix.lower() not in STATIC_TYPES or not asset.is_file():
            continue
        if asset.is_symlink() or any(part.startswith(".") for part in relative.parts):
            continue
        files[Path("public") / relative] = asset

    for relative, source in files.items():
        output = target / relative
        if output.resolve() != output:
            raise SystemExit(f"Refusing to follow a symbolic link at {output}")
        output.parent.mkdir(parents=True, exist_ok=True)
        copyfile(source, output)
    print(f"Staged {len(files)} files in {target}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("target", type=Path, help="Directory to stage for Vercel")
    bundle(parser.parse_args().target)
