import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from scripts.weather.social_art import checksum, verified


class WeatherShareSourceTest(unittest.TestCase):
    def test_reuse_requires_both_a_complete_matching_set_and_unchanged_inputs(self):
        with TemporaryDirectory() as directory:
            card = Path(directory) / "example.jpg"
            atlas = Path(directory) / "atlas.bin"
            card.write_bytes(b"photo")
            atlas.write_bytes(b"atlas")
            files = [card, atlas]
            inputs = {"font.ttf": "first"}
            manifest = {"sources": inputs, "images": {f.name: checksum(f) for f in files}}
            self.assertTrue(verified(manifest, inputs, files))
            self.assertFalse(verified(manifest, {"font.ttf": "replaced"}, files))
            self.assertFalse(verified(manifest, inputs, [card]))
            atlas.write_bytes(b"new")
            self.assertFalse(verified(manifest, inputs, files))
            atlas.unlink()
            self.assertFalse(verified(manifest, inputs, files))
