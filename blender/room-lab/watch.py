"""Render Room-*.json files from an explicitly selected, private folder."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import time

sys.dont_write_bytecode = True
from lab import read_room

LAB = Path(__file__).resolve().with_name("lab.py")
PLAN_NAME = re.compile(r"Room-[A-Za-z0-9][A-Za-z0-9_. ()-]{0,112}\.json")


def blender_binary():
    # Never resolve an executable via a filename in the watched directory.
    if sys.platform == "darwin":
        candidates = [Path("/Applications/Blender.app/Contents/MacOS/Blender")]
    elif os.name == "nt":
        base = Path(os.environ["ProgramFiles"]) / "Blender Foundation"
        candidates = sorted(base.glob("Blender */blender.exe"), reverse=True)
    else:
        candidates = [Path(p) for p in ("/usr/bin/blender", "/usr/local/bin/blender", "/snap/bin/blender")]
    for path in candidates:
        if path.is_file() and os.access(path, os.X_OK):
            return path
    raise FileNotFoundError("Blender not found in a standard install location. See README.md.")


def choose_folder():
    try:
        import tkinter as tk
        from tkinter import filedialog
    except ImportError:
        pass
    else:
        try:
            root = tk.Tk()
            root.withdraw()
            try:
                return filedialog.askdirectory(title="LIEUVA | Room Lab", mustexist=True)
            finally:
                root.destroy()
        except (tk.TclError, RuntimeError):
            pass  # Tk installed without a display server
    return input("Room Lab | Enter an existing private folder path: ").strip()


def render(folder, room, blender):
    # The normalized data, not the incoming name or path, determines the job.
    payload = json.dumps(room, sort_keys=True, separators=(",", ":"), allow_nan=False)
    key = hashlib.sha256(payload.encode("ascii")).hexdigest()[:20]
    job = folder / ("RoomLab-" + key + ("" if blender else "-preview"))
    try:
        job.mkdir(mode=0o700)
    except FileExistsError:
        return  # Already claimed, including across restarts. Never overwrite.
    source, assets = job / "plan.json", job / "assets"
    with source.open("x", encoding="ascii") as plan:
        plan.write(payload)
    if blender:
        command = [str(blender), "-b", "--factory-startup", "--disable-autoexec",
                   "--python-exit-code", "1", "--python", str(LAB), "--",
                   str(source), str(assets), "--require-blender"]
    else:
        command = [sys.executable, "-I", "-B", str(LAB), str(source), str(assets), "--preview"]
    print(f"Rendering {job.name}", flush=True)
    subprocess.run(command, cwd=LAB.parent, check=True, timeout=3600)
    if not (assets / "report.json").is_file():
        raise RuntimeError("Renderer finished without a report")
    print(f"Ready: {assets}", flush=True)


def watch(folder, blender, once):
    print(f"Room Lab | {folder} | {'Blender' if blender else 'CPU preview'} | Ctrl+C to stop", flush=True)
    root = folder.lstat()
    seen = {}
    while True:
        if not os.path.samestat(root, folder.lstat()):
            raise ValueError("Selected folder was replaced")
        current = {}
        errors = 0
        for path in folder.iterdir():
            if not PLAN_NAME.fullmatch(path.name):
                continue
            try:
                meta = path.lstat()
                if not stat.S_ISREG(meta.st_mode):
                    continue
                signature = (meta.st_dev, meta.st_ino, meta.st_mtime_ns, meta.st_size)
                current[path.name] = signature
                if seen.get(path.name) != signature:
                    render(folder, read_room(path), blender)
            except (OSError, ValueError, RecursionError, RuntimeError, subprocess.SubprocessError) as exc:
                errors += 1
                print(f"{path.name}: {exc}", file=sys.stderr, flush=True)
        if once:
            return 1 if errors else 0
        seen = current
        time.sleep(3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", help="Private plan folder (otherwise select at startup)")
    parser.add_argument("--once", action="store_true", help="Process existing plans, then stop")
    parser.add_argument("--preview", action="store_true", help="GLB + PNG previews only, without Blender")
    args = parser.parse_args()
    choice = args.folder if args.folder is not None else choose_folder()
    if not choice:
        return 0
    selected = Path(choice).expanduser()
    folder = selected.resolve()
    if selected.is_symlink() or not folder.is_dir() or folder.parent == folder:
        parser.error("Choose an existing private directory, not a symlink or disk root")
    return watch(folder, None if args.preview else blender_binary(), args.once)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\nRoom Lab stopped.")
    except (OSError, ValueError, EOFError) as exc:
        sys.exit(str(exc))
