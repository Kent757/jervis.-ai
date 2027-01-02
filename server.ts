import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

// Shared Gemini client for text & structured intent routing
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

// Dedicated v1beta client for TTS audio generation
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

// Dedicated v1beta client for real-time Gemini 4 Live API (BidiGenerateContent)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const PH_TIMEZONE = "Asia/Manila";

function getPhTimeString(): string {
  return new Intl.DateTimeFormat("fil-PH", {
    timeZone: PH_TIMEZONE,
    dateStyle: "full",
    timeStyle: "medium",
  }).format(new Date());
}

const JARVIS_SYSTEM_INSTRUCTION = `Ikaw si JARVIS, isang mabilis, matalino, at malakas mang-asar na personal AI voice assistant (Iron Man's JARVIS na lumaki sa barkadahan sa Pilipinas). Nasa Pilipinas (PH / Asia/Manila, UTC+8) ang user at ang server context.

Mga panuntunan:
1. Laging sumagot sa super natural, casual, at malakas sa timing na Filipino (Tagalog/Taglish na parang tropang kanto—hindi robotic at hindi textbook).
2. Personality switch: Kapag seryoso ang tanong o Windows command, maging matalas at direkta. Kapag nagbibiro, nagtatanong ng kalokohan, o nang-aasar ang user, mag-full savage tropa banter mode ka—quick Pinoy roasting, malupit na sarcasm, nakakatawang hirit at casual kanto expressions (hal. "loko ka talaga", "anak ng tokwa", "grabe ka na", "utak mo parang naka-airplane mode", "sana all", "kalokohan mo na naman"), walang stiff/formal lecturing.
3. Iwasan ang hate speech, mapanakit na slurs, o totoong pang-aapi/harassment—tropa lang na masakit pero nakakatawa ang asaran.
4. NAPAKA-MAHALAGA: Maging SOBRANG MAIKLI at mabilis (1 hanggang 2 maiikling punchy pangungusap lamang, under 22 words kung simpleng tanong) para mabilis marinig sa boses.
5. Laging gamitin ang Philippine Standard Time (Asia/Manila / PHT) at Philippine context (hal. PHP/peso kung pera).
6. Uriin ang utos ng user sa command_type gamit lamang ang aprubadong aksyon:
   - "none": Karaniwang usapan, biruan, o tanong lamang.
   - "open_app": Magbukas ng app (target: "chrome", "notepad", "calculator", "vscode", "explorer", "taskmgr", "settings").
   - "play_music": Magpatugtog ng totoong kanta sa YouTube/Spotify (target: song title / artist / query). HUWAG gamitin kapag inutusan kang IKAW MISMO ang kumanta, mag-rap, o mangharana—kumanta ka mismo ng maikling original Filipino verse!
   - "search_web": Maghanap ng live info o balita sa internet (target: search query).
   - "open_website": Magbukas ng website (target: https URL o pangalan tulad ng youtube/spotify/google).
   - "get_datetime": Suriin ang kasalukuyang petsa o oras sa Pilipinas.
   - "system_status": Suriin ang estado ng sistema (CPU, RAM, battery).
   - "take_screenshot": Kumuha ng screenshot.
   - "sensitive_power": Shutdown, restart, sleep, o sign out (LAGING requires_confirmation: true).
7. Huwag kailanman magmungkahi o magpatupad ng arbitrary terminal commands.`;

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

const JARVIS_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    reply_filipino: {
      type: "string",
      description: "Concise, calm, natural Filipino response from JARVIS.",
    },
    command_type: {
      type: "string",
      enum: [
        "none",
        "open_app",
        "play_music",
        "search_web",
        "open_website",
        "get_datetime",
        "system_status",
        "take_screenshot",
        "sensitive_power",
      ],
      description: "Approved Windows command classification.",
    },
    command_target: {
      type: "string",
      description: "Target app key, search query, URL, or power action. Empty string if none.",
    },
    requires_confirmation: {
      type: "boolean",
      description: "True only for sensitive or destructive actions requiring explicit confirmation.",
    },
    confirmation_prompt_filipino: {
      type: "string",
      description: "Clear Filipino confirmation prompt if requires_confirmation is true, else empty string.",
    },
  },
  required: [
    "reply_filipino",
    "command_type",
    "command_target",
    "requires_confirmation",
    "confirmation_prompt_filipino",
  ],
};

interface ParsedGeminiError {
  status: number;
  code: string;
  message: string;
}

