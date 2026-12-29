import JSZip from "jszip";
import { PYTHON_CORE_FILES, type ProjectFile } from "./pythonCoreFiles";
import { PYTHON_UI_AND_META_FILES } from "./pythonUiAndMetaFiles";

export type { ProjectFile };

export const JARVIS_FILES: ProjectFile[] = [
  ...PYTHON_CORE_FILES.slice(0, 2), // config.py, brain.py
  PYTHON_UI_AND_META_FILES.find((f) => f.name === "test_brain.py")!,
  ...PYTHON_CORE_FILES.slice(2), // voice.py, wake_word.py, commands.py
  PYTHON_UI_AND_META_FILES.find((f) => f.name === "interface.py")!,
  PYTHON_UI_AND_META_FILES.find((f) => f.name === "main.py")!,
  PYTHON_UI_AND_META_FILES.find((f) => f.name === "requirements.txt")!,
  PYTHON_UI_AND_META_FILES.find((f) => f.name === ".env.example")!,
  PYTHON_UI_AND_META_FILES.find((f) => f.name === ".gitignore")!,
  PYTHON_UI_AND_META_FILES.find((f) => f.name === "assets/README.md")!,
].filter(Boolean);

export interface BuildStepItem {
  id: string;
  stepNumber: number;
  title: string;
  modules: string[];
  command: string;
  verification: string;
  expectedOutput: string;
}

export const BUILD_STEPS: BuildStepItem[] = [
  {
    id: "step-1",
    stepNumber: 1,
    title: "Project structure & Python dependencies",
    modules: ["config.py", "requirements.txt", ".env.example", ".gitignore", "assets/README.md"],
    command: "python -m venv .venv && .venv\\Scripts\\activate && pip install -r requirements.txt",
    verification: "Verify virtual environment packages and safe config loader without printing secrets.",
    expectedOutput: "config.load_config().summary() prints model, language fil-PH, and voice fil-PH-AngeloNeural.",
  },
  {
    id: "step-2",
    stepNumber: 2,
    title: "Google Gemini AI brain & session memory",
    modules: ["brain.py", "test_brain.py"],
    command: "python test_brain.py",
    verification: "Confirms Filipino persona, multi-turn name recall, app-launch intent JSON, and confirmation flag on shutdown.",
    expectedOutput: "All 4 checks print calm Filipino replies with accurate command_type classifications.",
  },
  {
    id: "step-3",
    stepNumber: 3,
    title: "Speech recognition & wake-word activation",
    modules: ["voice.py", "wake_word.py"],
    command: "python -m wake_word",
    verification: "Test microphone capture and 'Hey Jarvis' wake phrase detection (Porcupine or SpeechRecognition fallback).",
    expectedOutput: "Saying 'Hey Jarvis' triggers handle_wake() cleanly without microphone lock errors.",
  },
  {
    id: "step-4",
    stepNumber: 4,
    title: "Deep male Filipino text-to-speech",
    modules: ["voice.py"],
    command: "python -m voice",
    verification: "Plays a natural Filipino greeting using edge-tts fil-PH-AngeloNeural (-4% rate, -8Hz pitch) with pyttsx3 fallback.",
    expectedOutput: "Clear deep male Filipino voice plays through speakers, then listens for a 6-second reply.",
  },
  {
    id: "step-5",
    stepNumber: 5,
    title: "Safe allowlist Windows computer control",
    modules: ["commands.py"],
    command: "python -m commands",
    verification: "Checks Filipino date/time readout, psutil CPU/RAM/battery summary, and verifies shutdown demands confirmation.",
    expectedOutput: "Prints current Filipino date/time and live Windows hardware utilization percentages.",
  },
  {
    id: "step-6",
    stepNumber: 6,
    title: "Futuristic CustomTkinter desktop GUI",
    modules: ["interface.py"],
    command: "python main.py",
    verification: "Launches dark navy/cyan interface with rotating circular AI core, waveform, history panel, and modal confirm dialog.",
    expectedOutput: "Smooth 30fps core animation and responsive layout across 980x620 through 1440px screens.",
  },
  {
    id: "step-7",
    stepNumber: 7,
    title: "End-to-end integration & CLI regression test",
    modules: ["main.py"],
    command: "python main.py --cli",
    verification: "Validates continuous session flow, command routing, memory reset, and graceful exit in both CLI and GUI modes.",
    expectedOutput: "Multi-turn Tagalog commands execute cleanly with zero unhandled thread exceptions.",
  },
];

export interface StaticFinding {
  severity: "high" | "medium" | "low";
  lineHint: string;
  title: string;
  fix: string;
}

export function detectLanguage(fileName: string): ProjectFile["language"] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".py")) return "python";
  if (lower.endsWith(".env") || lower.endsWith(".env.example") || lower.endsWith(".ini")) return "ini";
  if (lower.endsWith(".md")) return "markdown";
  return "text";
}

export function auditCodeStatic(content: string): StaticFinding[] {
  const findings: StaticFinding[] = [];
  const lines = content.split("\n");

  lines.forEach((line, idx) => {
    const lineNum = `Line ${idx + 1}`;
    const trimmed = line.trim();
    if (trimmed.startsWith("#")) return;

    if (/AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,}/.test(line)) {
      findings.push({
        severity: "high",
        lineHint: lineNum,
        title: "Possible hardcoded API key detected",
        fix: "Move the key into your local .env file and load it with os.getenv().",
      });
    }
    if (/import\s+google\.generativeai|from\s+google\s+import\s+generativeai/.test(line)) {
      findings.push({
        severity: "medium",
        lineHint: lineNum,
        title: "Legacy google-generativeai import",
        fix: "Use the official google-genai SDK: from google import genai.",
      });
    }
    if (/shell\s*=\s*True|os\.system\s*\(/.test(line)) {
      findings.push({
        severity: "high",
        lineHint: lineNum,
        title: "Unsafe shell execution call",
        fix: "Replace with an allowlisted subprocess.Popen([...], shell=False) call.",
      });
    }
    if (/\beval\s*\(|\bexec\s*\(/.test(line)) {
      findings.push({
        severity: "high",
        lineHint: lineNum,
        title: "Dynamic eval/exec execution risk",
        fix: "Avoid executing dynamic strings; route commands through explicit functions.",
      });
    }
  });

  return findings;
}

export function redactHardcodedSecrets(content: string): { text: string; count: number } {
  let count = 0;
  const text = content.replace(
    /(["'])(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,})\1/g,
    () => {
      count += 1;
      return `os.getenv("GEMINI_API_KEY", "")`;
    }
  );
  return { text, count };
}

export async function downloadJarvisZip(files: ProjectFile[] = JARVIS_FILES): Promise<void> {
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.path, file.content);
  }
  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "JARVIS_AI.zip";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadSingleFile(file: ProjectFile): void {
  const blob = new Blob([file.content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name.includes("/") ? file.name.split("/").pop() || file.name : file.name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
