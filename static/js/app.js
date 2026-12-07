const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const videoPlaceholder = document.getElementById("videoPlaceholder");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const simulateBtn = document.getElementById("simulateBtn");
const clearLogBtn = document.getElementById("clearLogBtn");

const systemStatus = document.getElementById("systemStatus");
const systemStatusText = document.getElementById("systemStatusText");
const cameraMeta = document.getElementById("cameraMeta");
const modelMeta = document.getElementById("modelMeta");
const commandDisplay = document.getElementById("commandDisplay");
const commandValue = document.getElementById("commandValue");
const commandHint = document.getElementById("commandHint");
const gestureValue = document.getElementById("gestureValue");
const confidenceValue = document.getElementById("confidenceValue");
const inferenceValue = document.getElementById("inferenceValue");
const lastUpdateValue = document.getElementById("lastUpdateValue");
const logBody = document.getElementById("logBody");

const captureCanvas = document.createElement("canvas");
const captureCtx = captureCanvas.getContext("2d");

let stream = null;
let predictInterval = null;
let lastLoggedCommand = "";
let lastLoggedAt = 0;

const SIMULATED_COMMANDS = [
  { command: "STOP", gesture: "Open palm", confidence: 0.96 },
  { command: "FORWARD", gesture: "Thumb up", confidence: 0.93 },
  { command: "LEFT", gesture: "Point left", confidence: 0.91 },
  { command: "RIGHT", gesture: "Point right", confidence: 0.9 },
  { command: "NO_COMMAND", gesture: "None", confidence: 0.0 },
];

function setStatus(state, text) {
  systemStatus.dataset.state = state;
  systemStatusText.textContent = text;
}

function formatTime(date = new Date()) {
  return date.toLocaleTimeString([], { hour12: false });
}

function setCommand({ command, gesture, confidence, source = "system", message }) {
  const safeCommand = command || "NO_COMMAND";
  const safeGesture = gesture || "None";
  const safeConfidence = typeof confidence === "number" ? confidence : 0;

  commandDisplay.dataset.command = safeCommand;
  commandValue.textContent = safeCommand;
  gestureValue.textContent = safeGesture;
  confidenceValue.textContent = `${Math.round(safeConfidence * 100)}%`;
  lastUpdateValue.textContent = formatTime();

  if (message) {
    commandHint.textContent = message;
  } else if (safeCommand === "NO_COMMAND") {
    commandHint.textContent = "No stable hand command detected.";
  } else {
    commandHint.textContent = `Command mapped from ${safeGesture.toLower()}.`;
  }

  appendLog({
    time: formatTime(),
    command: safeCommand,
    gesture: safeGesture,
    confidence: `${Math.round(safeConfidence * 100)}%`,
    source,
  });
}

function appendLog(entry) {
  const now = Date.now();
  if (entry.command === lastLoggedCommand && now - lastLoggedAt < 1500) {
    return;
  }
  lastLoggedCommand = entry.command;
  lastLoggedAt = now;

  const emptyRow = document.getElementById("emptyLogRow");
  if (emptyRow) emptyRow.remove();

  const row = document.createElement("tr");
  ["time", "command", "gesture", "confidence", "source"].forEach((key) => {
    const cell = document.createElement("td");
    cell.textContent = entry[key];
    row.appendChild(cell);
  });
  logBody.prepend(row);
}

function clearLog() {
  logBody.innerHTML = "";
  const row = document.createElement("tr");
  row.className = "empty-row";
  row.id = "emptyLogRow";
  const cell = document.createElement("td");
  cell.colSpan = 5;
  cell.textContent = "No commands yet.";
  row.appendChild(cell);
  logBody.appendChild(row);
  lastLoggedCommand = "";
  lastLoggedAt = 0;
}

async function startCamera() {
  if (stream) return;

  try {
    setStatus("warn", "Requesting camera...");
    cameraMeta.textContent = "Requesting permission";

    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });

    video.srcObject = stream;
    await video.play();

    videoPlaceholder.classList.add("hidden");
    startBtn.disabled = true;
    stopBtn.disabled = false;
    cameraMeta.textContent = "Camera active";
    setStatus("active", "Camera active");
    inferenceValue.textContent = "Ready (model pending)";
    commandHint.textContent = "Camera is live. AI model integration comes next.";

    startPredictionLoop();
  } catch (error) {
    console.error(error);
    setStatus("error", "Camera permission denied");
    cameraMeta.textContent = "Permission denied or unavailable";
    commandHint.textContent = "Could not access the camera. Check browser permissions.";
    stopCamera();
  }
}

function stopCamera() {
  if (predictInterval) {
    clearInterval(predictInterval);
    predictInterval = null;
  }

  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  video.srcObject = null;
  videoPlaceholder.classList.remove("hidden");
  startBtn.disabled = false;
  stopBtn.disabled = true;
  cameraMeta.textContent = "Camera stopped";
  inferenceValue.textContent = "Idle";
  if (systemStatus.dataset.state !== "error") {
    setStatus("idle", "Camera idle");
  }
}

async function sendFrameForPrediction() {
  if (!stream || video.readyState < 2) return;

  const width = video.videoWidth || 1280;
  const height = video.videoHeight || 720;
  captureCanvas.width = width;
  captureCanvas.height = height;
  captureCtx.drawImage(video, 0, 0, width, height);

  const image = captureCanvas.toDataURL("image/jpeg", 0.7);
  inferenceValue.textContent = "Sending frame...";

  try {
    const response = await fetch("/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image }),
    });

    if (!response.ok) {
      throw new Error(`Prediction failed: ${response.status}`);
    }

    const result = await response.json();
    inferenceValue.textContent = result.status === "model_not_loaded" ? "Model not loaded" : "Running";
    modelMeta.textContent = result.status === "model_not_loaded" ? "Model: not integrated" : "Model: active";

    // During design phase, avoid spamming identical NO_COMMAND logs from stub.
    if (result.status === "model_not_loaded") {
      commandDisplay.dataset.command = "NO_COMMAND";
      commandValue.textContent = "NO_COMMAND";
      gestureValue.textContent = "None";
      confidenceValue.textContent = "0%";
      lastUpdateValue.textContent = formatTime();
      commandHint.textContent = "Design mode: camera works, AI model not integrated yet.";
      return;
    }

    setCommand({ ...result, source: "model" });
  } catch (error) {
    console.error(error);
    inferenceValue.textContent = "Error";
    setStatus("warn", "Prediction error");
  }
}

function startPredictionLoop() {
  if (predictInterval) clearInterval(predictInterval);
  predictInterval = setInterval(sendFrameForPrediction, 800);
}

function simulateCommand() {
  const pick = SIMULATED_COMMANDS[Math.floor(Math.random() * SIMULATED_COMMANDS.length)];
  inferenceValue.textContent = "Simulated";
  modelMeta.textContent = "Model: design preview";
  setStatus(stream ? "active" : "idle", stream ? "Camera active" : "Design preview");
  setCommand({ ...pick, source: "simulate", message: "Simulated command for design testing." });
}

startBtn.addEventListener("click", startCamera);
stopBtn.addEventListener("click", () => {
  stopCamera();
  commandHint.textContent = "Camera stopped. Start again to continue testing.";
});
simulateBtn.addEventListener("click", simulateCommand);
clearLogBtn.addEventListener("click", clearLog);

window.addEventListener("beforeunload", stopCamera);