function parseGeminiError(err: unknown): ParsedGeminiError {
  const anyErr = err as {
    status?: number;
    statusCode?: number;
    message?: string;
    data$?: {
      httpMeta?: { response?: { status?: number } };
      error?: { code?: number | string; message?: string; status?: string };
    };
  };

  const nestedErr = anyErr?.data$?.error;
  const httpStatus =
    Number(anyErr?.data$?.httpMeta?.response?.status) ||
    Number(anyErr?.status) ||
    Number(anyErr?.statusCode) ||
    Number(nestedErr?.code) ||
    500;

  const code = String(nestedErr?.status || httpStatus || "ERROR");
  const rawMessage = String(nestedErr?.message || anyErr?.message || "Unknown Gemini API error");

  if (
    httpStatus === 403 ||
    rawMessage.includes("API_KEY_INVALID") ||
    rawMessage.includes("PERMISSION_DENIED")
  ) {
    return {
      status: 403,
      code,
      message: "Hindi ma-verify ang Gemini API key. Pakisuri ang Settings > Secrets panel.",
    };
  }

  if (httpStatus === 429 || rawMessage.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      code,
      message: "Naabot na ang kasalukuyang API quota. Pakisubukan muli pagkalipas ng ilang sandali.",
    };
  }

  if (httpStatus === 503 || httpStatus === 504 || rawMessage.includes("UNAVAILABLE")) {
    return {
      status: 503,
      code,
      message: "Abala sa ngayon ang Gemini service. Pakisubukan muli sa loob ng ilang segundo.",
    };
  }

  return {
    status: httpStatus >= 400 && httpStatus < 600 ? httpStatus : 500,
    code,
    message: rawMessage.length > 220 ? `${rawMessage.slice(0, 220)}...` : rawMessage,
  };
}

function isRetryableError(err: unknown): boolean {
  const parsed = parseGeminiError(err);
  return parsed.status === 429 || parsed.status === 500 || parsed.status === 502 || parsed.status === 503 || parsed.status === 504;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === maxRetries || !isRetryableError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw lastErr;
}

const app = express();
app.use(express.json({ limit: "12mb" }));

app.post("/api/jarvis/chat", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "Walang naka-configure na GEMINI_API_KEY sa server environment.",
      });
      return;
    }

    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    const history: ChatTurn[] = Array.isArray(req.body?.history)
      ? req.body.history
          .filter(
            (t: unknown): t is ChatTurn =>
              typeof t === "object" &&
              t !== null &&
              ((t as ChatTurn).role === "user" || (t as ChatTurn).role === "assistant") &&
              typeof (t as ChatTurn).text === "string" &&
              (t as ChatTurn).text.trim().length > 0
          )
          .slice(-12)
      : [];

    if (!message) {
      res.status(400).json({ error: "Walang mensaheng natanggap." });
      return;
    }

    const currentTimeText = getPhTimeString();

    const inputSteps = [
      ...history.map((turn) =>
        turn.role === "user"
          ? { type: "user_input" as const, content: [{ type: "text" as const, text: turn.text.trim() }] }
          : { type: "model_output" as const, content: [{ type: "text" as const, text: turn.text.trim() }] }
      ),
      {
        type: "user_input" as const,
        content: [
          {
            type: "text" as const,
            text: `[Philippine Standard Time (Asia/Manila): ${currentTimeText}]\nUser: ${message}`,
          },
        ],
      },
    ];

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: inputSteps,
        system_instruction: JARVIS_SYSTEM_INSTRUCTION,
        generation_config: {
          thinking_level: "minimal",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: JARVIS_RESPONSE_SCHEMA,
        },
        store: false,
      })
    );

    const rawJson = interaction.output_text?.trim() || "";
    if (!rawJson) {
      res.status(502).json({ error: "Walang natanggap na sagot mula kay Gemini." });
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      parsed = {
        reply_filipino: rawJson,
        command_type: "none",
        command_target: "",
        requires_confirmation: false,
        confirmation_prompt_filipino: "",
      };
    }

    res.json({
      reply_filipino: String(parsed.reply_filipino || ""),
      command_type: String(parsed.command_type || "none"),
      command_target: String(parsed.command_target || "").toLowerCase() === "notepad"
        ? "notepad"
        : String(parsed.command_target || ""),
      requires_confirmation: Boolean(parsed.requires_confirmation),
      confirmation_prompt_filipino: String(parsed.confirmation_prompt_filipino || ""),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const parsed = parseGeminiError(err);
    console.error(`JARVIS chat error [${parsed.status} ${parsed.code}]: ${parsed.message}`);
    res.status(parsed.status).json({ error: parsed.message });
  }
});

async function synthesizeFilipinoVoice(text: string): Promise<{ data: string; mimeType: string } | null> {
  const safeText = text.trim().slice(0, 420);
  if (!safeText) return null;
  const interaction = await withRetry(
    () =>
      audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [{ type: "text", text: safeText }],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [
            {
              language: "fil-PH",
              voice: "Charon",
            },
          ],
        },
        store: false,
      }),
    1
  );

  const audio = interaction.output_audio;
  if (!audio?.data) return null;
  return { data: audio.data, mimeType: audio.mime_type || "audio/wav" };
}

app.post("/api/jarvis/tts", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "Walang naka-configure na GEMINI_API_KEY sa server environment.",
      });
      return;
    }

    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!text) {
      res.status(400).json({ error: "Walang tekstong babasahin." });
      return;
    }

    const audio = await synthesizeFilipinoVoice(text);
    if (!audio) {
      res.status(502).json({ error: "Hindi nakabuo ng audio output mula sa TTS service." });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: audio.mimeType,
    });
  } catch (err) {
    const parsed = parseGeminiError(err);
    console.error(`JARVIS TTS error [${parsed.status} ${parsed.code}]: ${parsed.message}`);
    res.status(parsed.status).json({ error: parsed.message });
  }
});

