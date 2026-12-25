"""Check the installed distribution, upstream regression and calendar image codecs."""

import json
import sys
from importlib.metadata import version
from urllib.request import urlopen
from io import BytesIO
from pathlib import Path
import tomllib
import unittest

from PIL import Image, ImageCms, ImageMath


class PillowChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        project = tomllib.loads(Path(__file__).with_name("pyproject.toml").read_text())
        if version("Pillow") != project["project"]["version"]:
            raise RuntimeError("Install the patched calendar Pillow build before testing")

    def test_upstream_integer_boundaries(self):
        # Pillow #10641, including the exact upstream ImageMath regression case.
        left = Image.new("I", (4, 1))
        right = Image.new("I", (4, 1))
        left.putdata([-(2**31), 31, -7, 25])
        right.putdata([-1, 0, -1, 4])
        div = ImageMath.lambda_eval(lambda args: args["a"] / args["b"], a=left, b=right)
        mod = ImageMath.lambda_eval(lambda args: args["a"] % args["b"], a=left, b=right)
        self.assertEqual(list(div.get_flattened_data()), [-(2**31), 0, 7, 6])
        self.assertEqual(list(mod.get_flattened_data()), [0, 0, 0, 1])

    def test_calendar_codecs(self):
        source = Image.new("RGB", (64, 48), (21, 88, 112))
        icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
        for fmt in ("PNG", "WEBP", "JPEG"):
            with self.subTest(fmt=fmt), BytesIO() as output:
                source.save(output, fmt, lossless=True, icc_profile=icc)
                output.seek(0)
                with Image.open(output) as image:
                    image.load()
                    self.assertEqual(image.size, source.size)
                    self.assertEqual(image.info["icc_profile"], icc)
                    if fmt != "JPEG":
                        self.assertEqual(image.tobytes(), source.tobytes())


if __name__ == "__main__":
    audit = "--audit" in sys.argv
    if audit:
        sys.argv.remove("--audit")
    tests = unittest.main(exit=False)
    if not tests.result.wasSuccessful():
        sys.exit(1)
    if audit:
        # A local build can fall outside package-index monitoring. Surface every
        # advisory and fail for any issue not covered by this tested backport.
        with urlopen("https://pypi.org/pypi/pillow/13.0.0/json", timeout=45) as response:
            release = json.load(response)
        for issue in release["vulnerabilities"]:
            if issue.get("withdrawn"):
                continue
            if issue["id"] != "GHSA-rr9w-vmjp-9cg9":
                raise RuntimeError(f"Review new upstream Pillow advisory {issue['id']}")
            print(f"{issue['id']}: upstream #10641 backported, regression test passed")
