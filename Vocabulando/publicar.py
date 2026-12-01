"""Publica la aplicación de origin/main en la rama de GitHub Pages."""
from pathlib import Path
import os
import subprocess
import tempfile

APP = Path(__file__).resolve().parent
ASSETS = [
    "Vocabulando.html", "aweruk.js", "suite-languages.js", "suite-languages.css", "sw.js", "manifest.webmanifest",
    "logo/aweruk.png", "logo/vocabulando.svg", "logo/vocabulando-512.png",
]


def git(*args, env=None):
    return subprocess.run(
        ["git", *args], cwd=APP.parent, env=env,
        stdout=subprocess.PIPE, check=True, text=True, encoding="utf-8",
    ).stdout.strip()


def publish():
    git("fetch", "origin", "main")
    source = git("rev-parse", "FETCH_HEAD")
    exists = git("ls-remote", "--heads", "origin", "refs/heads/gh-pages")
    previous = None
    if exists:
        git("fetch", "origin", "gh-pages")
        previous = git("rev-parse", "FETCH_HEAD")
    with tempfile.TemporaryDirectory() as work:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(work) / "index"))
        # El índice temporal empieza vacío. Solo acepta los archivos enumerados.
        for asset in ASSETS:
            blob = git("rev-parse", f"{source}:Vocabulando/{asset}")
            git("update-index", "--add", "--cacheinfo", f"100644,{blob},{asset}", env=env)
            if asset == "Vocabulando.html":
                git("update-index", "--add", "--cacheinfo", f"100644,{blob},index.html", env=env)
        tree = git("write-tree", env=env)
    if set(git("ls-tree", "-r", "--name-only", tree).splitlines()) != set(ASSETS + ["index.html"]):
        raise RuntimeError("El árbol de publicación no contiene los archivos previstos.")
    if previous and tree == git("rev-parse", f"{previous}^{{tree}}"):
        print("Vocabulando ya está publicado en esa versión.")
        return
    parents = ["-p", previous] if previous else []
    commit = git("commit-tree", tree, *parents, "-m", f"Publicar Vocabulando {source[:8]}")
    git("push", "origin", f"{commit}:refs/heads/gh-pages")


if __name__ == "__main__":
    publish()