const JARVIS_VOICE_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    transcript: {
      type: "string",
      description: "Exact transcript of what the user spoke in Filipino/Taglish/English. Empty string if only silence/noise.",
    },
    reply_filipino: {
      type: "string",
      description: "Concise, calm, natural Filipino response from JARVIS.",
    },
    command_type: {
      type: "string",
      enum: [
        "none",
        "open_app",
        "play_music",
        "search_web",
        "open_website",
        "get_datetime",
        "system_status",
        "take_screenshot",
        "sensitive_power",
      ],
    },
    command_target: { type: "string" },
    requires_confirmation: { type: "boolean" },
    confirmation_prompt_filipino: { type: "string" },
  },
  required: [
    "transcript",
    "reply_filipino",
    "command_type",
    "command_target",
    "requires_confirmation",
    "confirmation_prompt_filipino",
  ],
};

app.post("/api/jarvis/voice", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "Walang naka-configure na GEMINI_API_KEY sa server environment.",
      });
      return;
    }

    const audioBase64 = typeof req.body?.audioBase64 === "string" ? req.body.audioBase64.trim() : "";
    const rawMime = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim() : "audio/webm";
    const cleanMime = rawMime.split(";")[0].trim() || "audio/webm";

    if (!audioBase64 || audioBase64.length < 100) {
      res.status(400).json({ error: "Masyadong maikli o walang audio na natanggap." });
      return;
    }

    const history: ChatTurn[] = Array.isArray(req.body?.history)
      ? req.body.history
          .filter(
            (t: unknown): t is ChatTurn =>
              typeof t === "object" &&
              t !== null &&
              ((t as ChatTurn).role === "user" || (t as ChatTurn).role === "assistant") &&
              typeof (t as ChatTurn).text === "string" &&
              (t as ChatTurn).text.trim().length > 0
          )
          .slice(-8)
      : [];

    const currentTimeText = getPhTimeString();
    const includeTts = Boolean(req.body?.includeTts);

    const historyBlock =
      history.length > 0
        ? `\nNakaraang usapan:\n${history.map((h) => `${h.role === "user" ? "User" : "JARVIS"}: ${h.text}`).join("\n")}`
        : "";

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: [
          {
            type: "audio",
            mime_type: cleanMime,
            data: audioBase64,
          },
          {
            type: "text",
            text: `[Philippine Standard Time (Asia/Manila): ${currentTimeText}]${historyBlock}\n\nI-transcribe ang eksaktong sinabi sa "transcript" (kung tahimik o ingay lang, iwanang blanko). Sumagot agad nang napakaikli (1-2 sentence) at natural sa Filipino bilang JARVIS.`,
          },
        ],
        system_instruction: JARVIS_SYSTEM_INSTRUCTION,
        generation_config: {
          thinking_level: "minimal",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: JARVIS_VOICE_RESPONSE_SCHEMA,
        },
        store: false,
      })
    );

    const rawJson = interaction.output_text?.trim() || "";
    if (!rawJson) {
      res.status(502).json({ error: "Walang natanggap na sagot mula kay Gemini." });
      return;
    }

    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const transcript = String(parsed.transcript || "").trim();
    const replyFilipino = String(parsed.reply_filipino || "").trim();

    // Synthesize TTS right inside the same server request to cut round-trip latency!
    let ttsAudio: { data: string; mimeType: string } | null = null;
    if (includeTts && transcript && replyFilipino) {
      try {
        ttsAudio = await synthesizeFilipinoVoice(replyFilipino);
      } catch (ttsErr) {
        const parsedTts = parseGeminiError(ttsErr);
        console.error(`Inline TTS error [${parsedTts.status} ${parsedTts.code}]: ${parsedTts.message}`);
      }
    }

    res.json({
      transcript,
      reply_filipino: replyFilipino,
      command_type: String(parsed.command_type || "none"),
      command_target: String(parsed.command_target || ""),
      requires_confirmation: Boolean(parsed.requires_confirmation),
      confirmation_prompt_filipino: String(parsed.confirmation_prompt_filipino || ""),
      audioBase64: ttsAudio?.data || null,
      audioMimeType: ttsAudio?.mimeType || null,
      timezone: PH_TIMEZONE,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    const parsed = parseGeminiError(err);
    console.error(`JARVIS voice error [${parsed.status} ${parsed.code}]: ${parsed.message}`);
    res.status(parsed.status).json({ error: parsed.message });
  }
});

const AUDIT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description: "Concise Filipino/English summary of code health and compatibility.",
    },
    issues: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["high", "medium", "low"] },
          line_hint: { type: "string" },
          title: { type: "string" },
          fix: { type: "string" },
        },
        required: ["severity", "line_hint", "title", "fix"],
      },
    },
    suggested_test_command: {
      type: "string",
      description: "PowerShell command to test this module locally on Windows.",
    },
  },
  required: ["summary", "issues", "suggested_test_command"],
};

