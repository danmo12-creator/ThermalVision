"""Read an existing, trusted COMSOL transient solution and export ThermalVision CSV.

Uses MPh and a licensed local COMSOL installation. Never solves or saves the model.
"""
import argparse
import csv
import math
from pathlib import Path

import numpy as np

MM = {"m": 1000., "cm": 10., "mm": 1., "um": .001, "µm": .001, "μm": .001}


def reference_slice(reference, width, height):
    """Reference rectangle in zero-based exported grid coordinates."""
    x, y, w, h = reference
    if min(x, y) < 0 or min(w, h) < 1 or x + w > width or y + h > height:
        raise ValueError("Reference ROI must be inside the exported grid")
    return slice(y, y + h), slice(x, x + w)


def sample(model, args):
    # COMSOL Interp takes coordinates in the geometry's own unit.
    geom = model.java.component(args.component).geom(args.geometry)
    unit = str(geom.lengthUnit())
    if unit not in MM:
        raise ValueError(f"Unsupported geometry unit {unit!r}")
    dimension = geom.getSDim()
    if dimension not in (2, 3) or (args.z is None) != (dimension == 2):
        raise ValueError("Specify --z in mm for 3D domains only")
    x = args.x0 + np.arange(args.width) * args.pitch
    y = args.y0 + np.arange(args.height) * args.pitch
    xy = np.array(np.meshgrid(x, y)).reshape(2, -1)
    coords = xy if dimension == 2 else np.vstack([xy, np.full(xy.shape[1], args.z)])
    numerical = model.java.result().numerical()
    tag = numerical.uniquetag("tvinterp")
    feature = numerical.create(tag, "Interp")
    try:
        feature.set("data", args.dataset)
        feature.set("expr", [args.expression, "t"])
        feature.set("unit", ["K", "s"])
        feature.set("ext", 0.0)
        # Preflight the solution count before allocating a potentially very
        # large full-grid result. Raw count (including pre-pulse) is bounded.
        feature.setInterpolationCoordinates(coords[:, :1] / MM[unit])
        probe = np.asarray(feature.getData(), dtype=float)
        if probe.ndim != 3 or probe.shape[0] != 2 or probe.shape[2] != 1:
            raise ValueError("Select one transient solution dataset")
        raw_count = probe.shape[1]
        if raw_count > 512 or raw_count * coords.shape[1] > 4_000_000:
            raise ValueError("Too many saved time points or samples; decimate the requested solution dataset")
        feature.setInterpolationCoordinates(coords / MM[unit])
        values = np.asarray(feature.getData(), dtype=float)
        if list(map(str, feature.getStringArray("unit"))) != ["K", "s"]:
            raise ValueError("Expected temperature (K) and time (s)")
    finally:
        numerical.remove(tag)
    return validate(values, args.pulse_end, args.width * args.height)


def validate(values, pulse_end, count):
    if values.ndim != 3 or values.shape[0] != 2 or values.shape[1] == 0 or values.shape[2] != count:
        raise ValueError("Select one transient solution dataset with complete grid coverage")
    temp, time = values
    if not np.all(np.isfinite(time)) or not np.allclose(time, time[:, :1], rtol=0, atol=1e-12):
        raise ValueError("Check time series and grid coverage")
    times = time[:, 0] - pulse_end
    keep = times > 0
    times, temp = times[keep], temp[keep]
    if not 10 <= len(times) <= 512 or not np.all(np.diff(times) > 0) or times[-1] > 1e9:
        raise ValueError("Need 10–512 strictly increasing times after the pulse")
    if (temp.size > 4_000_000 or not np.all(np.isfinite(temp)) or np.any(temp <= 0)):
        raise ValueError("Check grid coverage, temperature (K) and sample count")
    return times, temp


def write_csv(path, times, temp, args):
    roi = reference_slice(args.reference, args.width, args.height)
    cube = temp.reshape(len(times), args.height, args.width)
    refs = cube[(slice(None), *roi)].mean(axis=(1, 2))
    if np.any(abs(cube - refs[:, None, None]) > 1e6):
        raise ValueError("Temperature contrast exceeds ThermalVision limit")
    # Comments are ignored by ThermalVision; user sets the stated pixel pitch.
    with path.open("x", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["% ThermalVision pixel_pitch_mm", args.pitch])
        writer.writerow(["% world_x_mm=x0+x_px*pitch", args.x0])
        writer.writerow(["% world_y_mm=y0+y_px*pitch", args.y0])
        writer.writerow(["% world_z_mm", args.z if args.z is not None else "2D"])
        writer.writerow(["% reference_roi_px", *args.reference])
        writer.writerow(["% pulse_end_s", args.pulse_end])
        writer.writerow(["time_s", "y_px", "ref_K", *(f"x{i}" for i in range(args.width))])
        for t, frame, ref in zip(times, cube, refs):
            for y, row in enumerate(frame):
                writer.writerow([t, y, ref, *row])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--dataset", default="dset1")
    parser.add_argument("--component", default="comp1")
    parser.add_argument("--geometry", default="geom1")
    parser.add_argument("--expression", default="T", help="Absolute temperature field")
    parser.add_argument("--width", type=int, required=True)
    parser.add_argument("--height", type=int, required=True)
    parser.add_argument("--pitch", type=float, required=True, help="Pixel spacing in mm")
    parser.add_argument("--x0", type=float, default=0., help="First pixel centre (mm)")
    parser.add_argument("--y0", type=float, default=0., help="First pixel centre (mm); row number increases along COMSOL +Y")
    parser.add_argument("--z", type=float, help="XY plane elevation in mm (3D only)")
    parser.add_argument("--pulse-end", type=float, default=0., help="Pulse end time (s)")
    parser.add_argument("--reference", nargs=4, type=int, required=True, metavar=("X", "Y", "W", "H"),
                        help="Healthy reference rectangle in the requested grid (zero-based pixel indices)")
    args = parser.parse_args()
    if not args.model.is_file() or args.model.suffix.lower() != ".mph":
        parser.error("Expected a solved .mph file")
    if args.output.exists() or args.output.suffix.lower() != ".csv":
        parser.error("Choose a new .csv output path")
    if not (4 <= args.width <= 512 and 4 <= args.height <= 512 and 1e-4 <= args.pitch <= 1000):
        parser.error("Use 4–512 pixels per axis and 0.0001–1000 mm spacing")
    if args.width * args.height * 10 > 4_000_000:
        parser.error("Grid too large")
    if any(not math.isfinite(v) for v in (args.x0, args.y0, args.pulse_end, args.z or 0)):
        parser.error("Use finite coordinates and pulse time")
    try:
        reference_slice(args.reference, args.width, args.height)
    except ValueError as e:
        parser.error(str(e))

    import mph
    client = mph.start(cores=1)
    model = client.load(args.model.resolve())
    try:
        times, temp = sample(model, args)
    finally:
        client.remove(model)
    write_csv(args.output, times, temp, args)
    print(f"{args.output}: {args.width} x {args.height} x {len(times)} (mm, K, s)")
    print(f"Set ThermalVision pixel spacing to {args.pitch} mm/px. Verify material properties and reference ROI.")


if __name__ == "__main__":
    main()
