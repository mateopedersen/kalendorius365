"""Local PEP 517 build for the Pillow 13.0.0 ImageMath security backport."""

import hashlib
import sys
import sysconfig
import tomllib
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile

from packaging.tags import sys_tags
from packaging.utils import parse_wheel_filename
from setuptools import Distribution, Extension
from wheel.wheelfile import WheelFile

ROOT = Path(__file__).resolve().parent
VERSION = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["version"]
BASE = VERSION.split("+")[0]


def download(directory):
    # Only the exact release wheels in our reviewed PyPI manifest are eligible.
    by_tag = {}
    for row in (ROOT / "wheels.sha256").read_text().splitlines():
        digest, path = row.split()
        name, version, _, tags = parse_wheel_filename(Path(path).name)
        if name != "pillow" or str(version) != BASE:
            raise ValueError("Unexpected Pillow wheel in manifest")
        for tag in tags:
            by_tag[tag] = digest, path
    for tag in sys_tags():
        if tag not in by_tag:
            continue
        digest, path = by_tag[tag]
        with urlopen("https://files.pythonhosted.org/packages/" + path, timeout=90) as r:
            data = r.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Pillow wheel checksum mismatch")
        wheel = directory / Path(path).name
        wheel.write_bytes(data)
        return wheel
    raise RuntimeError("No supported Pillow 13.0.0 wheel for this interpreter")


def compile_math(directory):
    source = ROOT / "src" / "_imagingmath.c"
    if hashlib.sha256(source.read_bytes()).hexdigest() != (
        "d697d3af7939a965bd9d1d8778b4e5a65d9393cbaa9b74f8146e1f6a3de7d1dc"
    ):
        raise ValueError("Unexpected ImageMath source, check the security patch")
    module = Extension("PIL._imagingmath", [str(source)],
                       libraries=[] if sys.platform == "win32" else ["m"])
    dist = Distribution({"name": "pillow", "version": VERSION, "ext_modules": [module]})
    build = dist.get_command_obj("build_ext")
    build.build_lib = str(directory / "lib")
    build.build_temp = str(directory / "obj")
    build.ensure_finalized()
    build.run()
    return Path(build.get_ext_fullpath(module.name))


def build_wheel(wheel_directory, config_settings=None, metadata_directory=None):
    # This is a host build. Do not retain the upstream manylinux portability tag.
    host = next(sys_tags())
    platform = host.platform
    if sys.platform.startswith("linux"):
        platform = sysconfig.get_platform().replace("-", "_").replace(".", "_")
    tag = f"{host.interpreter}-{host.abi}-{platform}"
    output = Path(wheel_directory) / f"pillow-{VERSION}-{tag}.whl"
    info = f"pillow-{BASE}.dist-info/"
    local_info = f"pillow-{VERSION}.dist-info/"
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        original = download(work)
        extension = compile_math(work)
        with ZipFile(original) as src, WheelFile(str(output), "w") as dest:
            targets = [n for n in src.namelist()
                       if n.startswith("PIL/_imagingmath.") and n.endswith((".so", ".pyd"))]
            if targets != [f"PIL/{extension.name}"]:
                raise ValueError(f"Unexpected upstream ImageMath binary: {targets}")
            for entry in src.infolist():
                name = entry.filename
                if entry.is_dir() or name == info + "RECORD":
                    continue  # WheelFile writes a fresh, hashed RECORD.
                if name == targets[0]:
                    data = extension.read_bytes()
                elif name == info + "METADATA":
                    data = src.read(entry)
                    old = f"\nVersion: {BASE}\n".encode()
                    if data.count(old) != 1:
                        raise ValueError("Unexpected Pillow version metadata")
                    data = data.replace(old, f"\nVersion: {VERSION}\n".encode())
                elif name == info + "WHEEL":
                    data = ("Wheel-Version: 1.0\nGenerator: Pillow-ImageMath-backport\n"
                            f"Root-Is-Purelib: false\nTag: {tag}\n").encode()
                else:
                    data = src.read(entry)
                if name.startswith(info):
                    entry.filename = local_info + name.removeprefix(info)
                dest.writestr(entry, data)
    return output.name