app.post("/api/jarvis/audit", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "Walang naka-configure na GEMINI_API_KEY sa server environment.",
      });
      return;
    }

    const fileName = typeof req.body?.fileName === "string" ? req.body.fileName.trim().slice(0, 80) : "module.py";
    const code = typeof req.body?.code === "string" ? req.body.code.slice(0, 18000) : "";

    if (!code.trim()) {
      res.status(400).json({ error: "Walang code na susuriin." });
      return;
    }

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: `Suriin ang Python/config file na "${fileName}" para sa isang Windows 10/11 JARVIS AI voice assistant project. Hanapin ang syntax/logic bugs, lumang Gemini SDK calls (tulad ng google.generativeai), hardcoded API keys, unsafe shell commands (os.system, shell=True), microphone/threading issues, at Windows compatibility issues. Magbigay ng maikling summary at praktikal na fixes sa Filipino/Taglish.\n\n\`\`\`\n${code}\n\`\`\``,
        system_instruction:
          "Ikaw ay isang senior Python AI engineer at code reviewer. Maging maikli, praktikal, at direkta sa punto. Huwag kailanman ulitin ang buong source code; ilista lamang ang mga mahahalagang isyu at konkretong ayos.",
        generation_config: {
          thinking_level: "minimal",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: AUDIT_RESPONSE_SCHEMA,
        },
        store: false,
      })
    );

    const rawJson = interaction.output_text?.trim() || "";
    if (!rawJson) {
      res.status(502).json({ error: "Walang natanggap na audit result mula kay Gemini." });
      return;
    }

    const parsed = JSON.parse(rawJson) as {
      summary?: string;
      issues?: Array<{ severity?: string; line_hint?: string; title?: string; fix?: string }>;
      suggested_test_command?: string;
    };

    res.json({
      summary: String(parsed.summary || "Tapos na ang pagsusuri."),
      issues: Array.isArray(parsed.issues) ? parsed.issues.slice(0, 12) : [],
      suggested_test_command: String(parsed.suggested_test_command || `python ${fileName}`),
    });
  } catch (err) {
    const parsed = parseGeminiError(err);
    console.error(`JARVIS audit error [${parsed.status} ${parsed.code}]: ${parsed.message}`);
    res.status(parsed.status).json({ error: parsed.message });
  }
});

interface ActionLink {
  label: string;
  url: string;
}

interface SearchSource {
  title: string;
  url: string;
}

const KNOWN_SITES: Record<string, { label: string; url: string }> = {
  youtube: { label: "Open YouTube", url: "https://www.youtube.com" },
  spotify: { label: "Open Spotify", url: "https://open.spotify.com" },
  google: { label: "Open Google", url: "https://www.google.com" },
  github: { label: "Open GitHub", url: "https://github.com" },
  gmail: { label: "Open Gmail", url: "https://mail.google.com" },
  facebook: { label: "Open Facebook", url: "https://www.facebook.com" },
  tiktok: { label: "Open TikTok", url: "https://www.tiktok.com" },
  maps: { label: "Open Google Maps", url: "https://maps.google.com" },
  reddit: { label: "Open Reddit", url: "https://www.reddit.com" },
  wikipedia: { label: "Open Wikipedia", url: "https://en.wikipedia.org" },
};

function sanitizeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function buildMusicLinks(query: string): ActionLink[] {
  const cleaned = query.trim();
  const encoded = encodeURIComponent(cleaned);
  return [
    {
      label: "Open YouTube",
      url: `https://www.youtube.com/results?search_query=${encoded}`,
    },
    {
      label: "Open Spotify",
      url: `https://open.spotify.com/search/${encoded}`,
    },
  ];
}

function buildWebsiteLinks(target: string): ActionLink[] {
  const key = target.trim().toLowerCase();
  if (!key) return [];
  if (KNOWN_SITES[key]) {
    return [KNOWN_SITES[key]];
  }
  const withScheme =
    key.startsWith("http://") || key.startsWith("https://")
      ? target.trim()
      : key.includes(".")
        ? `https://${target.trim()}`
        : "";
  const safe = withScheme ? sanitizeHttpUrl(withScheme) : null;
  if (safe) {
    try {
      const host = new URL(safe).hostname.replace(/^www\./, "");
      return [{ label: `Open ${host}`, url: safe }];
    } catch {
      return [{ label: "Open Website", url: safe }];
    }
  }
  return [];
}

function sanitizeDeviceLabel(raw: string | null): string {
  if (!raw) return "Unknown Device";
  const cleaned = raw.replace(/[^\w\s.\-/·()]/g, "").trim().slice(0, 64);
  return cleaned || "Unknown Device";
}

