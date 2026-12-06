"""Run the full public sitemap check under its original command name."""

from verify_sitemap import ROOT, verify


if __name__ == "__main__":
    raise SystemExit(verify(ROOT))
