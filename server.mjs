// Node 18+. Env: GEMINI_API_KEY, APP_TOKEN, optional GEMINI_MODEL, PORT
import http from "node:http";
const { GEMINI_API_KEY: key, APP_TOKEN: token, GEMINI_MODEL: model = "gemini-flash-latest", PORT = 8080 } = process.env;
if (!key || !token) throw new Error("Set GEMINI_API_KEY and APP_TOKEN");

http.createServer(async (req, res) => {
  const send = (code, obj) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(obj));
  if (req.method !== "POST" || req.url !== "/chat") return send(404, {});
  if (req.headers["x-app-token"] !== token) return send(401, { error: "bad token" });
  try {
    let body = "";
    for await (const c of req) { body += c; if (body.length > 200000) return send(413, {}); }
    const contents = JSON.parse(body).messages.map(m => {
      const parts = [{ text: m.text }];
      const yt = m.role === "user" && m.text.match(/https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[\w-]+/);
      if (yt) parts.push({ file_data: { file_uri: yt[0] } });
      return { role: m.role, parts };
    });
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: "You are ANIKET AI. Reply concisely in Hindi unless asked otherwise. Never claim to have done a phone action." }] },
        contents, tools: [{ google_search: {} }],
      }),
    });
    const data = await r.json();
    if (!r.ok) return send(502, { error: data.error?.message });
    const reply = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "जवाब नहीं मिला";
    send(200, { reply });
  } catch (e) { console.error(e); send(500, { error: "server error" }); }
}).listen(PORT);
