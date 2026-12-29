import { useEffect, useState } from "react";
import { Check, RotateCcw, Terminal } from "lucide-react";
import { BUILD_STEPS } from "../data/jarvisProject";

const STORAGE_KEY = "jarvis_build_checklist_v1";

export function TestChecklistView() {
  const [completed, setCompleted] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(completed));
    } catch {
      // ignore storage quota errors
    }
  }, [completed]);

  const toggleStep = (id: string) => {
    setCompleted((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const progress = Math.round((completed.length / BUILD_STEPS.length) * 100);

  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-[#192948] pb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#E6F1FF]">
            Module Test Checklist
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#8AA4C8]">
            Verify each stage of your Windows desktop build in order before running the integrated GUI. Progress saves locally in your browser.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="font-mono text-2xl font-semibold tabular-nums text-cyan-300">
              {completed.length}/{BUILD_STEPS.length}
            </div>
            <div className="text-xs text-[#7C99C4]">steps verified · {progress}%</div>
          </div>
          {completed.length > 0 && (
            <button
              type="button"
              onClick={() => setCompleted([])}
              className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#192948] bg-[#111C33] px-3 py-1.5 text-xs font-medium text-[#CBDBF0] transition-colors hover:border-cyan-500/60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
      </header>

      <div className="mb-8 h-2 w-full overflow-hidden rounded-full bg-[#111C33]">
        <div
          className="h-full bg-cyan-400 transition-transform duration-300 ease-out"
          style={{
            transform: `scaleX(${progress / 100})`,
            transformOrigin: "left",
          }}
        />
      </div>

      <div className="space-y-4">
        {BUILD_STEPS.map((step) => {
          const isDone = completed.includes(step.id);
          return (
            <article
              key={step.id}
              className={`rounded-2xl border p-5 transition-colors ${
                isDone
                  ? "border-cyan-500/45 bg-[#0A1829]"
                  : "border-[#192948] bg-[#0A1222]"
              }`}
            >
              <div className="flex items-start gap-4">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isDone}
                  aria-label={`Mark step ${step.stepNumber} as verified`}
                  onClick={() => toggleStep(step.id)}
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                    isDone
                      ? "border-cyan-400 bg-cyan-500 text-[#04101A]"
                      : "border-[#2A426A] bg-[#05080F] text-transparent hover:border-cyan-400"
                  }`}
                >
                  <Check className="h-4 w-4" strokeWidth={3} />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2
                      className={`text-base font-semibold ${
                        isDone ? "text-cyan-200" : "text-[#E6F1FF]"
                      }`}
                    >
                      0{step.stepNumber}. {step.title}
                    </h2>
                    <span className="font-mono text-xs text-[#7C99C4]">
                      {step.modules.join(" · ")}
                    </span>
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-[#9DB7DA]">
                    {step.verification}
                  </p>

                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#192948] bg-[#05080F] px-3.5 py-2.5 font-mono text-xs text-cyan-300">
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <code className="overflow-x-auto whitespace-nowrap">{step.command}</code>
                  </div>

                  <p className="mt-2.5 text-xs text-[#7C99C4]">
                    <span className="font-medium text-[#A9C2E3]">Expected:</span>{" "}
                    {step.expectedOutput}
                  </p>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
