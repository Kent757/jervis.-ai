import { useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  Plus,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import {
  auditCodeStatic,
  detectLanguage,
  downloadJarvisZip,
  downloadSingleFile,
  JARVIS_FILES,
  redactHardcodedSecrets,
  type ProjectFile,
  type StaticFinding,
} from "../data/jarvisProject";
import {
  ANDROID_PROJECT_FILES,
  downloadAndroidSingleFile,
  downloadAndroidZip,
} from "../data/androidProjectFiles";

interface PythonFilesViewProps {
  files: ProjectFile[];
  customPaths: string[];
  onUpsertFile: (file: ProjectFile) => void;
  onResetFile: (path: string) => void;
  onResetAllFiles: () => void;
}

interface AuditResult {
  summary: string;
  issues: Array<{
    severity: "high" | "medium" | "low";
    line_hint: string;
    title: string;
    fix: string;
  }>;
  suggested_test_command: string;
}

function renderHighlightedLine(line: string, language: ProjectFile["language"]) {
  if (language !== "python" && language !== "ini") {
    return <span className="text-[#CBDBF0]">{line || " "}</span>;
  }

  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) {
    return <span className="text-[#5C7AA3]">{line}</span>;
  }

  if (language === "ini") {
    const eqIdx = line.indexOf("=");
    if (eqIdx > 0) {
      return (
        <>
          <span className="text-cyan-300">{line.slice(0, eqIdx)}</span>
          <span className="text-[#7C99C4]">=</span>
          <span className="text-emerald-300">{line.slice(eqIdx + 1)}</span>
        </>
      );
    }
    return <span className="text-[#CBDBF0]">{line || " "}</span>;
  }

  const keywordMatch = line.match(
    /^(\s*)(def |class |from |import |return |if |elif |else:|try:|except |finally:|with |for |while |async |await |raise )(.*)$/
  );
  if (keywordMatch) {
    return (
      <>
        <span>{keywordMatch[1]}</span>
        <span className="text-sky-400">{keywordMatch[2]}</span>
        <span className="text-[#DCEBFF]">{keywordMatch[3]}</span>
      </>
    );
  }

  if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
    return <span className="text-[#7BB8A8]">{line}</span>;
  }

  return <span className="text-[#DCEBFF]">{line || " "}</span>;
}

