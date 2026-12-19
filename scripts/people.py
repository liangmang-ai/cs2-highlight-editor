"""Optional offline check for already decoded CS2 recordings. No network or screen input."""
import hashlib
import json
from pathlib import Path
import sys

# Vombit/yolov10n_cs2, non-commercial research weights supplied separately.
DIGEST = "62fd816a1218cf77725ed85692ae2e4df2a204dc14554fdf82b973ff5b47ea00"


def main():
    model = Path(sys.argv[1]).read_bytes()
    if hashlib.sha256(model).hexdigest() != DIGEST:
        sys.exit("Unexpected model. See references/vision.md")
    payload = sys.stdin.buffer.read()
    import numpy as np
    import onnxruntime as ort

    settings = ort.SessionOptions()
    settings.intra_op_num_threads = 3
    session = ort.InferenceSession(model, settings, providers=["CPUExecutionProvider"])
    frames = np.frombuffer(payload, np.uint8).reshape((-1, 360, 640, 3))
    result = []
    for frame in frames:
        # Keep 16:9 content intact, pad vertically to stride 32.
        image = np.pad(frame, ((12, 12), (0, 0), (0, 0)), constant_values=114)
        rgb = image.transpose(2, 0, 1)[None].astype("float32") / 255
        detections = session.run(None, {"images": rgb})[0][0]
        boxes = []
        for x1, y1, x2, y2, score, label in detections:
            # Body classes only. No team or identity inferred from appearance.
            if score < 0.4 or label not in (0, 2):
                continue
            left, right = max(0, x1 / 640), min(1, x2 / 640)
            top, bottom = max(0, (y1 - 12) / 360), min(1, (y2 - 12) / 360)
            if right <= left or bottom <= top:
                continue
            boxes.append(dict(x=float((left + right) / 2), y=float((top + bottom) / 2),
                              w=float(right - left), h=float(bottom - top), score=float(score)))
        result.append(boxes)
    print(json.dumps(result, allow_nan=False))


if __name__ == "__main__":
    main()
