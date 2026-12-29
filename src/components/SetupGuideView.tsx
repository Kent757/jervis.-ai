import { useState } from "react";
import { Check, Copy, ExternalLink, Terminal } from "lucide-react";

interface CodeBlockProps {
  id: string;
  label: string;
  code: string;
  copiedId: string | null;
  onCopy: (id: string, value: string) => void;
}

function CommandBlock({ id, label, code, copiedId, onCopy }: CodeBlockProps) {
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-[#192948] bg-[#05080F]">
      <div className="flex items-center justify-between border-b border-[#192948] bg-[#080F1D] px-4 py-2">
        <span className="flex items-center gap-2 text-xs text-[#8AA4C8]">
          <Terminal className="h-3.5 w-3.5 text-cyan-400" />
          {label}
        </span>
        <button
          type="button"
          onClick={() => onCopy(id, code)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9DB7DA] transition-colors hover:text-cyan-300"
        >
          {copiedId === id ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 py-3.5 font-mono text-xs leading-6 text-[#DCEBFF]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function SetupGuideView() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in some embedded contexts
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 py-8 sm:px-6 lg:px-8">
      <header className="mb-10 border-b border-[#192948] pb-6">
        <h1 className="text-3xl font-semibold tracking-tight text-[#E6F1FF]">
          Windows 10/11 Setup Guide
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#8AA4C8]">
          Follow these steps after downloading and extracting <code className="text-cyan-300">JARVIS_AI.zip</code> to install dependencies, configure your local <code className="text-cyan-300">.env</code> file, and test each module before launching the desktop GUI.
        </p>
      </header>

      <div className="space-y-10">
        <section className="rounded-2xl border border-[#192948] bg-[#0A1222] p-6">
          <h2 className="text-lg font-semibold text-[#E6F1FF]">
            01. Create Virtual Environment &amp; Install Libraries
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#9DB7DA]">
            Use Python 3.11 or 3.12 (64-bit) from python.org with <strong className="text-[#E6F1FF]">Add Python to PATH</strong> enabled. Open PowerShell inside your extracted <code className="text-cyan-300">JARVIS_AI</code> folder and run:
          </p>
          <CommandBlock
            id="install"
            label="PowerShell"
            code={`python -m venv .venv\n.venv\\Scripts\\activate\npython -m pip install --upgrade pip\npip install -r requirements.txt`}
            copiedId={copiedId}
            onCopy={handleCopy}
          />
          <p className="mt-3 text-xs leading-relaxed text-[#7C99C4]">
            If <code className="text-cyan-300">PyAudio</code> fails to compile on Windows, install <code className="text-cyan-300">pip install pipwin &amp;&amp; pipwin install pyaudio</code> or ensure you are using Python 3.11/3.12 where official prebuilt PyAudio wheels exist.
          </p>
        </section>

        <section className="rounded-2xl border border-[#192948] bg-[#0A1222] p-6">
          <h2 className="text-lg font-semibold text-[#E6F1FF]">
            02. Obtain &amp; Configure Local Credentials (.env)
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#9DB7DA]">
            Copy <code className="text-cyan-300">.env.example</code> to <code className="text-cyan-300">.env</code> inside your local folder. Never commit <code className="text-cyan-300">.env</code> to GitHub—it is already excluded by <code className="text-cyan-300">.gitignore</code>.
          </p>
          <CommandBlock
            id="env"
            label="PowerShell"
            code={`copy .env.example .env\nnotepad .env`}
            copiedId={copiedId}
            onCopy={handleCopy}
          />
          <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#192948] pt-5 sm:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-[#E6F1FF]">
                Google Gemini API Key (Required)
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#8AA4C8]">
                Sign in to Google AI Studio, open Get API key, create a key, and paste it into <code className="text-cyan-300">GEMINI_API_KEY</code> in your local <code className="text-cyan-300">.env</code> file.
              </p>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
              >
                Open Google AI Studio
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#E6F1FF]">
                Picovoice Porcupine Key (Optional)
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[#8AA4C8]">
                For low-CPU offline wake-word detection, create a free Access Key in Picovoice Console and set <code className="text-cyan-300">PORCUPINE_ACCESS_KEY</code>. You may optionally train a custom <code className="text-cyan-300">&quot;Hey Jarvis&quot;</code> <code className="text-cyan-300">.ppn</code> Windows model and store it in <code className="text-cyan-300">assets/</code>. Leave it blank to use the built-in SpeechRecognition fallback.
              </p>
              <a
                href="https://console.picovoice.ai/"
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
              >
                Open Picovoice Console
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-[#192948] bg-[#0A1222] p-6">
          <h2 className="text-lg font-semibold text-[#E6F1FF]">
            03. Natural Deep Male Filipino Voice
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#9DB7DA]">
            The Python desktop app defaults to Microsoft neural voice <code className="text-cyan-300">fil-PH-AngeloNeural</code> via <code className="text-cyan-300">edge-tts</code>, tuned slightly deeper and calmer (<code className="text-cyan-300">TTS_RATE=&quot;-4%&quot;</code>, <code className="text-cyan-300">TTS_PITCH=&quot;-8Hz&quot;</code>). If your internet disconnects, <code className="text-cyan-300">voice.py</code> automatically falls back to offline <code className="text-cyan-300">pyttsx3</code>.
          </p>
          <CommandBlock
            id="voice"
            label="Test Voice & Microphone"
            code={`python -m voice`}
            copiedId={copiedId}
            onCopy={handleCopy}
          />
        </section>

        <section className="rounded-2xl border border-[#192948] bg-[#0A1222] p-6">
          <h2 className="text-lg font-semibold text-[#E6F1FF]">
            04. Verify Modules &amp; Launch JARVIS
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#9DB7DA]">
            Verify the Gemini connection first, check safe computer commands, try CLI mode, and then launch the full futuristic CustomTkinter GUI.
          </p>
          <CommandBlock
            id="run"
            label="Sequential Verification Commands"
            code={`python test_brain.py\npython -m commands\npython -m wake_word\npython main.py --cli\npython main.py`}
            copiedId={copiedId}
            onCopy={handleCopy}
          />
        </section>
      </div>
    </div>
  );
}
