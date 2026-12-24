// ANIKET AI 3.0 backend — Node 18+, no runtime packages required.
// Required Render env: GEMINI_API_KEY, FIREBASE_PROJECT_ID. Optional: GEMINI_MODEL, PORT.
import http from "node:http";
import { createVerify } from "node:crypto";

const {
  GEMINI_API_KEY: apiKey,
  FIREBASE_PROJECT_ID: projectId,
  GEMINI_MODEL: model = "gemini-2.5-flash",
  PORT = 8080,
} = process.env;

if (!apiKey) throw new Error("Missing GEMINI_API_KEY");
if (!projectId) throw new Error("Missing FIREBASE_PROJECT_ID");

const CERT_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certCache = { keys: null, expiresAt: 0 };
const requestCounts = new Map();

function send(res, status, data) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  });
  res.end(JSON.stringify(data));
}

async function getCerts() {
  if (certCache.keys && Date.now() < certCache.expiresAt) return certCache.keys;
  const response = await fetch(CERT_URL);
  if (!response.ok) throw new Error("Could not retrieve Firebase signing certificates");
  const keys = await response.json();
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\\d+)/)?.[1] || 3600);
  certCache = { keys, expiresAt: Date.now() + Math.max(60, maxAge) * 1000 };
  return keys;
}

async function verifyFirebaseIdToken(authHeader) {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch { return null; }
  if (header.alg !== "RS256" || !header.kid) return null;
  const certs = await getCerts();
  const cert = certs[header.kid];
  if (!cert) return null;
  const verifier = createVerify("RSA-SHA256");
  verifier.update(parts[0] + "." + parts[1]);
  verifier.end();
  if (!verifier.verify(cert, Buffer.from(parts[2], "base64url"))) return null;
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      typeof payload.sub !== "string" || payload.sub.length === 0 ||
      !Number.isFinite(payload.exp) || payload.exp <= now ||
      !Number.isFinite(payload.iat) || payload.iat > now + 60) return null;
  return { uid: payload.sub, email: payload.email || null };
}

function allowedByRateLimit(ip) {
  const now = Date.now();
  const item = requestCounts.get(ip);
  if (!item || now - item.start >= 60_000) {
    requestCounts.set(ip, { start: now, count: 1 });
    return true;
  }
  item.count += 1;
  return item.count <= 20;
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1_000_000) throw new Error("Request body too large");
  }
  return JSON.parse(raw || "{}");
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method === "GET" && (req.url === "/" || req.url === "/health")) {
    return send(res, 200, { service: "ANIKET AI 3.0", status: "ok", model, firebaseAuth: true });
  }
  if (req.method !== "POST" || req.url !== "/api/chat") {
    return send(res, 404, { error: "Route not found. Use POST /api/chat." });
  }

  const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
  if (!allowedByRateLimit(ip)) return send(res, 429, { error: "Too many requests. Please wait one minute." });

  try {
    const user = await verifyFirebaseIdToken(req.headers.authorization);
    if (!user) return send(res, 401, { error: "Firebase sign-in required. Please update ANIKET AI and try again." });

    const body = await readJson(req);
    const message = String(body.message || "").trim();
    if (!message) return send(res, 400, { error: "Message is required." });

    const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
    const contents = history
      .filter((m) => String(m.content || "").trim() && String(m.content).trim() !== message)
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: String(m.content).slice(0, 8000) }],
      }));
    contents.push({ role: "user", parts: [{ text: message.slice(0, 8000) }] });

    const language = body.language === "hindi"
      ? "Reply in natural Hindi using Devanagari."
      : body.language === "english"
        ? "Reply in clear, concise English."
        : "Match the user's language naturally (Hindi, English, or Hinglish).";

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          system_instruction: {
            parts: [{ text: `You are ANIKET AI, a helpful personal assistant. ${language} Be accurate, concise, and voice-friendly. Never claim you performed a phone action unless the Android app confirms it.` }],
          },
          contents,
          generationConfig: { temperature: 0.7, maxOutputTokens: 1200 },
        }),
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("[Gemini]", response.status, data?.error?.message || "upstream error");
      return send(res, 502, { error: "Gemini API request failed. Check the Render GEMINI_API_KEY and model." });
    }
    const reply = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
    if (!reply) return send(res, 502, { error: "Gemini returned an empty response." });
    return send(res, 200, { reply });
  } catch (error) {
    console.error("[API]", error.message);
    return send(res, error.message === "Request body too large" ? 413 : 500, {
      error: error.message === "Request body too large" ? error.message : "Backend request failed.",
    });
  }
});

server.listen(Number(PORT), "0.0.0.0", () => {
  console.log(`ANIKET AI 3.0 backend listening on port ${PORT}`);
});
