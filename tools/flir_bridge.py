"""Convert supported FLIR radiometric JPEGs to local ThermalVision CSV.

Only uncompressed, 16-bit raw FFF frames with camera Planck coefficients are
supported. Temperatures represent blackbody-equivalent apparent radiance, not
emissivity/atmosphere-corrected object temperature. No RGB conversion.
"""
import argparse
import csv
import math
import os
from pathlib import Path
import struct
import tempfile
import numpy as np

MAX_FILE = 64 * 1024**2
MAX_PIXELS = 4_000_000


def fail(message):
    raise ValueError(message)


def fff_payload(jpeg):
    if not jpeg.startswith(b"\xff\xd8"):
        fail("Not a JPEG")
    i, chunks, last = 2, {}, None
    while i < len(jpeg):
        if jpeg[i] != 255:
            fail("Malformed JPEG segments")
        while i < len(jpeg) and jpeg[i] == 255:
            i += 1
        if i == len(jpeg):
            fail("Truncated JPEG marker")
        marker = jpeg[i]
        i += 1
        if marker in (0xDA, 0xD9):
            break
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:
            continue
        if i + 2 > len(jpeg):
            fail("Truncated JPEG length")
        length = int.from_bytes(jpeg[i:i+2], "big")
        if length < 2 or i + length > len(jpeg):
            fail("Invalid JPEG segment length")
        body = jpeg[i+2:i+length]
        i += length
        if marker != 0xE1 or not body.startswith(b"FLIR"):
            continue
        if len(body) < 8 or body[4:6] != b"\0\1":
            fail("Unsupported FLIR APP1 header")
        order, end = body[6:8]
        if order > end or (last is not None and last != end) or order in chunks:
            fail("Inconsistent FLIR chunk numbering")
        last = end
        chunks[order] = body[8:]
    if last is None or set(chunks) != set(range(last + 1)):
        fail("Missing FLIR radiometric FFF chunks; a color JPEG cannot be converted")
    return b"".join(chunks[j] for j in range(last + 1))


def record_endian(block):
    if block.startswith(b"\x02\0"):
        return "<"
    if block.startswith(b"\0\x02"):
        return ">"
    fail("Unknown FFF record byte order")


def decode(jpeg):
    """Return float64 apparent temperature map (K) and Planck coefficients."""
    fff = fff_payload(jpeg)
    if len(fff) < 64 or fff[:4] != b"FFF\0":
        fail("Unsupported FLIR container")
    candidates = [e for e in ("<", ">") if struct.unpack_from(e+"I", fff, 20)[0] in (100, 101)]
    if len(candidates) != 1:
        fail("Unsupported FFF version")
    endian = candidates[0]
    loc, count = struct.unpack_from(endian+"II", fff, 24)
    if loc < 64 or not 1 <= count <= 1024 or loc+count*32 > len(fff):
        fail("Malformed FFF directory")
    blocks = {}
    directory_end = loc + count * 32
    for j in range(count):
        kind, subtype, pos, size = struct.unpack_from(endian+"HH8xII", fff, loc + j*32)
        if kind not in (1, 32):
            continue
        if kind in blocks or pos < directory_end or size <= 0 or pos+size > len(fff):
            fail("Malformed or duplicate radiometric record")
        blocks[kind] = subtype, fff[pos:pos+size], pos, size
    if set(blocks) != {1, 32}:
        fail("Missing thermal pixels or camera calibration")
    subtype, raw, rpos, rsize = blocks[1]
    _, camera, cpos, csize = blocks[32]
    if max(rpos, cpos) < min(rpos+rsize, cpos+csize):
        fail("Overlapping radiometric records")
    if len(raw) < 32 or subtype not in (1, 2):
        fail("Unsupported compressed FLIR raw record (PNG and other encodings not supported)")
    re = record_endian(raw)
    # Reject conflicting subtype/byte order rather than guessing.
    if (subtype == 1 and re != ">") or (subtype == 2 and re != "<"):
        fail("Raw record byte order conflicts with subtype")
    w, h = struct.unpack_from(re+"HH", raw, 2)
    if not 1 <= w <= 4096 or not 1 <= h <= 4096 or w*h > MAX_PIXELS or len(raw) != 32+2*w*h:
        fail("Invalid thermal image dimensions or payload length")
    if len(camera) < 784:
        fail("Missing camera Planck calibration")
    ce = record_endian(camera)
    r1, b, f = struct.unpack_from(ce+"fff", camera, 88)
    o, r2 = struct.unpack_from(ce+"if", camera, 776)
    coeff = (r1, r2, b, f, o)
    if not all(math.isfinite(v) for v in coeff) or not (r1>0 and r2>0 and b>0 and f>=0):
        fail("Invalid Planck coefficients")
    counts = np.frombuffer(raw, dtype=re+"u2", offset=32).astype(np.float64).reshape(h, w)
    with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
        kelvin = b / np.log(r1 / (r2 * (counts+o)) + f)
    if np.any(counts+o <= 0) or not np.all(np.isfinite(kelvin)) or np.any(kelvin <= 0):
        fail("Counts outside the calibrated Planck expression domain")
    return kelvin, coeff


