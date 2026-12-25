"""Portable export/validation tests, no COMSOL license required."""
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

import numpy as np

from tools.comsol_bridge import reference_slice, validate, write_csv


class ComsolBridgeTests(unittest.TestCase):
    def make_values(self):
        t = np.arange(13) / 10
        x, y = np.meshgrid(np.arange(4.), np.arange(4.))
        temp = 300 + t[:, None] + (x + y * .1).reshape(1, -1)
        time = np.repeat(t[:, None], 16, axis=1)
        return np.stack([temp, time])

    def test_validation_and_reference(self):
        times, temp = validate(self.make_values(), .2, 16)
        self.assertEqual(len(times), 10)
        self.assertAlmostEqual(times[0], .1)
        args = SimpleNamespace(reference=(0, 0, 2, 2), width=4, height=4,
                               pitch=.2, x0=1, y0=2, z=None, pulse_end=.2)
        with TemporaryDirectory() as directory:
            output = Path(directory) / "grid.csv"
            write_csv(output, times, temp, args)
            with output.open(newline="", encoding="utf-8") as f:
                rows = list(csv.reader(f))
            self.assertEqual(rows[0], ["% ThermalVision pixel_pitch_mm", "0.2"])
            rows = [r for r in rows if not r[0].startswith("%")]
            self.assertEqual(rows[0], ["time_s", "y_px", "ref_K", "x0", "x1", "x2", "x3"])
            self.assertEqual(len(rows), 41)
            self.assertAlmostEqual(float(rows[1][2]), 300.85)
            self.assertAlmostEqual(float(rows[1][3])-float(rows[1][2]), -.55)
            self.assertAlmostEqual(float(rows[2][3])-float(rows[1][3]), .1)
            self.assertEqual(rows[1][2], rows[4][2])
            with self.assertRaises(FileExistsError):
                write_csv(output, times, temp, args)

    def test_reject_bad_roi(self):
        for roi in ((-1, 0, 2, 2), (0, 0, 0, 1), (3, 3, 2, 2)):
            with self.assertRaises(ValueError):
                reference_slice(roi, 4, 4)

    def test_reject_invalid_samples(self):
        for mode in ("scalar", "nonfinite", "duplicate", "time_mismatch", "not_absolute_k", "too_few"):
            values = self.make_values()
            if mode == "scalar":
                values = values[:, :, :1]
            elif mode == "nonfinite":
                values[0, 4, 6] = np.nan
            elif mode == "duplicate":
                values[1, 4] = values[1, 3]
            elif mode == "time_mismatch":
                values[1, 4, 6] += .01
            elif mode == "not_absolute_k":
                values[0, 4, 6] = 0
            elif mode == "too_few":
                values = values[:, :5, :]
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                validate(values, 0., 16)


if __name__ == "__main__":
    unittest.main()