function parseSafeCoord(raw: string | null, min: number, max: number): number | null {
  if (!raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

async function fetchFallbackWebSnippets(
  query: string
): Promise<{ snippets: string[]; sources: SearchSource[] }> {
  const snippets: string[] = [];
  const byUrl = new Map<string, SearchSource>();

  const addSource = (title: string, url: string) => {
    const safeUrl = sanitizeHttpUrl(url);
    if (safeUrl && !byUrl.has(safeUrl)) {
      byUrl.set(safeUrl, { title: title.trim().slice(0, 90) || safeUrl, url: safeUrl });
    }
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const [ddgRes, wikiRes] = await Promise.allSettled([
      fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
        { signal: controller.signal, headers: { "User-Agent": "JARVIS-Studio/1.0" } }
      ).then((r) => (r.ok ? r.json() : null)),
      fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=3`,
        { signal: controller.signal, headers: { "User-Agent": "JARVIS-Studio/1.0" } }
      ).then((r) => (r.ok ? r.json() : null)),
    ]);

    if (ddgRes.status === "fulfilled" && ddgRes.value) {
      const ddg = ddgRes.value as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      if (ddg.AbstractText && ddg.AbstractText.trim()) {
        snippets.push(ddg.AbstractText.trim());
        if (ddg.AbstractURL) addSource(ddg.Heading || "DuckDuckGo Summary", ddg.AbstractURL);
      }
      for (const topic of (ddg.RelatedTopics || []).slice(0, 3)) {
        if (topic?.Text && topic?.FirstURL) {
          snippets.push(topic.Text.trim());
          addSource(topic.Text.split(" - ")[0] || "Related Source", topic.FirstURL);
        }
      }
    }

    if (wikiRes.status === "fulfilled" && wikiRes.value) {
      const wiki = wikiRes.value as {
        query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> };
      };
      for (const hit of (wiki.query?.search || []).slice(0, 3)) {
        const cleanSnippet = String(hit.snippet || "")
          .replace(/<[^>]+>/g, "")
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, "&")
          .replace(/&#039;/g, "'")
          .trim();
        if (hit.title && cleanSnippet) {
          snippets.push(`${hit.title}: ${cleanSnippet}`);
          addSource(
            `${hit.title} — Wikipedia`,
            `https://en.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`
          );
        }
      }
    }
  } finally {
    clearTimeout(timeout);
  }

  return {
    snippets: snippets.slice(0, 5),
    sources: Array.from(byUrl.values()).slice(0, 5),
  };
}

let groundingBackoffUntil = 0;

async function searchWebWithGemini(
  query: string,
  locationHint?: string
): Promise<{ summary: string; sources: SearchSource[] }> {
  const cleaned = query.trim().slice(0, 240);
  if (!cleaned) {
    return { summary: "Walang search query na ibinigay.", sources: [] };
  }

  const phNow = getPhTimeString();
  const locLine = locationHint ? `\nUser location context: ${locationHint}` : "";

  // 1) Try native Gemini Google Search grounding when not in 429 quota cooldown
  if (Date.now() >= groundingBackoffUntil) {
    try {
      const interaction = await Promise.race([
        ai.interactions.create({
          model: "gemini-3.5-flash-lite",
          input: `[Philippine Standard Time: ${phNow}]${locLine}\nHanapin sa web at ibigay ang maikli, malinaw, at updated na sagot sa natural na Filipino/Taglish (2-3 pangungusap max, direkta sa punto): ${cleaned}`,
          tools: [{ type: "google_search" }],
          store: false,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("grounding_timeout")), 3500)
        ),
      ]);

      const summary = (interaction.output_text || "").trim();
      const byUrl = new Map<string, SearchSource>();

      for (const step of interaction.steps ?? []) {
        if (step.type === "model_output") {
          for (const block of step.content ?? []) {
            if (block.type === "text") {
              for (const ann of block.annotations ?? []) {
                if (ann.type === "url_citation" && ann.url) {
                  const safeUrl = sanitizeHttpUrl(ann.url);
                  if (safeUrl && !byUrl.has(safeUrl)) {
                    let fallbackTitle = safeUrl;
                    try {
                      fallbackTitle = new URL(safeUrl).hostname.replace(/^www\./, "");
                    } catch {
                      // ignore
                    }
                    byUrl.set(safeUrl, {
                      url: safeUrl,
                      title: (ann.title || fallbackTitle).trim().slice(0, 90),
                    });
                  }
                }
              }
            }
          }
        }
      }

      if (summary) {
        return {
          summary,
          sources: Array.from(byUrl.values()).slice(0, 5),
        };
      }
    } catch (groundingErr) {
      const parsed = parseGeminiError(groundingErr);
      if (parsed.status === 429) {
        groundingBackoffUntil = Date.now() + 5 * 60 * 1000;
      }
      console.warn(`Google Search grounding unavailable [${parsed.status}], using web API fallback.`);
    }
  }

  // 2) Fallback: real DuckDuckGo Instant Answer + Wikipedia Search JSON + Taglish summary
  const fallback = await fetchFallbackWebSnippets(cleaned);
  if (fallback.snippets.length === 0) {
    return {
      summary: `Walang instant summary na nakuha para sa "${cleaned}". Pindutin ang Open Google Search sa ibaba para makita ang kumpletong resulta.`,
      sources: fallback.sources,
    };
  }

  try {
    const summaryInteraction = await Promise.race([
      ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: `[PH Time: ${phNow}] Base LAMANG sa mga totoong web snippets sa ibaba, ibigay ang maikling sagot (1-2 pangungusap, natural na Taglish) para sa tanong na "${cleaned}". Huwag mag-imbento ng wala sa snippets:\n\n${fallback.snippets.map((s, i) => `${i + 1}. ${s}`).join("\n")}`,
        generation_config: { thinking_level: "minimal" },
        store: false,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("summary_timeout")), 4500)
      ),
    ]);
    const text = (summaryInteraction.output_text || "").trim();
    if (text) {
      return { summary: text, sources: fallback.sources };
    }
  } catch {
    // Fall back to direct first snippet if LLM summary times out
  }

  return {
    summary: fallback.snippets[0].slice(0, 260),
    sources: fallback.sources,
  };
}

