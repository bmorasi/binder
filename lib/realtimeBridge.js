const { getIo } = require("./socketIo");

function normalizeBaseUrl(value = "") {
  return String(value || "").trim().replace(/\/$/, "");
}

async function publishRealtime({ event = "", room = "", payload = {} } = {}) {
  const eventName = String(event || "").trim();
  const roomName = String(room || "").trim();
  if (!eventName) return;

  const io = getIo();
  if (io) {
    if (roomName) io.to(roomName).emit(eventName, payload);
    else io.emit(eventName, payload);
  }

  const baseUrl = normalizeBaseUrl(process.env.REALTIME_BRIDGE_URL || "");
  const token = String(process.env.REALTIME_BRIDGE_TOKEN || "").trim();
  if (!baseUrl || !token) return;

  try {
    const response = await fetch(`${baseUrl}/internal/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Bridge-Token": token,
      },
      body: JSON.stringify({ event: eventName, room: roomName, payload }),
    });

    if (!response.ok) {
      console.warn(`[realtimeBridge] publish failed event=${eventName} room=${roomName} status=${response.status}`);
    }
  } catch (error) {
    console.warn(`[realtimeBridge] publish error event=${eventName} room=${roomName}: ${error.message}`);
  }
}

module.exports = { publishRealtime };