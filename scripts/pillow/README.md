# Pillow 13.0.0 with the ImageMath security fix

This is a local build of the stable release, not an upstream release. Run pip
from the repository root using the relevant requirements file. Use CPython
3.12 with headers and a C compiler. No separate copies of libjpeg, Little CMS
or libwebp are needed. No wheel is published to a package index.

- [Upstream advisory](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9) (CVE-2026-137940).
- The six files under src and the license come from the [13.0.0 source archive](https://pypi.org/project/pillow/13.0.0/#files)
  (SHA-256 cdcd1ba258178f7356d74170c9a81ba4eab6a5d55748bc402a5a2a6fe6be3510).
  The only change is the C hunk of [Pillow #10641](https://github.com/python-pillow/Pillow/commit/f1d7ae17507a9131ee5f7599dd045a6ef4d40e08)
  applied to the release's src/_imagingmath.c. Keep LF line endings.
- wheels.sha256 locks the files.pythonhosted.org package paths and hashes from
  [PyPI](https://pypi.org/pypi/pillow/13.0.0/json). The build verifies the
  compatible wheel, replaces only the native ImageMath extension and updates
  distribution metadata and RECORD. Unknown platforms and mismatches fail
  closed. There is no fallback to an unpatched build.
- The local version printed by pip includes the advisory ID. PIL.__version__
  stays at 13.0.0 to match the unchanged core extension. Use verify.py to check
  the installed distribution, the upstream regression and the print codecs.
  In CI, verify.py --audit also checks PyPI for further advisories because
  dependency scanners may not resolve a local build.

Once a stable upstream release includes the fix, switch the requirements and
direct installs to that release, keep the regression tests, and remove this
temporary backend, source subset and wheel manifest.