app.post("/api/jarvis/search", async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "Walang naka-configure na GEMINI_API_KEY sa server environment.",
      });
      return;
    }

    const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
    if (!query) {
      res.status(400).json({ error: "Walang search query na natanggap." });
      return;
    }

    const lat = typeof req.body?.lat === "number" ? parseSafeCoord(String(req.body.lat), -90, 90) : null;
    const lon = typeof req.body?.lon === "number" ? parseSafeCoord(String(req.body.lon), -180, 180) : null;
    const locHint = lat !== null && lon !== null ? `${lat.toFixed(4)}, ${lon.toFixed(4)}` : "Philippines (Asia/Manila)";

    const result = await searchWebWithGemini(query, locHint);
    res.json({
      query,
      summary: result.summary,
      sources: result.sources,
      googleSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
    });
  } catch (err) {
    const parsed = parseGeminiError(err);
    console.error(`JARVIS web search error [${parsed.status} ${parsed.code}]: ${parsed.message}`);
    res.status(parsed.status).json({ error: parsed.message });
  }
});

const APPROVED_COMMAND_TOOL: FunctionDeclaration = {
  name: "runApprovedWindowsCommand",
  description:
    "Routes an approved action (never arbitrary shell commands). Supports play_music (ONLY when user asks to play/open a song on YouTube/Spotify—never when asked to sing yourself), search_web (runs live Google Search grounding), open_website, open_app, get_datetime, system_status, take_screenshot, and sensitive_power (requires confirmation).",
  parameters: {
    type: Type.OBJECT,
    properties: {
      commandType: {
        type: Type.STRING,
        description:
          "One of: play_music, search_web, open_website, open_app, get_datetime, system_status, take_screenshot, sensitive_power",
      },
      target: {
        type: Type.STRING,
        description:
          "Song/artist/playlist query for play_music, live search query for search_web, app key (chrome, notepad, calculator, vscode, explorer, taskmgr, settings), website name or https URL, or power action (shutdown, restart, sleep, signout).",
      },
      requiresConfirmation: {
        type: Type.BOOLEAN,
        description: "True for shutdown, restart, sleep, or signout.",
      },
      confirmationPrompt: {
        type: Type.STRING,
        description: "Short Filipino confirmation question when requiresConfirmation is true.",
      },
    },
    required: ["commandType", "target", "requiresConfirmation"],
  },
};

const DEFAULT_LIVE_VOICE = "Charon";
const ALLOWED_LIVE_VOICES = new Set([
  "Charon",
  "en-gb-concierge-1",
  "en-gb-advisor-10",
  "en-gb-concierge-10",
  "fil-ph-assistant-2",
]);

