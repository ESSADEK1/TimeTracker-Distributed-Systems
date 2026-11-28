"""Compatibility entry point for the raw-data-driven report builder."""
from pathlib import Path
import runpy

if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    runpy.run_path(str(root / "scripts" / "generate-results.py"), run_name="__main__")