def read_frame(path):
    with Path(path).open("rb") as file:
        raw = file.read(MAX_FILE+1)
    if len(raw) > MAX_FILE:
        fail("Input exceeds 64 MiB")
    return decode(raw)


def rect(frame, region):
    x,y,w,h = region
    if min(x,y) < 0 or min(w,h) < 1 or x+w > frame.shape[1] or y+h > frame.shape[0]:
        fail("ROI is outside the raw thermal matrix")
    return frame[y:y+h,x:x+w]


def read_manifest(path):
    path = Path(path)
    if path.stat().st_size > 1024**2:
        fail("Manifest exceeds 1 MiB")
    with path.open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != ["time_s", "path"]:
            fail("Manifest header must be time_s,path")
        previous, used, rows = 0., set(), []
        for row in reader:
            if None in row or not row.get("path") or not row.get("time_s"):
                fail("Invalid manifest row")
            t = float(row["time_s"])
            if not math.isfinite(t) or not previous<t<=1e9:
                fail("Use strictly increasing positive post-pulse times in seconds")
            p = (path.parent / row["path"]).resolve()
            if p in used:
                fail("Every time point needs its own frame file")
            used.add(p)
            previous = t
            rows.append((t,p))
            if len(rows)>512:
                fail("At most 512 frames allowed")
    if len(rows)<10:
        fail("At least 10 frames are required")
    return rows


def sequence(manifest, output, roi, reference, pitch):
    entries = read_manifest(manifest)
    output = Path(output)
    if output.exists() or output.suffix.lower() != ".csv":
        fail("Choose a new .csv output filename")
    if not math.isfinite(pitch) or not 1e-4 <= pitch <= 1000:
        fail("Pixel spacing must be 0.0001 to 1000 mm")
    _, _, w, h = roi
    if min(w,h)<4 or max(w,h)>512 or w*h*len(entries)>MAX_PIXELS:
        fail("ROI needs 4-512 pixels per axis and no more than 4 million samples")
    signature = None
    # Write temporary sibling; exclusive final output prevents overwrites.
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", dir=output.parent, suffix=".tmp", delete=False,
                                         encoding="utf-8", newline="") as f:
            tmp_path = Path(f.name)
            writer = csv.writer(f, lineterminator="\n")
            writer.writerow(["# Source: FLIR raw FFF; blackbody-equivalent apparent K; not corrected object temperatures"])
            writer.writerow(["# pixel_pitch_mm="+str(pitch)])
            writer.writerow(["# roi_xywh="+":".join(map(str,roi))+"; reference_xywh="+":".join(map(str,reference))])
            writer.writerow(["time_s","y_px","ref_K"]+[f"x{i}" for i in range(w)])
            for t,p in entries:
                frame, coeff = read_frame(p)
                signatures = (frame.shape, coeff)
                if signature is not None and signatures != signature:
                    fail("Frame size or camera Planck calibration changed")
                signature = signatures
                sample = rect(frame, roi)
                ref = float(rect(frame, reference).mean())
                for y,row in enumerate(sample):
                    writer.writerow([format(t,".16g"),y,format(ref,".12g")]+[format(v,".12g") for v in row])
        # Exclusive creation then copy; avoid partially populated output on write failure.
        with tmp_path.open("rb") as src:
            with output.open("xb") as dst:
                try:
                    import shutil
                    shutil.copyfileobj(src,dst)
                except BaseException:
                    dst.close()
                    output.unlink()
                    raise
    finally:
        if tmp_path is not None:
            tmp_path.unlink(missing_ok=True)
    return len(entries), w, h


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    inspect = sub.add_parser("inspect",help="inspect a supported radiometric JPEG, without writing files")
    inspect.add_argument("frame",type=Path)
    seq = sub.add_parser("sequence",help="convert an explicitly timed, registered sequence to ThermalVision CSV")
    seq.add_argument("manifest",type=Path)
    seq.add_argument("output",type=Path)
    seq.add_argument("--roi",type=int,nargs=4,required=True,metavar=("X","Y","WIDTH","HEIGHT"))
    seq.add_argument("--reference",type=int,nargs=4,required=True,metavar=("X","Y","WIDTH","HEIGHT"))
    seq.add_argument("--pitch",type=float,required=True,help="Physical pixel spacing in mm after optical calibration")
    args = parser.parse_args()
    try:
        if args.command == "inspect":
            frame, coeff = read_frame(args.frame)
            print(f"{frame.shape[1]} x {frame.shape[0]} raw thermal pixels; blackbody-equivalent K:")
            print(f"min={frame.min():.3f}, median={np.median(frame):.3f}, max={frame.max():.3f}")
            print("Planck R1, R2, B, F, O =", coeff)
            print("These are apparent radiant temperatures; no emissivity or atmosphere correction.")
        else:
            n,w,h = sequence(args.manifest,args.output,args.roi,args.reference,args.pitch)
            print(f"{args.output}: {n} frames x {w} x {h}; apparent K; import with pitch {args.pitch} mm.")
    except (ValueError, OSError, struct.error) as error:
        parser.exit(2, f"Error: {error}\n")


if __name__ == "__main__":
    main()