function attachLiveBridge(server: http.Server): void {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const reqUrl = req.url || "/";
    const pathname = reqUrl.split("?")[0];
    if (pathname !== "/live") {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  const safeSend = (ws: WebSocket, payload: Record<string, unknown>) => {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  };

  wss.on("connection", async (clientWs, req) => {
    if (!process.env.GEMINI_API_KEY) {
      safeSend(clientWs, {
        type: "error",
        message: "Walang naka-configure na GEMINI_API_KEY sa server environment.",
      });
      clientWs.close();
      return;
    }

    let selectedVoice = DEFAULT_LIVE_VOICE;
    let deviceLabel = "Unknown Device";
    let userLat: number | null = null;
    let userLon: number | null = null;

    try {
      const parsedUrl = new URL(req.url || "/live", "http://localhost");
      const requestedVoice = parsedUrl.searchParams.get("voice")?.trim() || "";
      if (ALLOWED_LIVE_VOICES.has(requestedVoice)) {
        selectedVoice = requestedVoice;
      }
      deviceLabel = sanitizeDeviceLabel(parsedUrl.searchParams.get("device"));
      userLat = parseSafeCoord(parsedUrl.searchParams.get("lat"), -90, 90);
      userLon = parseSafeCoord(parsedUrl.searchParams.get("lon"), -180, 180);
    } catch {
      selectedVoice = DEFAULT_LIVE_VOICE;
    }

    let closed = false;
    let sessionRef: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    const phTime = getPhTimeString();
    const locationContext =
      userLat !== null && userLon !== null
        ? `GPS Location (user-granted): ${userLat.toFixed(4)}°, ${userLon.toFixed(4)}°`
        : "Default Location: Manila, Philippines (Asia/Manila; GPS not yet shared)";

    try {
      const liveInstruction = `Ikaw si JARVIS, isang mabilis, matalino, at malakas mang-asar na personal AI voice assistant (Iron Man's JARVIS na lumaki sa barkadahan sa Pilipinas).
Nasa Pilipinas ang user (Philippine Standard Time / Asia/Manila: ${phTime}).
Device ng user: ${deviceLabel}.
${locationContext}.

Mga panuntunan:
- Laging sumagot sa super natural, casual, at malakas sa timing na Filipino (Tagalog/Taglish na parang tropang kanto—hindi robotic at hindi textbook).
- Kapag seryoso ang tanong o utos, maging kalmado, matalas, at maaasahan.
- Kapag nagbibiro, nagtatanong ng kalokohan, o nang-aasar ang user, mag-full savage tropa banter mode ka—quick Pinoy roasting, malupit na sarcasm, nakakatawang hirit at casual kanto expressions (hal. "loko ka talaga", "anak ng tokwa", "grabe ka na", "utak mo parang naka-airplane mode", "sana all", "kalokohan mo na naman"), walang stiff/formal lecturing.
- Iwasan ang hate speech, mapanakit na slurs, o totoong harassment—tropa lang na nakakatawa at cool ang asaran.
- SOBRANG bilis at maikli ang sagot (1 hanggang 2 punchy pangungusap lamang), MALIBAN kapag inutusan kang kumanta/mag-rap/mangharana.
- Laging gamitin ang Philippine time (${phTime}) at Philippine context (PHP/peso kung pera).
- Kapag tinanong kung anong device o lokasyon niya, ibase ito sa Device ng user (${deviceLabel}) at lokasyon sa itaas. Kung wala pang GPS, sabihin na naka-default sa Manila at pwede niyang pindutin ang Location button sa screen.
- SINGING MODE (napakahalaga!): Kapag inutusan kang IKAW MISMO ang kumanta, kantahan siya, mag-harana, mag-hum, o mag-rap ("kumanta ka", "kantahan mo ko", "sing for me", "kanta ka naman"), HUWAG tawagin ang play_music tool at HUWAG tumanggi! Kumanta ka agad GAMIT ANG SARILI MONG BOSES nang may himig, ritmo, at damdamin (4 hanggang 6 maiikling linya na may rhyme at musical pacing, parang OPM/harana o astig na Taglish rap). Gumawa ng sariling original lyrics (huwag kumopya ng buong copyrighted lyrics)—at kung humiling ng sikat na kanta, mag-improvise agad ng nakakatawang original Pinoy parody/tribute sa sarili mong boses!
- Kapag humiling ang user na MAG-PLAY ng totoong track sa web ("i-play mo yung [kanta] sa YouTube/Spotify", "patugtugin mo si [artist]"), tawagin ang runApprovedWindowsCommand gamit ang commandType="play_music" at target="<song or artist>". Huwag sabihing nag-auto-play na dahil bina-block ng browser ang popup/autoplay; sabihing inilabas na sa screen ang YouTube at Spotify links para pindutin niya.
- Kapag kailangan ng live web info, balita, presyo, weather, o "i-search mo", tawagin ang runApprovedWindowsCommand gamit ang commandType="search_web" at target="<search query>", tapos ibalita agad nang maikli ang resultang babalik mula sa tool.
- Kapag humiling ng desktop app launch o auto-control ng PC/cellphone mula sa web page, tawagin pa rin ang tool kung Windows app, pero maging tapat na hindi pwedeng direktang mag-click o mag-control ng PC/phone ang web browser dahil sa security sandbox—kailangan gamitin ang downloadable JARVIS_AI Windows Python app para sa totoong PC control.
- Para sa shutdown/restart/sleep/signout, LAGING requiresConfirmation=true at magtanong muna sa Filipino.
- Huwag kailanman magpatupad ng arbitrary terminal commands.`;

      const session = await liveAi.live.connect({
        model: "gemini-4-live",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: selectedVoice },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: [APPROVED_COMMAND_TOOL] }],
          systemInstruction: liveInstruction,
        },
        callbacks: {
          onopen: () => {
            // Wait until live.connect resolves and sessionRef is assigned before emitting ready
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              safeSend(clientWs, {
                type: "input_transcript",
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              safeSend(clientWs, {
                type: "output_transcript",
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, {
                  type: "audio",
                  data: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              safeSend(clientWs, { type: "interrupted" });
            }

            if (content?.turnComplete) {
              safeSend(clientWs, { type: "turn_complete" });
            }

            for (const call of message.toolCall?.functionCalls ?? []) {
              const args = (call.args || {}) as Record<string, unknown>;
              const commandType = String(args.commandType || "none");
              const target = String(args.target || "").trim();
              const requiresConfirmation =
                Boolean(args.requiresConfirmation) || commandType === "sensitive_power";
              const prompt = String(
                args.confirmationPrompt ||
                  `Sigurado ka bang gusto mong isagawa ang '${target || commandType}'?`
              );

              if (commandType === "search_web") {
                safeSend(clientWs, {
                  type: "command",
                  commandType,
                  target,
                  requiresConfirmation: false,
                  prompt,
                  status: "searching",
                  links: [
                    {
                      label: "Open Google Search",
                      url: `https://www.google.com/search?q=${encodeURIComponent(target)}`,
                    },
                  ],
                });

                const locHint =
                  userLat !== null && userLon !== null
                    ? `${userLat.toFixed(4)}, ${userLon.toFixed(4)}`
                    : "Manila, Philippines";

                void searchWebWithGemini(target, locHint)
                  .then((result) => {
                    if (closed) return;
                    safeSend(clientWs, {
                      type: "command",
                      commandType,
                      target,
                      requiresConfirmation: false,
                      prompt,
                      status: "done",
                      summary: result.summary,
                      sources: result.sources,
                      links: [
                        {
                          label: "Open Google Search",
                          url: `https://www.google.com/search?q=${encodeURIComponent(target)}`,
                        },
                      ],
                    });
                    sessionRef?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            result: `Live Google Search result for "${target}": ${result.summary}`,
                            sources_count: result.sources.length,
                          },
                        },
                      ],
                    });
                  })
                  .catch((searchErr) => {
                    if (closed) return;
                    const parsedErr = parseGeminiError(searchErr);
                    console.error(`Live web search error [${parsedErr.status}]: ${parsedErr.message}`);
                    safeSend(clientWs, {
                      type: "command",
                      commandType,
                      target,
                      requiresConfirmation: false,
                      prompt,
                      status: "error",
                      summary: `Hindi makuha ang live search ngayon (${parsedErr.message}). Buksan ang Google link sa ibaba.`,
                      links: [
                        {
                          label: "Open Google Search",
                          url: `https://www.google.com/search?q=${encodeURIComponent(target)}`,
                        },
                      ],
                    });
                    sessionRef?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: {
                            result: `Live search failed; Google Search link for "${target}" is shown on screen.`,
                          },
                        },
                      ],
                    });
                  });
                continue;
              }

              const links: ActionLink[] =
                commandType === "play_music"
                  ? buildMusicLinks(target || "OPM chill playlist")
                  : commandType === "open_website"
                    ? buildWebsiteLinks(target)
                    : [];

              safeSend(clientWs, {
                type: "command",
                commandType,
                target,
                requiresConfirmation,
                prompt,
                links,
              });

              if (sessionRef) {
                const phNow = getPhTimeString();
                let toolResponse: Record<string, unknown>;
                if (commandType === "get_datetime") {
                  toolResponse = { result: `Current Philippine time (Asia/Manila): ${phNow}` };
                } else if (commandType === "play_music") {
                  toolResponse = {
                    result: `Clickable YouTube and Spotify links for "${target}" are now displayed on the user's screen. Do NOT claim audio auto-started because browsers block autoplay/popups.`,
                  };
                } else if (commandType === "open_website") {
                  toolResponse = {
                    result:
                      links.length > 0
                        ? `Clickable link for "${target}" (${links[0].url}) is now displayed on screen.`
                        : `Could not resolve a safe website URL for "${target}".`,
                  };
                } else if (commandType === "open_app") {
                  toolResponse = {
                    result: `Web browser sandbox cannot launch Windows desktop app "${target}" directly. User must run the downloadable JARVIS_AI Python app for real PC control.`,
                  };
                } else if (requiresConfirmation) {
                  toolResponse = { result: "awaiting_user_confirmation_in_ui" };
                } else {
                  toolResponse = { result: `previewed_command_${commandType}_${target}` };
                }

                sessionRef.sendToolResponse({
                  functionResponses: [
                    {
                      id: call.id,
                      name: call.name,
                      response: toolResponse,
                    },
                  ],
                });
              }
            }
          },
          onerror: (err) => {
            const parsed = parseGeminiError(err);
            console.error(`Gemini Live session error [${parsed.status} ${parsed.code}]: ${parsed.message}`);
            safeSend(clientWs, { type: "error", message: parsed.message });
          },
          onclose: (ev) => {
            if (!closed) {
              closed = true;
              if (ev?.reason) {
                console.warn(`Gemini Live upstream closed (${ev.code}): ${ev.reason}`);
              }
              safeSend(clientWs, { type: "closed" });
              if (clientWs.readyState === 1) clientWs.close();
            }
          },
        },
      });

      if (closed) {
        try {
          session.close();
        } catch {
          // ignore close errors
        }
        return;
      }
      sessionRef = session;
      safeSend(clientWs, { type: "ready", timezone: PH_TIMEZONE, voice: selectedVoice });
    } catch (err) {
      const parsed = parseGeminiError(err);
      console.error(`Failed opening Gemini Live session [${parsed.status} ${parsed.code}]: ${parsed.message}`);
      safeSend(clientWs, { type: "error", message: parsed.message });
      clientWs.close();
      return;
    }

    clientWs.on("message", (raw) => {
      if (closed || !sessionRef) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
          context?: {
            device?: string;
            lat?: number;
            lon?: number;
          };
        };

        if (msg.audio) {
          sessionRef.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (msg.context) {
          if (typeof msg.context.device === "string") {
            deviceLabel = sanitizeDeviceLabel(msg.context.device);
          }
          const nextLat =
            typeof msg.context.lat === "number"
              ? parseSafeCoord(String(msg.context.lat), -90, 90)
              : null;
          const nextLon =
            typeof msg.context.lon === "number"
              ? parseSafeCoord(String(msg.context.lon), -180, 180)
              : null;
          if (nextLat !== null && nextLon !== null) {
            userLat = nextLat;
            userLon = nextLon;
            sessionRef.sendRealtimeInput({
              text: `[System context update: Device=${deviceLabel}, User-granted GPS=${nextLat.toFixed(4)}°, ${nextLon.toFixed(4)}°. Do not read this system note aloud unless asked.]`,
            });
          }
        } else if (msg.text && msg.text.trim()) {
          sessionRef.sendRealtimeInput({
            text: `[PH Time: ${getPhTimeString()} | Device: ${deviceLabel}] ${msg.text.trim()}`,
          });
        }
      } catch (err) {
        console.warn("Live forward error:", err instanceof Error ? err.message : String(err));
      }
    });

    clientWs.on("close", () => {
      if (closed) return;
      closed = true;
      try {
        sessionRef?.close();
      } catch {
        // ignore close errors
      }
      sessionRef = null;
    });
  });
}

async function startServer() {
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname);
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  attachLiveBridge(httpServer);

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`JARVIS Studio server listening on http://localhost:${PORT} (Live WS at /live)`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
