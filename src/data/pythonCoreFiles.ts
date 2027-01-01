export interface ProjectFile {
  path: string;
  name: string;
  language: "python" | "ini" | "text" | "markdown";
  step: number;
  role: string;
  testCommand: string;
  description: string;
  content: string;
}

export const PYTHON_CORE_FILES: ProjectFile[] = [
  {
    path: "JARVIS_AI/config.py",
    name: "config.py",
    language: "python",
    step: 1,
    role: "Configuration & Security",
    testCommand: "python -c \"import config; print(config.load_config().summary())\"",
    description:
      "Safely loads environment variables from .env, validates required keys without exposing secrets, and centralizes voice, wake-word, Windows allowlist, and UI color settings.",
    content: `"""Centralized configuration for JARVIS AI (Windows 10/11).

Loads credentials safely from a local .env file and defines approved Windows
applications, voice settings, and UI colors. Never hardcode API keys here.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
ASSETS_DIR = BASE_DIR / "assets"
ENV_PATH = BASE_DIR / ".env"

# Load .env once on import without overwriting shell environment variables.
load_dotenv(dotenv_path=ENV_PATH, override=False)


def _get_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name, str(default)).strip().lower()
    return raw in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class ThemeColors:
    """Dark navy and cyan futuristic palette for CustomTkinter."""

    background: str = "#05080F"
    panel: str = "#0A1222"
    panel_elevated: str = "#111C33"
    border: str = "#1B2E4E"
    cyan: str = "#06B6D4"
    electric_blue: str = "#38BDF8"
    amber: str = "#F59E0B"
    crimson: str = "#EF4444"
    text_primary: str = "#E6F1FF"
    text_muted: str = "#8AA4C8"


@dataclass(frozen=True)
class JarvisConfig:
    """Immutable runtime configuration loaded from environment variables."""

    assistant_name: str = "JARVIS"
    wake_phrase: str = "hey jarvis"

    # Gemini AI settings (loaded strictly from .env)
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip())
    gemini_model: str = field(default_factory=lambda: os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip())

    # Picovoice Porcupine wake word settings (optional; fallback activates automatically)
    porcupine_access_key: str = field(
        default_factory=lambda: os.getenv("PORCUPINE_ACCESS_KEY", "").strip()
    )
    porcupine_keyword_path: str = field(
        default_factory=lambda: os.getenv("PORCUPINE_KEYWORD_PATH", "").strip()
    )
    porcupine_sensitivity: float = field(
        default_factory=lambda: float(os.getenv("PORCUPINE_SENSITIVITY", "0.62"))
    )

    # Voice Recognition & Filipino Neural TTS settings
    stt_language: str = field(default_factory=lambda: os.getenv("STT_LANGUAGE", "fil-PH").strip())
    stt_fallback_language: str = "en-US"
    tts_voice: str = field(default_factory=lambda: os.getenv("TTS_VOICE", "fil-PH-AngeloNeural").strip())
    tts_rate: str = field(default_factory=lambda: os.getenv("TTS_RATE", "-4%").strip())
    tts_pitch: str = field(default_factory=lambda: os.getenv("TTS_PITCH", "-8Hz").strip())
    tts_enabled: bool = field(default_factory=lambda: _get_bool("TTS_ENABLED", True))

    # Strict microphone listening parameters
    listen_timeout_sec: int = 6
    phrase_time_limit_sec: int = 12
    continuous_session_sec: int = 45

    # UI Palette
    theme: ThemeColors = field(default_factory=ThemeColors)

    # Safe allowlist of Windows executables (never runs arbitrary AI shell strings)
    approved_apps: dict[str, list[str]] = field(
        default_factory=lambda: {
            "chrome": ["chrome.exe", "C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe"],
            "notepad": ["notepad.exe"],
            "calculator": ["calc.exe"],
            "vscode": ["code"],
            "explorer": ["explorer.exe"],
            "taskmgr": ["taskmgr.exe"],
            "settings": ["ms-settings:"],
        }
    )

    # Safe websites mapped to friendly Filipino/English names
    approved_sites: dict[str, str] = field(
        default_factory=lambda: {
            "youtube": "https://www.youtube.com",
            "google": "https://www.google.com",
            "github": "https://github.com",
            "gmail": "https://mail.google.com",
            "facebook": "https://www.facebook.com",
        }
    )

    # Sensitive power actions that always require explicit user confirmation
    sensitive_actions: tuple[str, ...] = ("shutdown", "restart", "sleep", "signout")

    def has_gemini_key(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_api_key != "YOUR_GEMINI_API_KEY")

    def has_porcupine_key(self) -> bool:
        return bool(self.porcupine_access_key and self.porcupine_access_key != "YOUR_PORCUPINE_ACCESS_KEY")

    def summary(self) -> dict[str, str | bool]:
        """Return safe diagnostic info without ever printing secret keys."""
        return {
            "assistant": self.assistant_name,
            "model": self.gemini_model,
            "gemini_configured": self.has_gemini_key(),
            "porcupine_configured": self.has_porcupine_key(),
            "stt_language": self.stt_language,
            "tts_voice": self.tts_voice,
            "tts_enabled": self.tts_enabled,
        }


def load_config() -> JarvisConfig:
    """Create and validate a fresh JarvisConfig instance."""
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    return JarvisConfig()
`,
  },
  {
    path: "JARVIS_AI/brain.py",
    name: "brain.py",
    language: "python",
    step: 2,
    role: "Gemini AI Brain & Memory",
    testCommand: "python test_brain.py",
    description:
      "Connects to Google Gemini using the official google-genai SDK, keeps multi-turn Filipino conversation context, and returns structured JSON intents for safe Windows command routing.",
    content: `"""Google Gemini AI brain for JARVIS using the official google-genai SDK.

Maintains multi-turn conversation memory during a session, responds in calm
natural Filipino by default, and classifies user commands into safe structured
actions so no arbitrary AI-generated shell code is ever executed.
"""

from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from google import genai
from google.genai import types
from google.genai.errors import APIError

from config import JarvisConfig

logger = logging.getLogger(__name__)

JARVIS_SYSTEM_INSTRUCTION = """
Ikaw si JARVIS, isang personal AI voice assistant na inspirasyon ni Iron Man's JARVIS,
para sa Windows 10/11 desktop computer ng user.

Mga panuntunan:
1. Laging sumagot sa natural, propesyonal, kalmado, at magalang na Filipino (Tagalog).
   Maaari kang gumamit ng karaniwang English technical terms (Chrome, VS Code, Notepad, Python).
2. Maging maikli at malinaw (1 hanggang 3 pangungusap para sa mga karaniwang tanong).
   Iwasan ang sobrang haba na paliwanag maliban kung hiniling ng user.
3. Tandaan ang konteksto ng buong usapan sa kasalukuyang session.
4. Suriin kung ang sinabi ng user ay isang ligtas na utos sa Windows computer:
   - "none": Normal na usapan o tanong lamang.
   - "open_app": Magbukas ng app (command_target: "chrome" | "notepad" | "calculator" | "vscode" | "explorer" | "taskmgr" | "settings").
   - "play_music": Magpatugtog ng kanta o playlist sa YouTube (command_target: pangalan ng kanta o artist).
   - "search_web": Maghanap sa internet (command_target: search query).
   - "open_website": Magbukas ng website (command_target: buong https URL o pangalan tulad ng youtube).
   - "get_datetime": Suriin ang kasalukuyang petsa o oras.
   - "system_status": Suriin ang CPU, RAM, o battery ng computer.
   - "take_screenshot": Kumuha ng screenshot ng screen.
   - "sensitive_power": Mga sensitibong kilos tulad ng shutdown, restart, sleep, o signout.
     LAGING i-set ang requires_confirmation = true at maglagay ng malinaw na tanong sa Filipino.
5. Huwag kailanman magmungkahi o magpatupad ng hindi aprubadong terminal command.
""".strip()

RESPONSE_JSON_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "reply_filipino": {
            "type": "STRING",
            "description": "Natural, concise, calm Filipino response to be spoken aloud.",
        },
        "command_type": {
            "type": "STRING",
            "enum": [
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
        "command_target": {
            "type": "STRING",
            "description": "Target app key, search query, URL, or power action. Empty string if none.",
        },
        "requires_confirmation": {
            "type": "BOOLEAN",
            "description": "True only for destructive or sensitive actions.",
        },
        "confirmation_prompt_filipino": {
            "type": "STRING",
            "description": "Clear Filipino confirmation question when requires_confirmation is true.",
        },
    },
    "required": [
        "reply_filipino",
        "command_type",
        "command_target",
        "requires_confirmation",
        "confirmation_prompt_filipino",
    ],
}


@dataclass(frozen=True)
class BrainResponse:
    """Structured response returned by JARVIS brain."""

    reply: str
    command_type: str = "none"
    command_target: str = ""
    requires_confirmation: bool = False
    confirmation_prompt: str = ""
    is_error: bool = False


class JarvisBrain:
    """Stateful Gemini chat engine with Filipino persona and intent routing."""

    def __init__(self, config: JarvisConfig) -> None:
        self.config = config
        if not config.has_gemini_key():
            raise ValueError(
                "Missing GEMINI_API_KEY. Copy .env.example to .env and add your Gemini API key."
            )

        self.client = genai.Client(api_key=config.gemini_api_key)
        self._chat = self._create_chat_session()

    def _create_chat_session(self):
        return self.client.chats.create(
            model=self.config.gemini_model,
            config=types.GenerateContentConfig(
                system_instruction=JARVIS_SYSTEM_INSTRUCTION,
                response_mime_type="application/json",
                response_schema=RESPONSE_JSON_SCHEMA,
                temperature=0.45,
                max_output_tokens=512,
            ),
        )

    def reset_memory(self) -> None:
        """Clear session conversation history and start a fresh context."""
        self._chat = self._create_chat_session()
        logger.info("JARVIS conversation memory reset.")

    def think(self, user_text: str, max_retries: int = 2) -> BrainResponse:
        """Send a user utterance to Gemini and return a parsed BrainResponse."""
        cleaned = user_text.strip()
        if not cleaned:
            return BrainResponse(
                reply="Paumanhin, wala akong narinig na malinaw na utos. Pakiulit po.",
                command_type="none",
            )

        timestamp = datetime.now().strftime("%A, %B %d, %Y %I:%M %p")
        prompt = f"[Petsa at Oras sa PC: {timestamp}]\\nUser: {cleaned}"

        last_error: Optional[Exception] = None
        for attempt in range(max_retries + 1):
            try:
                response = self._chat.send_message(prompt)
                raw_text = (response.text or "").strip()
                if not raw_text:
                    raise ValueError("Empty response received from Gemini.")

                data = json.loads(raw_text)
                return BrainResponse(
                    reply=str(data.get("reply_filipino", "")).strip()
                    or "Naiintindihan ko, ngunit wala akong naibigay na sagot.",
                    command_type=str(data.get("command_type", "none")).strip(),
                    command_target=str(data.get("command_target", "")).strip(),
                    requires_confirmation=bool(data.get("requires_confirmation", False)),
                    confirmation_prompt=str(data.get("confirmation_prompt_filipino", "")).strip(),
                )
            except (APIError, json.JSONDecodeError, ValueError, RuntimeError) as exc:
                last_error = exc
                logger.warning("Gemini attempt %d failed: %s", attempt + 1, exc)
                if attempt < max_retries:
                    time.sleep(0.8 * (attempt + 1))

        logger.error("Gemini request failed after retries: %s", last_error)
        return BrainResponse(
            reply="Paumanhin, nagkaproblema ako sa pagkonekta sa Gemini API. Pakisuri ang iyong koneksyon at API key.",
            command_type="none",
            is_error=True,
        )
`,
  },
  {
    path: "JARVIS_AI/voice.py",
    name: "voice.py",
    language: "python",
    step: 3,
    role: "Filipino STT & Deep Male TTS",
    testCommand: "python -m voice",
    description:
      "Handles microphone capture with SpeechRecognition (ambient noise calibration and error recovery) plus natural deep male Filipino TTS using edge-tts (fil-PH-AngeloNeural) with pyttsx3 offline fallback.",
    content: `"""Voice input (SpeechRecognition) and deep male Filipino TTS (edge-tts).

Uses fil-PH-AngeloNeural via edge-tts for a calm, natural Filipino male voice
and falls back automatically to pyttsx3 when offline.
"""

from __future__ import annotations

import asyncio
import logging
import os
import tempfile
import threading
from pathlib import Path
from typing import Callable, Optional

import pygame
import speech_recognition as sr

try:
    import edge_tts
except ImportError:
    edge_tts = None

try:
    import pyttsx3
except ImportError:
    pyttsx3 = None

from config import JarvisConfig, load_config

logger = logging.getLogger(__name__)


class VoiceEngine:
    """Manages microphone listening and Filipino text-to-speech playback."""

    def __init__(
        self,
        config: JarvisConfig,
        on_state_change: Optional[Callable[[str], None]] = None,
        on_level_change: Optional[Callable[[float], None]] = None,
    ) -> None:
        self.config = config
        self.on_state_change = on_state_change
        self.on_level_change = on_level_change

        self.recognizer = sr.Recognizer()
        self.recognizer.dynamic_energy_threshold = True
        self.recognizer.pause_threshold = 0.85
        self.recognizer.non_speaking_duration = 0.45

        self._mic_lock = threading.Lock()
        self._tts_lock = threading.Lock()
        self._stop_speaking = threading.Event()
        self._pygame_ready = False
        self._offline_engine = None

        self._init_audio_output()

    def _init_audio_output(self) -> None:
        try:
            if not pygame.mixer.get_init():
                pygame.mixer.init(frequency=24000, size=-16, channels=1, buffer=1024)
            self._pygame_ready = True
        except Exception as exc:
            logger.warning("pygame mixer failed to initialize: %s", exc)
            self._pygame_ready = False

        if pyttsx3 is not None:
            try:
                engine = pyttsx3.init()
                engine.setProperty("rate", 168)
                engine.setProperty("volume", 0.95)
                # Prefer a deep male system voice if installed
                for voice in engine.getProperty("voices") or []:
                    name = (getattr(voice, "name", "") or "").lower()
                    if any(tag in name for tag in ("david", "mark", "male", "angelo", "george")):
                        engine.setProperty("voice", voice.id)
                        break
                self._offline_engine = engine
            except Exception as exc:
                logger.warning("pyttsx3 offline fallback unavailable: %s", exc)

    def _emit_state(self, state: str) -> None:
        if self.on_state_change:
            self.on_state_change(state)

    def _emit_level(self, level: float) -> None:
        if self.on_level_change:
            self.on_level_change(max(0.0, min(1.0, level)))

    def calibrate_microphone(self, duration: float = 0.8) -> bool:
        """Adjust recognizer energy threshold to the room's background noise."""
        try:
            with self._mic_lock, sr.Microphone() as source:
                self.recognizer.adjust_for_ambient_noise(source, duration=duration)
            return True
        except OSError as exc:
            logger.error("No working microphone detected: %s", exc)
            return False
        except Exception as exc:
            logger.error("Microphone calibration failed: %s", exc)
            return False

    def listen(
        self,
        timeout: Optional[int] = None,
        phrase_time_limit: Optional[int] = None,
    ) -> tuple[Optional[str], Optional[str]]:
        """Capture and transcribe speech from the default microphone.

        Returns (transcript, error_message). One of the two will be None.
        """
        listen_timeout = timeout or self.config.listen_timeout_sec
        phrase_limit = phrase_time_limit or self.config.phrase_time_limit_sec

        try:
            with self._mic_lock, sr.Microphone() as source:
                self._emit_state("listening")
                self.recognizer.adjust_for_ambient_noise(source, duration=0.45)
                audio = self.recognizer.listen(
                    source,
                    timeout=listen_timeout,
                    phrase_time_limit=phrase_limit,
                )
        except sr.WaitTimeoutError:
            self._emit_state("idle")
            return None, "timeout"
        except OSError:
            self._emit_state("idle")
            return None, "Hindi mahanap ang mikropono. Pakisuri ang audio settings ng Windows."
        except Exception as exc:
            logger.exception("Microphone capture error")
            self._emit_state("idle")
            return None, f"Microphone error: {exc}"

        self._emit_state("thinking")
        # Attempt Filipino first, then English fallback for mixed Taglish commands
        for lang in (self.config.stt_language, self.config.stt_fallback_language):
            try:
                text = self.recognizer.recognize_google(audio, language=lang)
                if text and text.strip():
                    return text.strip(), None
            except sr.UnknownValueError:
                continue
            except sr.RequestError as exc:
                logger.error("SpeechRecognition network error (%s): %s", lang, exc)
                return None, "Walang internet connection para sa speech recognition."

        return None, "unknown"

    def stop_speaking(self) -> None:
        """Interrupt active speech playback immediately."""
        self._stop_speaking.set()
        if self._pygame_ready and pygame.mixer.get_init():
            try:
                pygame.mixer.music.stop()
            except Exception:
                pass
        if self._offline_engine is not None:
            try:
                self._offline_engine.stop()
            except Exception:
                pass

    def speak(self, text: str) -> None:
        """Speak Filipino text aloud using edge-tts deep male voice."""
        cleaned = text.strip()
        if not cleaned or not self.config.tts_enabled:
            return

        with self._tts_lock:
            self._stop_speaking.clear()
            self._emit_state("speaking")
            try:
                if edge_tts is not None and self._pygame_ready:
                    self._speak_edge_tts(cleaned)
                else:
                    self._speak_offline(cleaned)
            except Exception as exc:
                logger.warning("edge-tts failed (%s); falling back to pyttsx3.", exc)
                self._speak_offline(cleaned)
            finally:
                self._emit_level(0.0)
                self._emit_state("idle")

    def _speak_edge_tts(self, text: str) -> None:
        fd, temp_name = tempfile.mkstemp(prefix="jarvis_tts_", suffix=".mp3")
        os.close(fd)
        temp_path = Path(temp_name)
        try:
            async def _synthesize() -> None:
                communicate = edge_tts.Communicate(
                    text=text,
                    voice=self.config.tts_voice,
                    rate=self.config.tts_rate,
                    pitch=self.config.tts_pitch,
                )
                await communicate.save(str(temp_path))

            asyncio.run(_synthesize())
            if self._stop_speaking.is_set():
                return

            pygame.mixer.music.load(str(temp_path))
            pygame.mixer.music.play()

            tick = 0.0
            while pygame.mixer.music.get_busy():
                if self._stop_speaking.is_set():
                    pygame.mixer.music.stop()
                    break
                # Smooth speaking level indicator for GUI waveform
                level = 0.38 + 0.35 * abs(pygame.math.Vector2(1, 0).rotate(tick * 290).y)
                self._emit_level(level)
                tick += 0.04
                pygame.time.Clock().tick(25)
            pygame.mixer.music.unload()
        finally:
            try:
                if temp_path.exists():
                    temp_path.unlink()
            except OSError:
                pass

    def _speak_offline(self, text: str) -> None:
        if self._offline_engine is None:
            logger.info("[JARVIS TTS unavailable] %s", text)
            return
        self._emit_level(0.55)
        self._offline_engine.say(text)
        self._offline_engine.runAndWait()

    def close(self) -> None:
        self.stop_speaking()
        if self._pygame_ready and pygame.mixer.get_init():
            try:
                pygame.mixer.quit()
            except Exception:
                pass


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    cfg = load_config()
    engine = VoiceEngine(cfg)
    engine.speak("Magandang araw. Handa na po ang sistema ni Jarvis.")
    print("Listening for 6 seconds... Speak in Filipino or English.")
    transcript, err = engine.listen()
    print("Transcript:", transcript, "| Error:", err)
    if transcript:
        engine.speak(f"Narinig ko po ang sinabi ninyo: {transcript}")
    engine.close()
`,
  },
  {
    path: "JARVIS_AI/wake_word.py",
    name: "wake_word.py",
    language: "python",
    step: 3,
    role: "Wake Word Activation",
    testCommand: "python -m wake_word",
    description:
      "Dual-mode background wake-word detector for 'Hey Jarvis'. Uses Picovoice Porcupine when configured and automatically falls back to continuous SpeechRecognition keyword spotting.",
    content: `"""Wake-word detection for 'Hey Jarvis'.

Primary engine: Picovoice Porcupine (low-CPU offline detection).
Fallback engine: SpeechRecognition keyword spotting so 'Hey Jarvis' works
immediately even before configuring a Porcupine access key.
"""

from __future__ import annotations

import logging
import struct
import threading
import time
from typing import Callable, Optional

import speech_recognition as sr

try:
    import pvporcupine
except ImportError:
    pvporcupine = None

try:
    import pyaudio
except ImportError:
    pyaudio = None

from config import JarvisConfig, load_config

logger = logging.getLogger(__name__)


class WakeWordDetector:
    """Runs 'Hey Jarvis' wake-word detection on a background daemon thread."""

    WAKE_ALIASES = ("hey jarvis", "jarvis", "hoy jarvis", "hi jarvis")

    def __init__(
        self,
        config: JarvisConfig,
        on_wake: Callable[[], None],
        on_status: Optional[Callable[[str], None]] = None,
    ) -> None:
        self.config = config
        self.on_wake = on_wake
        self.on_status = on_status

        self._running = threading.Event()
        self._paused = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self.mode: str = "stopped"

    def _emit_status(self, message: str) -> None:
        if self.on_status:
            self.on_status(message)

    def start(self) -> None:
        if self._running.is_set():
            return
        self._running.set()
        self._paused.clear()
        self._thread = threading.Thread(target=self._run, name="jarvis-wake-word", daemon=True)
        self._thread.start()

    def pause(self) -> None:
        """Pause detection while the main conversation microphone is active."""
        self._paused.set()

    def resume(self) -> None:
        """Resume wake-word detection after conversation finishes."""
        self._paused.clear()

    def stop(self) -> None:
        self._running.clear()
        self._paused.clear()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)
        self.mode = "stopped"

    def _can_use_porcupine(self) -> bool:
        return bool(
            pvporcupine is not None
            and pyaudio is not None
            and self.config.has_porcupine_key()
        )

    def _run(self) -> None:
        if self._can_use_porcupine():
            try:
                self._run_porcupine()
                return
            except Exception as exc:
                logger.warning("Porcupine failed (%s). Switching to keyword fallback.", exc)

        self._run_keyword_fallback()

    def _run_porcupine(self) -> None:
        self.mode = "porcupine"
        self._emit_status("Wake word active (Porcupine offline)")

        if self.config.porcupine_keyword_path:
            porcupine = pvporcupine.create(
                access_key=self.config.porcupine_access_key,
                keyword_paths=[self.config.porcupine_keyword_path],
                sensitivities=[self.config.porcupine_sensitivity],
            )
        else:
            porcupine = pvporcupine.create(
                access_key=self.config.porcupine_access_key,
                keywords=["jarvis"],
                sensitivities=[self.config.porcupine_sensitivity],
            )

        audio = pyaudio.PyAudio()
        stream = audio.open(
            rate=porcupine.sample_rate,
            channels=1,
            format=pyaudio.paInt16,
            input=True,
            frames_per_buffer=porcupine.frame_length,
        )

        try:
            while self._running.is_set():
                if self._paused.is_set():
                    time.sleep(0.15)
                    continue
                pcm = stream.read(porcupine.frame_length, exception_on_overflow=False)
                samples = struct.unpack_from("h" * porcupine.frame_length, pcm)
                if porcupine.process(samples) >= 0:
                    logger.info("Porcupine detected wake word.")
                    self.on_wake()
                    time.sleep(0.6)
        finally:
            stream.stop_stream()
            stream.close()
            audio.terminate()
            porcupine.delete()

    def _run_keyword_fallback(self) -> None:
        self.mode = "speech-fallback"
        self._emit_status("Wake word active (Speech fallback)")
        recognizer = sr.Recognizer()
        recognizer.dynamic_energy_threshold = True

        while self._running.is_set():
            if self._paused.is_set():
                time.sleep(0.2)
                continue
            try:
                with sr.Microphone() as source:
                    recognizer.adjust_for_ambient_noise(source, duration=0.35)
                    audio = recognizer.listen(source, timeout=4, phrase_time_limit=4)
                transcript = recognizer.recognize_google(audio, language="en-US").lower()
                if any(alias in transcript for alias in self.WAKE_ALIASES):
                    logger.info("Fallback detected wake phrase: %s", transcript)
                    self.on_wake()
                    time.sleep(0.6)
            except (sr.WaitTimeoutError, sr.UnknownValueError):
                continue
            except OSError:
                self._emit_status("Microphone unavailable for wake word")
                time.sleep(2.0)
            except sr.RequestError:
                time.sleep(2.0)
            except Exception as exc:
                logger.warning("Wake word loop warning: %s", exc)
                time.sleep(1.0)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    cfg = load_config()
    triggered = threading.Event()

    def handle_wake() -> None:
        print("Wake word detected: HEY JARVIS!")
        triggered.set()

    detector = WakeWordDetector(cfg, on_wake=handle_wake, on_status=print)
    detector.start()
    print("Say 'Hey Jarvis' to test (Ctrl+C to exit)...")
    try:
        while not triggered.wait(timeout=0.5):
            pass
    except KeyboardInterrupt:
        pass
    finally:
        detector.stop()
`,
  },
  {
    path: "JARVIS_AI/commands.py",
    name: "commands.py",
    language: "python",
    step: 5,
    role: "Safe Windows Control",
    testCommand: "python -m commands",
    description:
      "Allowlist-only Windows 10/11 command executor. Opens approved apps, performs safe Google searches, checks date/time and system status, takes screenshots, and requires explicit confirmation for sensitive actions.",
    content: `"""Safe allowlist-based Windows 10/11 command controller for JARVIS.

Never executes arbitrary AI-generated shell commands. Sensitive actions such as
shutdown, restart, sleep, or sign out always require explicit user confirmation.
"""

from __future__ import annotations

import logging
import os
import platform
import shutil
import subprocess
import urllib.parse
import webbrowser
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Callable, Optional

try:
    import psutil
except ImportError:
    psutil = None

try:
    from PIL import ImageGrab
except ImportError:
    ImageGrab = None

from config import JarvisConfig, load_config

logger = logging.getLogger(__name__)

FILIPINO_MONTHS = {
    1: "Enero",
    2: "Pebrero",
    3: "Marso",
    4: "Abril",
    5: "Mayo",
    6: "Hunyo",
    7: "Hulyo",
    8: "Agosto",
    9: "Setyembre",
    10: "Oktubre",
    11: "Nobyembre",
    12: "Disyembre",
}

FILIPINO_DAYS = {
    0: "Lunes",
    1: "Martes",
    2: "Miyerkules",
    3: "Huwebes",
    4: "Biyernes",
    5: "Sabado",
    6: "Linggo",
}


@dataclass(frozen=True)
class CommandResult:
    success: bool
    message: str
    executed: bool = True


class CommandExecutor:
    """Executes only explicitly approved Windows desktop actions."""

    def __init__(
        self,
        config: JarvisConfig,
        confirm_callback: Optional[Callable[[str], bool]] = None,
    ) -> None:
        self.config = config
        self.confirm_callback = confirm_callback

    def execute(
        self,
        command_type: str,
        target: str = "",
        requires_confirmation: bool = False,
        confirmation_prompt: str = "",
    ) -> Optional[CommandResult]:
        if command_type in {"", "none"}:
            return None

        if command_type == "open_app":
            return self.open_app(target)
        if command_type == "play_music":
            return self.play_music(target)
        if command_type == "search_web":
            return self.search_web(target)
        if command_type == "open_website":
            return self.open_website(target)
        if command_type == "get_datetime":
            return self.get_datetime()
        if command_type == "system_status":
            return self.get_system_status()
        if command_type == "take_screenshot":
            return self.take_screenshot()
        if command_type == "sensitive_power":
            prompt = confirmation_prompt or f"Sigurado ka bang gusto mong isagawa ang '{target}'?"
            return self.run_sensitive_power_action(target, prompt, force_confirm=True)

        logger.warning("Blocked unapproved command_type: %s", command_type)
        return CommandResult(
            success=False,
            executed=False,
            message="Hindi aprubado ang hiniling na command sa seguridad ng sistema.",
        )

    def open_app(self, app_key: str) -> CommandResult:
        key = app_key.strip().lower()
        candidates = self.config.approved_apps.get(key)
        if not candidates:
            return CommandResult(
                success=False,
                executed=False,
                message=f"Hindi nakalista ang '{app_key}' sa mga aprubadong application.",
            )

        if platform.system() != "Windows":
            return CommandResult(
                success=True,
                executed=False,
                message=f"Demo mode: handang buksan ang {key} sa Windows 10/11.",
            )

        for candidate in candidates:
            try:
                if candidate.startswith("ms-settings:"):
                    os.startfile(candidate)
                    return CommandResult(True, f"Binubuksan na ang Windows {key}.")
                resolved = shutil.which(candidate) or (candidate if Path(candidate).exists() else None)
                if resolved:
                    subprocess.Popen([resolved], shell=False)
                    return CommandResult(True, f"Binuksan ko na ang {key}.")
            except OSError as exc:
                logger.warning("Failed launching %s: %s", candidate, exc)

        return CommandResult(
            success=False,
            message=f"Hindi ko mahanap ang naka-install na {key} sa iyong computer.",
        )

    def play_music(self, query: str) -> CommandResult:
        cleaned = query.strip() or "OPM chill playlist"
        url = f"https://www.youtube.com/results?search_query={urllib.parse.quote_plus(cleaned)}"
        webbrowser.open(url, new=2)
        return CommandResult(True, f"Binubuksan ko na sa YouTube ang '{cleaned}'.")

    def search_web(self, query: str) -> CommandResult:
        cleaned = query.strip()
        if not cleaned:
            return CommandResult(False, "Walang ibinigay na salitang hahanapin.")
        url = f"https://www.google.com/search?q={urllib.parse.quote_plus(cleaned)}"
        webbrowser.open(url, new=2)
        return CommandResult(True, f"Hinahanap ko na sa Google ang '{cleaned}'.")

    def open_website(self, target: str) -> CommandResult:
        raw = target.strip().lower()
        if not raw:
            return CommandResult(False, "Walang ibinigay na website.")

        url = self.config.approved_sites.get(raw, target.strip())
        if not url.startswith(("https://", "http://")):
            url = f"https://{url}"

        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in {"https", "http"} or not parsed.netloc:
            return CommandResult(False, "Hindi valid ang address ng website.")

        webbrowser.open(url, new=2)
        return CommandResult(True, f"Binubuksan ko na ang {parsed.netloc}.")

    def get_datetime(self) -> CommandResult:
        now = datetime.now()
        day_name = FILIPINO_DAYS[now.weekday()]
        month_name = FILIPINO_MONTHS[now.month]
        hour_12 = now.strftime("%I").lstrip("0") or "12"
        minute = now.strftime("%M")
        period = "ng umaga" if now.hour < 12 else ("ng hapon" if now.hour < 18 else "ng gabi")
        msg = f"Ngayon ay {day_name}, {month_name} {now.day}, {now.year}, alas-{hour_12}:{minute} {period}."
        return CommandResult(True, msg)

    def get_system_status(self) -> CommandResult:
        if psutil is None:
            return CommandResult(False, "I-install ang psutil upang masuri ang estado ng system.")

        cpu = psutil.cpu_percent(interval=0.3)
        mem = psutil.virtual_memory().percent
        parts = [f"CPU usage ay {cpu:.0f}%", f"RAM ay {mem:.0f}%"]

        battery = psutil.sensors_battery()
        if battery is not None:
            state = "nagcha-charge" if battery.power_plugged else "gumagamit ng battery"
            parts.append(f"battery ay {battery.percent:.0f}% ({state})")

        return CommandResult(True, "Estado ng iyong computer: " + ", ".join(parts) + ".")

    def take_screenshot(self) -> CommandResult:
        if ImageGrab is None:
            return CommandResult(False, "I-install ang Pillow upang makakuha ng screenshot.")
        try:
            shots_dir = Path.home() / "Pictures" / "JARVIS_Screenshots"
            shots_dir.mkdir(parents=True, exist_ok=True)
            filename = shots_dir / f"jarvis_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"
            img = ImageGrab.grab()
            img.save(filename)
            return CommandResult(True, f"Nai-save na ang screenshot sa {filename.name}.")
        except Exception as exc:
            logger.error("Screenshot failed: %s", exc)
            return CommandResult(False, "Hindi makakuha ng screenshot sa ngayon.")

    def run_sensitive_power_action(
        self,
        action: str,
        prompt: str,
        force_confirm: bool = True,
    ) -> CommandResult:
        key = action.strip().lower()
        if key not in self.config.sensitive_actions:
            return CommandResult(False, f"Hindi aprubadong power action: {action}", executed=False)

        if force_confirm:
            if not self.confirm_callback:
                return CommandResult(
                    False,
                    f"Kinansela ang '{key}' dahil walang aktibong confirmation handler.",
                    executed=False,
                )
            approved = bool(self.confirm_callback(prompt))
            if not approved:
                return CommandResult(True, f"Kinansela ko po ang pag-{key} ng computer.", executed=False)

        if platform.system() != "Windows":
            return CommandResult(True, f"Demo mode: kinumpirma ang '{key}' (Windows only).", executed=False)

        commands_map = {
            "shutdown": ["shutdown", "/s", "/t", "10"],
            "restart": ["shutdown", "/r", "/t", "10"],
            "signout": ["shutdown", "/l"],
            "sleep": ["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"],
        }
        try:
            subprocess.run(commands_map[key], check=True, shell=False)
            return CommandResult(True, f"Isinasagawa na ang {key}.")
        except Exception as exc:
            logger.error("Power command %s failed: %s", key, exc)
            return CommandResult(False, f"Hindi maisagawa ang {key}.")


if __name__ == "__main__":
    cfg = load_config()
    executor = CommandExecutor(cfg)
    print(executor.get_datetime().message)
    print(executor.get_system_status().message)
`,
  },
];
