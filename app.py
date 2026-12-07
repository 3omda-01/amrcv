import base64

import cv2
import numpy as np
from flask import Flask, jsonify, render_template, request
from ultralytics import YOLO

app = Flask(__name__)

MODEL_PATH = "move.pt"
CONFIDENCE_THRESHOLD = 0.50

# Map detected gesture labels to robot command text.
# Edit this dict to match the commands you want.
LABEL_TO_COMMAND = {
    "left": "LEFT",
    "move": "FORWARD",
    "right": "RIGHT",
    "stop": "STOP",
}

print(f"Loading model: {MODEL_PATH}")
model = YOLO(MODEL_PATH)
MODEL_LOADED = True
print(f"Model loaded. Task={model.task} Classes={len(model.names)}")


def decode_data_url(data_url: str):
    """Decode a base64 data URL into an OpenCV BGR image."""
    if "," not in data_url:
        return None
    _, encoded = data_url.split(",", 1)
    try:
        image_bytes = base64.b64decode(encoded)
        np_arr = np.frombuffer(image_bytes, dtype=np.uint8)
        return cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    except Exception:
        return None


def extract_prediction(result):
    """Extract the top gesture prediction from an Ultralytics result."""
    boxes = getattr(result, "boxes", None)
    if boxes is not None and len(boxes) > 0:
        confs = boxes.conf.cpu().numpy()
        best_i = int(confs.argmax())
        class_id = int(boxes.cls[best_i].item())
        confidence = float(confs[best_i])
        gesture = str(result.names.get(class_id, class_id))
        return gesture, confidence

    probs = getattr(result, "probs", None)
    if probs is not None:
        top_idx = int(probs.top1)
        confidence = float(probs.top1conf)
        gesture = str(result.names.get(top_idx, top_idx))
        return gesture, confidence

    return None, 0.0


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/predict", methods=["POST"])
def predict():
    if not MODEL_LOADED:
        return jsonify(
            {
                "command": "NO_COMMAND",
                "gesture": "None",
                "confidence": 0.0,
                "status": "model_not_loaded",
                "message": "AI model not integrated yet.",
            }
        )

    data = request.get_json(silent=True) or {}
    data_url = data.get("image")
    if not data_url:
        return (
            jsonify(
                {
                    "command": "NO_COMMAND",
                    "gesture": "None",
                    "confidence": 0.0,
                    "status": "bad_request",
                    "message": "Missing image payload.",
                }
            ),
            400,
        )

    frame = decode_data_url(data_url)
    if frame is None:
        return (
            jsonify(
                {
                    "command": "NO_COMMAND",
                    "gesture": "None",
                    "confidence": 0.0,
                    "status": "decode_error",
                    "message": "Could not decode image.",
                }
            ),
            400,
        )

    try:
        results = model(frame, verbose=False)
    except Exception as exc:
        return (
            jsonify(
                {
                    "command": "NO_COMMAND",
                    "gesture": "None",
                    "confidence": 0.0,
                    "status": "inference_error",
                    "message": str(exc),
                }
            ),
            500,
        )

    if not results:
        return jsonify(
            {
                "command": "NO_COMMAND",
                "gesture": "None",
                "confidence": 0.0,
                "status": "ok",
            }
        )

    gesture, confidence = extract_prediction(results[0])
    if not gesture:
        return jsonify(
            {
                "command": "NO_COMMAND",
                "gesture": "None",
                "confidence": 0.0,
                "status": "ok",
            }
        )

    print(f"[predict] gesture={gesture} confidence={confidence:.3f}", flush=True)

    if confidence < CONFIDENCE_THRESHOLD:
        return jsonify(
            {
                "command": "NO_COMMAND",
                "gesture": gesture,
                "confidence": confidence,
                "status": "ok",
                "message": "Low confidence detection ignored.",
            }
        )

    command = LABEL_TO_COMMAND.get(gesture, "NO_COMMAND")
    return jsonify(
        {
            "command": command,
            "gesture": gesture,
            "confidence": confidence,
            "status": "ok",
        }
    )


@app.route("/health")
def health():
    return jsonify(
        {
            "status": "ok",
            "model_loaded": MODEL_LOADED,
            "model_path": MODEL_PATH,
            "classes": len(model.names) if MODEL_LOADED else 0,
        }
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
