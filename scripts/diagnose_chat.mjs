import fs from "node:fs";

const BASE_URL =
  "https://ai-super-sales-agent-x-staging.city-science-academy-digital-campus.workers.dev";
const sessionRes = await fetch(`${BASE_URL}/api/session`, { method: "POST" });
const session = await sessionRes.json();
console.log("Session:", session.sessionId);

const wsUrl =
  BASE_URL.replace(/^http/, "ws") +
  `/agents/chat-agent/${session.sessionId}?token=${session.sessionToken}`;
console.log("Connecting WS:", wsUrl);

const ws = new WebSocket(wsUrl);

ws.onopen = () => {
  console.log("WS Opened! Waiting for server handshake...");
};

ws.onmessage = (event) => {
  console.log("WS Message (len=" + event.data.length + "):", event.data.slice(0, 200));
  try {
    const data = JSON.parse(event.data);
    if (data.type === "cf_agent_identity") {
      console.log("Identity received! Sending chat request with parts...");
      const payload = {
        type: "cf_agent_use_chat_request",
        id: "chat_req_1",
        init: {
          method: "POST",
          body: JSON.stringify({
            messages: [
              {
                id: "msg-1",
                role: "user",
                parts: [
                  { type: "text", text: "Hello, what luxury properties do you have in downtown?" },
                ],
              },
            ],
          }),
        },
      };
      ws.send(JSON.stringify(payload));
    }
  } catch (err) {
    console.error("Parse error:", err);
  }
};

ws.onerror = (err) => {
  console.error("WS Error:", err);
};

ws.onclose = (ev) => {
  console.log("WS Closed:", ev.code, ev.reason);
  process.exit(0);
};

setTimeout(() => {
  console.log("Timeout 20s reached");
  ws.close();
  process.exit(0);
}, 20000);
