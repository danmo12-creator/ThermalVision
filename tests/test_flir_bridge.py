"""Regression tests for the restricted radiometric JPEG importer."""
import csv
import math
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"))
from flir_bridge import decode, sequence, fff_payload


def fake_fff(counts, subtype=2, missing=False):
    """Minimal synthetic container; not a physical FLIR photograph."""
    h,w = counts.shape
    camera = bytearray(784)
    camera[:2] = b"\x02\0"
    struct.pack_into("<fff",camera,88,10000.,1500.,1.)
    struct.pack_into("<if",camera,776,-1000,.01)
    raw = bytearray(32)
    struct.pack_into("<HHH",raw,0,2,w,h)
    raw.extend(counts.astype("<u2").tobytes())
    header = bytearray(128)
    header[:4] = b"FFF\0"
    struct.pack_into(">III",header,20,100,64,2)
    struct.pack_into(">HH8xII",header,64,32,1,128,len(camera))
    if not missing:
        struct.pack_into(">HH8xII",header,96,1,subtype,128+len(camera),len(raw))
    return bytes(header+camera+raw)


def jpeg(payload, reverse=False, duplicate=False):
    parts = [payload[:300],payload[300:]]
    items = list(enumerate(parts))
    if reverse:
        items.reverse()
    if duplicate:
        items.append(items[0])
    chunks = []
    for i,part in items:
        body=b"FLIR\0\1"+bytes((i,1))+part
        chunks.append(b"\xff\xe1"+struct.pack(">H",len(body)+2)+body)
    return b"\xff\xd8"+b"".join(chunks)+b"\xff\xd9"


class Regression(unittest.TestCase):
    def setUp(self):
        self.counts=np.arange(48).reshape(6,8)+11000

    def test_radiometric_values(self):
        frame,coeff=decode(jpeg(fake_fff(self.counts),reverse=True))
        self.assertEqual(frame.shape,(6,8))
        self.assertAlmostEqual(frame[0,0],1500/math.log(10000/(.01*(11000-1000))+1),places=5)
        self.assertGreater(frame[-1,-1],frame[0,0])

    def test_rgb_and_unsupported(self):
        with self.assertRaisesRegex(ValueError,"Missing FLIR"):
            decode(b"\xff\xd8\xff\xd9")
        for fff in [fake_fff(self.counts,subtype=3),fake_fff(self.counts,missing=True)]:
            with self.assertRaises(ValueError):
                decode(jpeg(fff))
        with self.assertRaisesRegex(ValueError,"numbering"):
            fff_payload(jpeg(fake_fff(self.counts),duplicate=True))

    def test_sequence(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            manifest=root/"manifest.csv"
            output=root/"data.csv"
            rows=["time_s,path"]
            for i in range(10):
                image=root/f"{i}.jpg"
                image.write_bytes(jpeg(fake_fff(self.counts+2*i)))
                rows.append(f"{(i+1)/10},{image.name}")
            manifest.write_text("\n".join(rows),encoding="utf-8")
            self.assertEqual(sequence(manifest,output,(1,1,4,4),(0,0,1,1),0.4),(10,4,4))
            with output.open(encoding="utf-8") as f:
                data=list(csv.reader(line for line in f if not line.startswith("#")))
            self.assertEqual(data[0],["time_s","y_px","ref_K","x0","x1","x2","x3"])
            self.assertEqual(len(data),41)
            self.assertEqual(data[-1][:2],["1","3"])
            expect,_=decode(jpeg(fake_fff(self.counts)))
            self.assertAlmostEqual(float(data[1][2]),expect[0,0])
            self.assertAlmostEqual(float(data[1][3]),expect[1,1])
            with self.assertRaisesRegex(ValueError,"new"):
                sequence(manifest,output,(1,1,4,4),(0,0,1,1),0.4)
            (root/"9.jpg").write_bytes(jpeg(fake_fff(self.counts[:4,:])))
            bad=root/"bad.csv"
            with self.assertRaisesRegex(ValueError,"changed"):
                sequence(manifest,bad,(1,1,4,4),(0,0,1,1),0.4)
            self.assertFalse(bad.exists())


if __name__=="__main__":
    unittest.main()