export function PythonFilesView({
  files,
  customPaths,
  onUpsertFile,
  onResetFile,
  onResetAllFiles,
}: PythonFilesViewProps) {
  const [targetMode, setTargetMode] = useState<"python" | "android">("python");
  const [selectedPath, setSelectedPath] = useState(files[1]?.path || files[0]?.path || "");
  const [selectedAndroidPath, setSelectedAndroidPath] = useState(
    ANDROID_PROJECT_FILES[1]?.path || ANDROID_PROJECT_FILES[0]?.path || ""
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  // Import / Paste modal state
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteName, setPasteName] = useState("brain.py");
  const [pasteContent, setPasteContent] = useState("");
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Code review audit state
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditByPath, setAuditByPath] = useState<Record<string, AuditResult>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeFile = files.find((f) => f.path === selectedPath) || files[0];
  const isCustomActive = customPaths.includes(activeFile.path);
  const isOverrideOfBase = JARVIS_FILES.some((b) => b.path === activeFile.path);
  const lines = activeFile.content.split("\n");
  const staticFindings: StaticFinding[] = auditCodeStatic(activeFile.content);
  const activeAudit = auditByPath[activeFile.path];
  const hasSecretFinding = staticFindings.some((f) => f.title.toLowerCase().includes("api key"));

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    } catch {
      // Clipboard blocked in some embedded contexts
    }
  };

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      if (targetMode === "android") {
        await downloadAndroidZip();
      } else {
        await downloadJarvisZip(files);
      }
    } finally {
      setDownloadingZip(false);
    }
  };

  const upsertCustomSource = (rawName: string, content: string) => {
    const cleanName = rawName.trim().replace(/^JARVIS_AI[\\/]/i, "").replace(/\\/g, "/");
    if (!cleanName) return null;
    const path = `JARVIS_AI/${cleanName}`;
    const existingBase = JARVIS_FILES.find((f) => f.path === path);

    const updated: ProjectFile = {
      path,
      name: cleanName,
      language: detectLanguage(cleanName),
      step: existingBase?.step || 7,
      role: existingBase ? `${existingBase.role} (Custom)` : "Custom Module",
      testCommand:
        existingBase?.testCommand ||
        (cleanName.endsWith(".py") ? `python ${cleanName}` : `type ${cleanName}`),
      description:
        existingBase?.description || "Custom file imported into your JARVIS_AI workspace.",
      content,
    };

    onUpsertFile(updated);
    setSelectedPath(path);
    return path;
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files || []);
    if (!picked.length) return;

    let lastImported = "";
    for (const file of picked) {
      const text = await file.text();
      const path = upsertCustomSource(file.name, text);
      if (path) lastImported = path;
    }

    if (lastImported) {
      setStatusNotice(
        `Na-import na ang ${picked.length} ${picked.length === 1 ? "file" : "files"} sa workspace. Kasama na ito sa Download ZIP.`
      );
      setAuditError(null);
    }
    event.target.value = "";
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteName.trim() || !pasteContent.trim()) return;
    upsertCustomSource(pasteName, pasteContent);
    setStatusNotice(`Na-save na ang "${pasteName.trim()}" sa iyong JARVIS_AI project.`);
    setPasteOpen(false);
    setPasteContent("");
  };

  const handleRedactKeys = () => {
    const { text, count } = redactHardcodedSecrets(activeFile.content);
    if (count > 0) {
      upsertCustomSource(activeFile.name, text);
      setStatusNotice(
        `Napalitan na ng os.getenv("GEMINI_API_KEY", "") ang ${count} hardcoded key ${count === 1 ? "match" : "matches"}.`
      );
    }
  };

  const handleRunAudit = async () => {
    setAuditing(true);
    setAuditError(null);
    try {
      const res = await fetch("/api/jarvis/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: activeFile.name,
          code: activeFile.content,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Hindi masuri ang file sa ngayon.");
      }
      setAuditByPath((prev) => ({
        ...prev,
        [activeFile.path]: data as AuditResult,
      }));
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "May error sa pagsusuri ng code.");
    } finally {
      setAuditing(false);
    }
  };

  const activeAndroidFile =
    ANDROID_PROJECT_FILES.find((f) => f.path === selectedAndroidPath) || ANDROID_PROJECT_FILES[0];

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6F1FF]">
            {targetMode === "android"
              ? "JARVIS_Android (Screen-Off Voice)"
              : "JARVIS_AI Python Project"}
          </h1>
          <p className="mt-1 text-sm text-[#8AA4C8]">
            {targetMode === "android"
              ? "Native Kotlin foreground microphone service so JARVIS keeps listening even when your phone screen locks."
              : "Inspect default modules or upload/paste your own Python files to audit, merge, and export as a complete ZIP."}
          </p>
          <div className="mt-3 inline-flex rounded-lg border border-[#192948] bg-[#070E1A] p-1">
            <button
              type="button"
              onClick={() => setTargetMode("python")}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                targetMode === "python"
                  ? "bg-[#112647] text-cyan-200"
                  : "text-[#8AA4C8] hover:text-[#E6F1FF]"
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Windows Python
            </button>
            <button
              type="button"
              onClick={() => setTargetMode("android")}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${
                targetMode === "android"
                  ? "bg-[#112647] text-cyan-200"
                  : "text-[#8AA4C8] hover:text-[#E6F1FF]"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Android (Screen-Off)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {targetMode === "python" && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".py,.txt,.md,.env,.example,.ini,.json,.gitignore"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3.5 py-2 text-xs font-medium text-[#E6F1FF] transition-colors hover:border-cyan-500/60"
              >
                <Upload className="h-3.5 w-3.5 text-cyan-400" />
                Upload Files
              </button>

              <button
                type="button"
                onClick={() => {
                  setPasteName(activeFile.name);
                  setPasteOpen(true);
                }}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3.5 py-2 text-xs font-medium text-[#E6F1FF] transition-colors hover:border-cyan-500/60"
              >
                <Plus className="h-3.5 w-3.5 text-cyan-400" />
                Paste Code
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void handleDownloadZip()}
            disabled={downloadingZip}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-[#04101A] transition-colors hover:bg-cyan-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {downloadingZip
              ? "Packaging..."
              : targetMode === "android"
                ? "Download JARVIS_Android.zip"
                : "Download JARVIS_AI.zip"}
          </button>
        </div>
      </div>

      {targetMode === "android" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <aside className="rounded-2xl border border-[#192948] bg-[#0A1222] p-4 lg:col-span-3">
            <div className="mb-3 flex items-center gap-2 px-2 text-xs font-semibold text-[#9DB7DA]">
              <FolderOpen className="h-4 w-4 text-cyan-400" />
              JARVIS_Android/
            </div>
            <nav className="space-y-1" aria-label="Android project files">
              {ANDROID_PROJECT_FILES.map((file) => {
                const active = file.path === activeAndroidFile.path;
                return (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => setSelectedAndroidPath(file.path)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                      active
                        ? "bg-[#112647] text-cyan-200"
                        : "text-[#9DB7DA] hover:bg-[#111C33] hover:text-[#E6F1FF]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FileCode2
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active ? "text-cyan-400" : "text-[#6380A8]"
                        }`}
                      />
                      <span className="truncate font-mono text-xs">{file.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] uppercase text-[#6380A8]">
                      {file.language === "kotlin" ? "KT" : file.language}
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>

          <section className="flex min-w-0 flex-col rounded-2xl border border-[#192948] bg-[#0A1222] lg:col-span-9">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#192948] px-6 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#8AA4C8]">
                  <span className="font-mono text-sm font-medium text-[#E6F1FF]">
                    {activeAndroidFile.path}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeAndroidFile.role}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {activeAndroidFile.content.split("\n").length} lines
                  </span>
                </div>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#8AA4C8]">
                  {activeAndroidFile.description}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyText("android-file", activeAndroidFile.content)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-1.5 text-xs font-medium text-[#CBDBF0] transition-colors hover:border-cyan-500/60"
                >
                  {copiedKey === "android-file" ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === "android-file" ? "Copied" : "Copy"}
                </button>
                <button
                  type="button"
                  onClick={() => downloadAndroidSingleFile(activeAndroidFile)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-1.5 text-xs font-medium text-[#CBDBF0] transition-colors hover:border-cyan-500/60"
                >
                  <Download className="h-3.5 w-3.5" />
                  Save File
                </button>
              </div>
            </div>

            <div className="max-h-[580px] overflow-auto bg-[#05080F] p-5">
              <pre className="font-mono text-[12.5px] leading-6">
                {activeAndroidFile.content.split("\n").map((line, index) => (
                  <div key={index} className="flex">
                    <span className="mr-5 w-8 shrink-0 select-none text-right tabular-nums text-[#3E5679]">
                      {index + 1}
                    </span>
                    <code className="whitespace-pre text-[#DCEBFF]">{line || " "}</code>
                  </div>
                ))}
              </pre>
            </div>
          </section>
        </div>
      )}

      {targetMode === "python" && (
        <>

      {statusNotice && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-cyan-500/35 bg-[#081A2C] px-4 py-2.5 text-xs text-cyan-200">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-cyan-400 hover:text-cyan-200"
            aria-label="Dismiss notice"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* File Explorer Sidebar */}
        <aside className="rounded-2xl border border-[#192948] bg-[#0A1222] p-4 lg:col-span-3">
          <div className="mb-3 flex items-center justify-between gap-2 px-2">
            <span className="flex items-center gap-2 text-xs font-semibold text-[#9DB7DA]">
              <FolderOpen className="h-4 w-4 text-cyan-400" />
              JARVIS_AI/
            </span>
            {customPaths.length > 0 && (
              <button
                type="button"
                onClick={onResetAllFiles}
                className="text-[11px] font-medium text-[#7C99C4] transition-colors hover:text-cyan-300"
              >
                Reset all
              </button>
            )}
          </div>

          <nav className="space-y-1" aria-label="Python project files">
            {files.map((file) => {
              const active = file.path === activeFile.path;
              const modified = customPaths.includes(file.path);
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => {
                    setSelectedPath(file.path);
                    setAuditError(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                    active
                      ? "bg-[#112647] text-cyan-200"
                      : "text-[#9DB7DA] hover:bg-[#111C33] hover:text-[#E6F1FF]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <FileCode2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active ? "text-cyan-400" : "text-[#6380A8]"
                      }`}
                    />
                    <span className="truncate font-mono text-xs">{file.name}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#6380A8]">
                    {modified ? "Custom" : `S${file.step}`}
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Code Viewer & Audit Pane */}
        <section className="flex min-w-0 flex-col rounded-2xl border border-[#192948] bg-[#0A1222] lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#192948] px-6 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#8AA4C8]">
                <span className="font-mono text-sm font-medium text-[#E6F1FF]">
                  {activeFile.path}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeFile.role}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{lines.length} lines</span>
              </div>
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#8AA4C8]">
                {activeFile.description}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {isCustomActive && (
                <button
                  type="button"
                  onClick={() => {
                    onResetFile(activeFile.path);
                    setStatusNotice(
                      isOverrideOfBase
                        ? `Ibinalik sa default ang ${activeFile.name}.`
                        : `Tinanggal ang custom file na ${activeFile.name}.`
                    );
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-1.5 text-xs font-medium text-[#CBDBF0] transition-colors hover:border-amber-500/60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {isOverrideOfBase ? "Restore Default" : "Remove"}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleRunAudit()}
                disabled={auditing}
                className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-cyan-500/45 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 disabled:opacity-60"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {auditing ? "Reviewing..." : "Review Code"}
              </button>

              <button
                type="button"
                onClick={() => void copyText("file", activeFile.content)}
                className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-1.5 text-xs font-medium text-[#CBDBF0] transition-colors hover:border-cyan-500/60"
              >
                {copiedKey === "file" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === "file" ? "Copied" : "Copy"}
              </button>

              <button
                type="button"
                onClick={() => downloadSingleFile(activeFile)}
                className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-1.5 text-xs font-medium text-[#CBDBF0] transition-colors hover:border-cyan-500/60"
              >
                <Download className="h-3.5 w-3.5" />
                Save File
              </button>
            </div>
          </div>

          {/* Instant Static Security / Hygiene Warnings */}
          {staticFindings.length > 0 && (
            <div className="border-b border-amber-500/30 bg-[#191309] px-6 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    {staticFindings.length} quick security/compatibility check
                    {staticFindings.length === 1 ? "" : "s"} flagged in {activeFile.name}
                  </span>
                </div>
                {hasSecretFinding && (
                  <button
                    type="button"
                    onClick={handleRedactKeys}
                    className="whitespace-nowrap rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-[#0B0904] hover:bg-amber-400"
                  >
                    Replace Key with .env
                  </button>
                )}
              </div>
              <ul className="mt-2 space-y-1 text-xs text-amber-100/85">
                {staticFindings.slice(0, 4).map((f, idx) => (
                  <li key={idx}>
                    <span className="font-mono text-amber-300">{f.lineHint}</span> — {f.title}.{" "}
                    <span className="text-amber-100/70">{f.fix}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* On-Demand Code Audit Panel */}
          {auditError && (
            <div className="border-b border-red-500/30 bg-red-950/30 px-6 py-3 text-xs text-red-200">
              {auditError}
            </div>
          )}

          {activeAudit && (
            <div className="border-b border-[#192948] bg-[#081224] px-6 py-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-xs font-semibold text-cyan-300">
                    Code Review Summary — {activeFile.name}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#DCEBFF]">
                    {activeAudit.summary}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAuditByPath((prev) => {
                      const next = { ...prev };
                      delete next[activeFile.path];
                      return next;
                    })
                  }
                  className="text-xs text-[#7C99C4] hover:text-[#E6F1FF]"
                  aria-label="Close review panel"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {activeAudit.issues.length > 0 ? (
                <div className="mt-3 space-y-2">
                  {activeAudit.issues.map((issue, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-[#192948] bg-[#05080F] px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={
                            issue.severity === "high"
                              ? "font-semibold text-red-300"
                              : issue.severity === "medium"
                                ? "font-semibold text-amber-300"
                                : "font-semibold text-sky-300"
                          }
                        >
                          {issue.severity.toUpperCase()}
                        </span>
                        <span aria-hidden="true" className="text-[#4F6B94]">
                          ·
                        </span>
                        <span className="font-mono text-[#8AA4C8]">{issue.line_hint}</span>
                        <span aria-hidden="true" className="text-[#4F6B94]">
                          ·
                        </span>
                        <span className="font-medium text-[#E6F1FF]">{issue.title}</span>
                      </div>
                      <p className="mt-1 text-[#9DB7DA]">{issue.fix}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs text-emerald-300">
                  Walang nakitang critical issue sa file na ito.
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-3 border-b border-[#192948] bg-[#070C16] px-6 py-2.5">
            <div className="flex min-w-0 items-center gap-2 font-mono text-xs text-cyan-300">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
              <span className="truncate">
                {activeAudit?.suggested_test_command || activeFile.testCommand}
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                void copyText("cmd", activeAudit?.suggested_test_command || activeFile.testCommand)
              }
              className="shrink-0 whitespace-nowrap text-xs font-medium text-[#8AA4C8] transition-colors hover:text-cyan-300"
            >
              {copiedKey === "cmd" ? "Copied command" : "Copy test command"}
            </button>
          </div>

          <div className="max-h-[560px] overflow-auto bg-[#05080F] p-5">
            <pre className="font-mono text-[12.5px] leading-6">
              {lines.map((line, index) => (
                <div key={index} className="flex">
                  <span className="mr-5 w-8 shrink-0 select-none text-right tabular-nums text-[#3E5679]">
                    {index + 1}
                  </span>
                  <code className="whitespace-pre">
                    {renderHighlightedLine(line, activeFile.language)}
                  </code>
                </div>
              ))}
            </pre>
          </div>
        </section>
      </div>

      {/* Paste Custom Code Modal */}
      {pasteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Paste custom Python code"
        >
          <form
            onSubmit={handlePasteSubmit}
            className="flex w-full max-w-2xl flex-col rounded-2xl border border-[#192948] bg-[#0A1222] p-6"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[#E6F1FF]">
                Import or Replace Module Code
              </h2>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="rounded-md p-1 text-[#8AA4C8] hover:text-[#E6F1FF]"
                aria-label="Close dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <label className="text-xs font-medium text-[#9DB7DA]" htmlFor="custom-file-name">
              Filename inside JARVIS_AI/
            </label>
            <input
              id="custom-file-name"
              type="text"
              value={pasteName}
              onChange={(e) => setPasteName(e.target.value)}
              placeholder="e.g. brain.py or custom_tools.py"
              className="mt-1.5 min-h-[40px] rounded-lg border border-[#192948] bg-[#05080F] px-3.5 font-mono text-xs text-[#E6F1FF] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/30"
            />

            <label className="mt-4 text-xs font-medium text-[#9DB7DA]" htmlFor="custom-file-code">
              Source Code
            </label>
            <textarea
              id="custom-file-code"
              rows={12}
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder="I-paste dito ang buong Python code mo..."
              className="mt-1.5 w-full rounded-lg border border-[#192948] bg-[#05080F] p-3.5 font-mono text-xs leading-relaxed text-[#E6F1FF] focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/30"
            />

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="min-h-[40px] rounded-lg border border-[#192948] bg-[#111C33] px-4 text-xs font-medium text-[#CBDBF0] hover:bg-[#192948]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!pasteName.trim() || !pasteContent.trim()}
                className="min-h-[40px] rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-[#04101A] hover:bg-cyan-400 disabled:opacity-50"
              >
                Save to Workspace
              </button>
            </div>
          </form>
        </div>
      )}
        </>
      )}
    </div>
  );
}
