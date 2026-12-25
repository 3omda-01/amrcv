#include <Arduino.h>
#include <WiFi.h>
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <string>

#include "secrets.h"

// L298N wiring (edit here if your pins differ):
// Motor A (left wheel):  IN1 -> GPIO 26, IN2 -> GPIO 27, ENA -> GPIO 14
// Motor B (right wheel): IN3 -> GPIO 25, IN4 -> GPIO 33, ENB -> GPIO 12
static const int PIN_IN1 = 26;
static const int PIN_IN2 = 27;
static const int PIN_IN3 = 25;
static const int PIN_IN4 = 33;
static const int PIN_ENA = 14;
static const int PIN_ENB = 12;

static const int PWM_FREQ = 5000;
static const int PWM_RESOLUTION = 8;
static const int PWM_FULL = 180;  // ~70% of 255
static const int PWM_SLOW = 90;   // inner wheel during diagonal turns

static const int COMMAND_TIMEOUT_MS = 1200;  // watchdog: stop if no command arrives
static const int WIFI_CHECK_MS = 5000;

enum class Command {
  BACKWARD,
  FORWARD_LEFT,
  FORWARD,
  FORWARD_RIGHT,
  LEFT,
  RIGHT,
  STOP,
};

static QueueHandle_t commandQueue;
static SemaphoreHandle_t ipMutex;
static IPAddress currentIp;

static void setMotors(int a1, int a2, int b1, int b2, int dutyA, int dutyB) {
  digitalWrite(PIN_IN1, a1);
  digitalWrite(PIN_IN2, a2);
  digitalWrite(PIN_IN3, b1);
  digitalWrite(PIN_IN4, b2);
  ledcWrite(PIN_ENA, dutyA);
  ledcWrite(PIN_ENB, dutyB);
}

static void applyCommand(Command command) {
  switch (command) {
    case Command::FORWARD:
      setMotors(HIGH, LOW, HIGH, LOW, PWM_FULL, PWM_FULL);
      break;
    case Command::BACKWARD:
      setMotors(LOW, HIGH, LOW, HIGH, PWM_FULL, PWM_FULL);
      break;
    case Command::LEFT:  // spin in place
      setMotors(LOW, HIGH, HIGH, LOW, PWM_FULL, PWM_FULL);
      break;
    case Command::RIGHT:
      setMotors(HIGH, LOW, LOW, HIGH, PWM_FULL, PWM_FULL);
      break;
    case Command::FORWARD_LEFT:  // arc left: slow left wheel, full right wheel
      setMotors(HIGH, LOW, HIGH, LOW, PWM_SLOW, PWM_FULL);
      break;
    case Command::FORWARD_RIGHT:  // arc right
      setMotors(HIGH, LOW, HIGH, LOW, PWM_FULL, PWM_SLOW);
      break;
    case Command::STOP:
    default:
      setMotors(LOW, LOW, LOW, LOW, 0, 0);
      break;
  }
}

static String toLower(const String &value) {
  String result = value;
  result.toLowerCase();
  return result;
}

static bool parseCommand(const String &payload, Command &out) {
  String text = toLower(payload);
  int start = text.indexOf("\"command\"");
  if (start >= 0) {
    int colon = text.indexOf(':', start + 9);
    int quote = text.indexOf('"', colon >= 0 ? colon : start);
    if (quote >= 0) {
      int end = text.indexOf('"', quote + 1);
      if (end > quote) text = text.substring(quote + 1, end);
    }
  } else if (text.indexOf("cmd=") >= 0) {
    int startCmd = text.indexOf("cmd=") + 4;
    int amp = text.indexOf('&', startCmd);
    text = text.substring(startCmd, amp >= 0 ? amp : text.length());
  }

  text.trim();
  if (text == "forward" || text == "move") out = Command::FORWARD;
  else if (text == "backward" || text == "back") out = Command::BACKWARD;
  else if (text == "forwardleft" || text == "forward_left") out = Command::FORWARD_LEFT;
  else if (text == "forwardright" || text == "forward_right") out = Command::FORWARD_RIGHT;
  else if (text == "left") out = Command::LEFT;
  else if (text == "right") out = Command::RIGHT;
  else if (text == "stop") out = Command::STOP;
  else return false;
  return true;
}

static void sendResponse(WiFiClient &client, int code, const char *status, const String &body) {
  client.printf("HTTP/1.1 %d %s\r\n", code, status);
  client.println("Content-Type: application/json");
  client.println("Access-Control-Allow-Origin: *");
  client.println("Access-Control-Allow-Methods: POST, GET, OPTIONS");
  client.println("Access-Control-Allow-Headers: Content-Type");
  client.println("Access-Control-Max-Age: 600");
  client.printf("Content-Length: %d\r\n", (int)body.length());
  client.println("Connection: close\r\n");
  client.print(body);
}

