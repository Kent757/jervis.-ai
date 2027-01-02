import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { JarvisArcIcon } from "./components/JarvisIcons";
import { LiveConsoleView } from "./components/LiveConsoleView";
import { OfflineIndicator, PWAInstallButton } from "./components/PWAInstallButton";
import { PythonFilesView } from "./components/PythonFilesView";
import { SetupGuideView } from "./components/SetupGuideView";
import { TestChecklistView } from "./components/TestChecklistView";
import {
  downloadJarvisZip,
  JARVIS_FILES,
  type ProjectFile,
} from "./data/jarvisProject";

type ActiveTab = "console" | "files" | "setup" | "checklist";

const CUSTOM_FILES_STORAGE_KEY = "jarvis_custom_files_v1";

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: "console", label: "Live Console" },
  { id: "files", label: "Python Files" },
  { id: "setup", label: "Setup Guide" },
  { id: "checklist", label: "Test Checklist" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("console");
  const [isDownloading, setIsDownloading] = useState(false);

  const [customOverrides, setCustomOverrides] = useState<Record<string, ProjectFile>>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_FILES_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as Record<string, ProjectFile>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_FILES_STORAGE_KEY, JSON.stringify(customOverrides));
    } catch {
      // ignore quota errors
    }
  }, [customOverrides]);

  const mergedFiles: ProjectFile[] = [
    ...JARVIS_FILES.map((file) => customOverrides[file.path] || file),
    ...Object.values(customOverrides).filter(
      (custom) => !JARVIS_FILES.some((base) => base.path === custom.path)
    ),
  ];

  const handleUpsertFile = (file: ProjectFile) => {
    setCustomOverrides((prev) => ({
      ...prev,
      [file.path]: file,
    }));
  };

  const handleResetFile = (path: string) => {
    setCustomOverrides((prev) => {
      const next = { ...prev };
      delete next[path];
      return next;
    });
  };

  const handleResetAllFiles = () => {
    setCustomOverrides({});
  };

  const handleDownloadZip = async () => {
    setIsDownloading(true);
    try {
      await downloadJarvisZip(mergedFiles);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#03070E] text-[#E6F1FF]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#112036] bg-[#03070E]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single brand control with arc reticle mark */}
          <button
            type="button"
            onClick={() => setActiveTab("console")}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-display text-base font-semibold tracking-[0.14em] text-[#E6F1FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
          >
            <JarvisArcIcon className="h-5 w-5 text-cyan-400" />
            <span>JARVIS Studio</span>
          </button>

          {/* Zone 2: 4 clean single-line navigation links */}
          <nav
            className="hidden items-center gap-7 md:flex"
            aria-label="Primary navigation"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`shrink-0 whitespace-nowrap border-b-2 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                    active
                      ? "border-cyan-400 text-cyan-300"
                      : "border-transparent text-[#8AA4C8] hover:text-[#E6F1FF]"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Install App (when available) + primary action */}
          <div className="flex shrink-0 items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => void handleDownloadZip()}
              disabled={isDownloading}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-[#04101A] transition-colors hover:bg-cyan-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              {isDownloading ? "Preparing..." : "Download ZIP"}
            </button>
          </div>
        </div>

        {/* Compact mobile tab navigation */}
        <nav
          className="flex items-center gap-1 overflow-x-auto border-t border-[#14233C] px-4 py-2 md:hidden"
          aria-label="Mobile navigation"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#112647] text-cyan-300"
                    : "text-[#8AA4C8] hover:text-[#E6F1FF]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1">
        {activeTab === "console" && <LiveConsoleView />}
        {activeTab === "files" && (
          <PythonFilesView
            files={mergedFiles}
            customPaths={Object.keys(customOverrides)}
            onUpsertFile={handleUpsertFile}
            onResetFile={handleResetFile}
            onResetAllFiles={handleResetAllFiles}
          />
        )}
        {activeTab === "setup" && <SetupGuideView />}
        {activeTab === "checklist" && <TestChecklistView />}
      </main>

      <footer className="border-t border-[#112036] bg-[#03070E] py-5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#6F8BB5] sm:px-6 lg:px-8">
          <span>JARVIS Studio — Windows 10/11 Python AI Assistant Blueprint</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActiveTab("files")}
              className="whitespace-nowrap transition-colors hover:text-cyan-300"
            >
              Browse Python Modules
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("setup")}
              className="whitespace-nowrap transition-colors hover:text-cyan-300"
            >
              Windows Setup
            </button>
          </div>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