static void wifiTask(void *parameter) {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.printf("Connecting to Wi-Fi: %s", WIFI_SSID);

  bool wasConnected = false;
  while (true) {
    if (WiFi.status() == WL_CONNECTED) {
      if (!wasConnected) {
        xSemaphoreTake(ipMutex, portMAX_DELAY);
        currentIp = WiFi.localIP();
        xSemaphoreGive(ipMutex);
        Serial.printf("\nESP32 ready: http://%s/command\n", currentIp.toString().c_str());
        wasConnected = true;
      }
    } else {
      if (wasConnected) {
        Serial.println("\nWi-Fi lost; stopping motors");
        Command stop = Command::STOP;
        xQueueOverwrite(commandQueue, &stop);
        wasConnected = false;
      }
      Serial.print('.');
      WiFi.reconnect();
    }
    vTaskDelay(pdMS_TO_TICKS(WIFI_CHECK_MS));
  }
  vTaskDelete(NULL);
}

static void httpTask(void *parameter) {
  WiFiServer server(HTTP_PORT);
  server.begin();
  server.setNoDelay(true);

  while (true) {
    if (WiFi.status() != WL_CONNECTED) {
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }
    WiFiClient client = server.accept();
    if (!client) {
      vTaskDelay(pdMS_TO_TICKS(10));
      continue;
    }

    client.setTimeout(1500);
    String requestLine = client.readStringUntil('\r');
    client.readStringUntil('\n');  // consume remaining CRLF
    String headers = "";
    int contentLength = 0;
    while (true) {
      String line = client.readStringUntil('\n');
      if (line.length() == 0 || line == "\r" || !client.connected()) break;
      headers += line;
      if (line.startsWith("Content-Length:") || line.startsWith("content-length:")) {
        contentLength = atoi(line.substring(line.indexOf(':') + 1).c_str());
      }
    }

    String method = requestLine.substring(0, requestLine.indexOf(' '));
    String path = requestLine.substring(requestLine.indexOf(' ') + 1);
    int query = path.indexOf(' ');
    if (query >= 0) path = path.substring(0, query);
    method.trim();
    path.trim();

    if (method == "OPTIONS") {
      sendResponse(client, 204, "No Content", "");
    } else if (method == "GET" && path == "/health") {
      sendResponse(client, 200, "OK", "{\"status\":\"ok\"}");
    } else if (method == "POST" && path == "/command") {
      String body = "";
      if (contentLength > 0 && contentLength < 512) {
        body.reserve(contentLength);
        for (int i = 0; i < contentLength; i++) {
          int byte = client.read();
          if (byte < 0) break;
          body += (char)byte;
        }
      }
      Command command;
      if (parseCommand(body, command)) {
        xQueueOverwrite(commandQueue, &command);
        sendResponse(client, 200, "OK", "{\"status\":\"ok\"}");
      } else {
        sendResponse(client, 400, "Bad Request", "{\"status\":\"bad_command\"}");
      }
    } else if (method == "GET" && path.startsWith("/command?")) {
      Command command;
      if (parseCommand(path, command)) {
        xQueueOverwrite(commandQueue, &command);
        sendResponse(client, 200, "OK", "{\"status\":\"ok\"}");
      } else {
        sendResponse(client, 400, "Bad Request", "{\"status\":\"bad_command\"}");
      }
    } else {
      sendResponse(client, 404, "Not Found", "{\"status\":\"not_found\"}");
    }
    client.stop();
  }
  vTaskDelete(NULL);
}

static void motorTask(void *parameter) {
  applyCommand(Command::STOP);
  Command command = Command::STOP;
  while (true) {
    if (xQueueReceive(commandQueue, &command, pdMS_TO_TICKS(COMMAND_TIMEOUT_MS)) == pdTRUE) {
      applyCommand(command);
    } else {
      applyCommand(Command::STOP);  // failsafe when no command arrives
    }
  }
  vTaskDelete(NULL);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_IN1, OUTPUT);
  pinMode(PIN_IN2, OUTPUT);
  pinMode(PIN_IN3, OUTPUT);
  pinMode(PIN_IN4, OUTPUT);
  ledcAttach(PIN_ENA, PWM_FREQ, PWM_RESOLUTION);
  ledcAttach(PIN_ENB, PWM_FREQ, PWM_RESOLUTION);
  applyCommand(Command::STOP);

  commandQueue = xQueueCreate(1, sizeof(Command));
  ipMutex = xSemaphoreCreateMutex();

  xTaskCreatePinnedToCore(motorTask, "motor", 2048, NULL, 3, NULL, 1);
  xTaskCreatePinnedToCore(httpTask, "http", 8192, NULL, 2, NULL, 0);
  xTaskCreatePinnedToCore(wifiTask, "wifi", 4096, NULL, 1, NULL, 0);
}

void loop() {
  vTaskDelay(pdMS_TO_TICKS(1000));
}
