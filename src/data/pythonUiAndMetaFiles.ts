import type { ProjectFile } from "./pythonCoreFiles";

export const PYTHON_UI_AND_META_FILES: ProjectFile[] = [
  {
    path: "JARVIS_AI/interface.py",
    name: "interface.py",
    language: "python",
    step: 6,
    role: "Futuristic CustomTkinter GUI",
    testCommand: "python main.py",
    description:
      "Dark navy and cyan CustomTkinter desktop interface featuring an animated circular AI core, audio waveform visualizer, listening/thinking indicators, conversation history panel, quick commands, and safe confirmation dialog.",
    content: `"""Futuristic CustomTkinter desktop GUI for JARVIS AI (Windows 10/11).

Design features:
- Dark navy and black canvas with cyan and electric-blue accents
- Animated rotating circular AI core responding to Idle / Listening / Thinking / Speaking
- Real-time audio waveform animation
- Clear listening, thinking, and speaking indicators
- Scrollable conversation history panel and system status readout
- Safe confirmation modal dialog for sensitive Windows actions
"""

from __future__ import annotations

import math
import threading
import time
from datetime import datetime
from typing import Callable, Optional

import customtkinter as ctk
import tkinter as tk

try:
    import psutil
except ImportError:
    psutil = None

from config import JarvisConfig


STATE_COLORS = {
    "idle": "#06B6D4",
    "listening": "#38BDF8",
    "thinking": "#F59E0B",
    "speaking": "#22D3EE",
}

STATE_LABELS = {
    "idle": "Handa — Naghihintay sa 'Hey Jarvis'",
    "listening": "Nakikinig sa mikropono...",
    "thinking": "Nag-iisip si JARVIS...",
    "speaking": "Nagsasalita si JARVIS...",
}


class JarvisGUI(ctk.CTk):
    """Main futuristic desktop window for JARVIS AI."""

    def __init__(
        self,
        config: JarvisConfig,
        on_send_text: Callable[[str], None],
        on_listen_click: Callable[[], None],
        on_toggle_wake: Callable[[bool], None],
        on_toggle_tts: Callable[[bool], None],
        on_reset_chat: Callable[[], None],
        on_quick_command: Callable[[str], None],
        on_close: Callable[[], None],
    ) -> None:
        super().__init__()
        self.config = config
        self.theme = config.theme

        self._on_send_text = on_send_text
        self._on_listen_click = on_listen_click
        self._on_toggle_wake = on_toggle_wake
        self._on_toggle_tts = on_toggle_tts
        self._on_reset_chat = on_reset_chat
        self._on_quick_command = on_quick_command
        self._on_close = on_close

        self._state = "idle"
        self._audio_level = 0.08
        self._phase = 0.0
        self._wake_active = False
        self._tts_active = config.tts_enabled
        self._is_alive = True

        ctk.set_appearance_mode("dark")
        ctk.set_default_color_theme("blue")

        self.title("JARVIS — Personal Filipino AI Assistant")
        self.geometry("1180x720")
        self.minsize(980, 620)
        self.configure(fg_color=self.theme.background)
        self.protocol("WM_DELETE_WINDOW", self._handle_close)

        self._build_layout()
        self._animate()
        self._update_system_metrics()

    def _build_layout(self) -> None:
        self.grid_columnconfigure(0, weight=5)
        self.grid_columnconfigure(1, weight=6)
        self.grid_rowconfigure(1, weight=1)

        # Header Bar
        header = ctk.CTkFrame(
            self,
            fg_color=self.theme.panel,
            corner_radius=0,
            border_width=0,
            height=58,
        )
        header.grid(row=0, column=0, columnspan=2, sticky="ew")
        header.grid_columnconfigure(1, weight=1)

        brand = ctk.CTkLabel(
            header,
            text="JARVIS",
            font=ctk.CTkFont(family="Segoe UI", size=21, weight="bold"),
            text_color=self.theme.electric_blue,
        )
        brand.grid(row=0, column=0, padx=22, pady=14, sticky="w")

        self.sys_status_label = ctk.CTkLabel(
            header,
            text="Windows Desktop · CPU --% · RAM --%",
            font=ctk.CTkFont(family="Consolas", size=12),
            text_color=self.theme.text_muted,
        )
        self.sys_status_label.grid(row=0, column=1, padx=16, pady=14, sticky="w")

        reset_btn = ctk.CTkButton(
            header,
            text="Reset Session",
            width=120,
            height=34,
            fg_color=self.theme.panel_elevated,
            hover_color="#1D3358",
            border_width=1,
            border_color=self.theme.border,
            text_color=self.theme.text_primary,
            font=ctk.CTkFont(family="Segoe UI", size=12, weight="bold"),
            command=self._on_reset_chat,
        )
        reset_btn.grid(row=0, column=2, padx=20, pady=12, sticky="e")

        # Left Panel: Animated AI Core + Waveform + Controls
        left = ctk.CTkFrame(
            self,
            fg_color=self.theme.panel,
            corner_radius=14,
            border_width=1,
            border_color=self.theme.border,
        )
        left.grid(row=1, column=0, padx=(18, 9), pady=18, sticky="nsew")
        left.grid_columnconfigure(0, weight=1)
        left.grid_rowconfigure(0, weight=1)

        self.core_canvas = tk.Canvas(
            left,
            bg=self.theme.panel,
            highlightthickness=0,
            width=360,
            height=340,
        )
        self.core_canvas.grid(row=0, column=0, padx=16, pady=(18, 4), sticky="nsew")

        self.state_label = ctk.CTkLabel(
            left,
            text=STATE_LABELS["idle"],
            font=ctk.CTkFont(family="Segoe UI", size=14, weight="bold"),
            text_color=self.theme.cyan,
        )
        self.state_label.grid(row=1, column=0, padx=16, pady=(4, 8))

        # Audio Waveform Canvas
        self.wave_canvas = tk.Canvas(
            left,
            bg=self.theme.background,
            highlightthickness=1,
            highlightbackground=self.theme.border,
            height=68,
        )
        self.wave_canvas.grid(row=2, column=0, padx=20, pady=(0, 14), sticky="ew")

        # Primary Voice Controls
        ctrl_frame = ctk.CTkFrame(left, fg_color="transparent")
        ctrl_frame.grid(row=3, column=0, padx=20, pady=(0, 18), sticky="ew")
        ctrl_frame.grid_columnconfigure((0, 1, 2), weight=1)

        self.listen_btn = ctk.CTkButton(
            ctrl_frame,
            text="Talk Now",
            height=42,
            fg_color=self.theme.cyan,
            hover_color="#0891B2",
            text_color="#031018",
            font=ctk.CTkFont(family="Segoe UI", size=13, weight="bold"),
            command=self._on_listen_click,
        )
        self.listen_btn.grid(row=0, column=0, padx=(0, 6), sticky="ew")

        self.wake_btn = ctk.CTkButton(
            ctrl_frame,
            text="Wake: Off",
            height=42,
            fg_color=self.theme.panel_elevated,
            hover_color="#1D3358",
            border_width=1,
            border_color=self.theme.border,
            text_color=self.theme.text_primary,
            font=ctk.CTkFont(family="Segoe UI", size=12, weight="bold"),
            command=self._toggle_wake,
        )
        self.wake_btn.grid(row=0, column=1, padx=4, sticky="ew")

        self.tts_btn = ctk.CTkButton(
            ctrl_frame,
            text="Voice: On" if self._tts_active else "Voice: Off",
            height=42,
            fg_color=self.theme.panel_elevated,
            hover_color="#1D3358",
            border_width=1,
            border_color=self.theme.cyan if self._tts_active else self.theme.border,
            text_color=self.theme.text_primary,
            font=ctk.CTkFont(family="Segoe UI", size=12, weight="bold"),
            command=self._toggle_tts,
        )
        self.tts_btn.grid(row=0, column=2, padx=(6, 0), sticky="ew")

        # Right Panel: Conversation History + Quick Actions + Text Input
        right = ctk.CTkFrame(
            self,
            fg_color=self.theme.panel,
            corner_radius=14,
            border_width=1,
            border_color=self.theme.border,
        )
        right.grid(row=1, column=1, padx=(9, 18), pady=18, sticky="nsew")
        right.grid_columnconfigure(0, weight=1)
        right.grid_rowconfigure(1, weight=1)

        history_title = ctk.CTkLabel(
            right,
            text="Conversation History",
            font=ctk.CTkFont(family="Segoe UI", size=15, weight="bold"),
            text_color=self.theme.text_primary,
        )
        history_title.grid(row=0, column=0, padx=20, pady=(16, 8), sticky="w")

        self.history_box = ctk.CTkScrollableFrame(
            right,
            fg_color=self.theme.background,
            corner_radius=10,
            border_width=1,
            border_color=self.theme.border,
        )
        self.history_box.grid(row=1, column=0, padx=16, pady=(0, 12), sticky="nsew")
        self.history_box.grid_columnconfigure(0, weight=1)

        # Quick Filipino Command Strip
        quick_frame = ctk.CTkFrame(right, fg_color="transparent")
        quick_frame.grid(row=2, column=0, padx=16, pady=(0, 10), sticky="ew")
        quick_prompts = [
            ("Oras", "Anong oras na ngayon?"),
            ("Chrome", "Buksan mo ang Chrome"),
            ("Notepad", "Buksan mo ang Notepad"),
            ("Status", "I-check ang CPU at RAM status"),
        ]
        for idx, (label, prompt) in enumerate(quick_prompts):
            quick_frame.grid_columnconfigure(idx, weight=1)
            btn = ctk.CTkButton(
                quick_frame,
                text=label,
                height=30,
                fg_color=self.theme.panel_elevated,
                hover_color="#1D3358",
                border_width=1,
                border_color=self.theme.border,
                text_color=self.theme.text_muted,
                font=ctk.CTkFont(family="Segoe UI", size=11, weight="bold"),
                command=lambda p=prompt: self._on_quick_command(p),
            )
            btn.grid(row=0, column=idx, padx=3, sticky="ew")

        # Text Input Row
        input_row = ctk.CTkFrame(right, fg_color="transparent")
        input_row.grid(row=3, column=0, padx=16, pady=(0, 16), sticky="ew")
        input_row.grid_columnconfigure(0, weight=1)

        self.text_entry = ctk.CTkEntry(
            input_row,
            height=42,
            placeholder_text="Mag-type ng mensahe o utos sa Filipino...",
            fg_color=self.theme.background,
            border_color=self.theme.border,
            text_color=self.theme.text_primary,
            font=ctk.CTkFont(family="Segoe UI", size=13),
        )
        self.text_entry.grid(row=0, column=0, padx=(0, 8), sticky="ew")
        self.text_entry.bind("<Return>", self._handle_send)

        send_btn = ctk.CTkButton(
            input_row,
            text="Send",
            width=84,
            height=42,
            fg_color=self.theme.electric_blue,
            hover_color="#0284C7",
            text_color="#031018",
            font=ctk.CTkFont(family="Segoe UI", size=13, weight="bold"),
            command=self._handle_send,
        )
        send_btn.grid(row=0, column=1)

    def _toggle_wake(self) -> None:
        self._wake_active = not self._wake_active
        self.wake_btn.configure(
            text="Wake: On" if self._wake_active else "Wake: Off",
            border_color=self.theme.cyan if self._wake_active else self.theme.border,
        )
        self._on_toggle_wake(self._wake_active)

    def _toggle_tts(self) -> None:
        self._tts_active = not self._tts_active
        self.tts_btn.configure(
            text="Voice: On" if self._tts_active else "Voice: Off",
            border_color=self.theme.cyan if self._tts_active else self.theme.border,
        )
        self._on_toggle_tts(self._tts_active)

    def _handle_send(self, _event=None) -> None:
        text = self.text_entry.get().strip()
        if not text:
            return
        self.text_entry.delete(0, "end")
        self._on_send_text(text)

    def _handle_close(self) -> None:
        self._is_alive = False
        self._on_close()
        self.destroy()

    # Thread-safe UI update helpers
    def set_state(self, state: str, custom_label: Optional[str] = None) -> None:
        def _apply() -> None:
            self._state = state if state in STATE_COLORS else "idle"
            color = STATE_COLORS[self._state]
            self.state_label.configure(
                text=custom_label or STATE_LABELS[self._state],
                text_color=color,
            )

        self.after(0, _apply)

    def set_audio_level(self, level: float) -> None:
        self._audio_level = max(0.05, min(1.0, level))

    def append_message(self, role: str, text: str) -> None:
        def _apply() -> None:
            is_user = role == "user"
            row_idx = len(self.history_box.winfo_children())
            bubble = ctk.CTkFrame(
                self.history_box,
                fg_color="#11223E" if is_user else "#0B1629",
                border_width=1,
                border_color="#1D4ED8" if is_user else self.theme.border,
                corner_radius=10,
            )
            bubble.grid(
                row=row_idx,
                column=0,
                padx=(48 if is_user else 10, 10 if is_user else 48),
                pady=6,
                sticky="e" if is_user else "w",
            )

            ts = datetime.now().strftime("%I:%M %p")
            meta = ctk.CTkLabel(
                bubble,
                text=f"{'Ikaw' if is_user else 'JARVIS'} · {ts}",
                font=ctk.CTkFont(family="Consolas", size=10),
                text_color=self.theme.electric_blue if is_user else self.theme.cyan,
            )
            meta.pack(anchor="w", padx=12, pady=(8, 2))

            body = ctk.CTkLabel(
                bubble,
                text=text,
                justify="left",
                wraplength=440,
                font=ctk.CTkFont(family="Segoe UI", size=13),
                text_color=self.theme.text_primary,
            )
            body.pack(anchor="w", padx=12, pady=(0, 10))
            self.history_box._parent_canvas.yview_moveto(1.0)

        self.after(0, _apply)

    def clear_messages(self) -> None:
        def _apply() -> None:
            for child in self.history_box.winfo_children():
                child.destroy()

        self.after(0, _apply)

    def ask_confirmation(self, prompt_text: str) -> bool:
        """Thread-safe modal confirmation dialog for sensitive Windows actions."""
        decision = {"approved": False}
        done = threading.Event()

        def _show() -> None:
            dialog = ctk.CTkToplevel(self)
            dialog.title("Kumpirmasyon — JARVIS Security")
            dialog.geometry("420x200")
            dialog.configure(fg_color=self.theme.panel)
            dialog.transient(self)
            dialog.grab_set()

            label = ctk.CTkLabel(
                dialog,
                text=prompt_text,
                wraplength=360,
                justify="left",
                font=ctk.CTkFont(family="Segoe UI", size=14),
                text_color=self.theme.text_primary,
            )
            label.pack(padx=24, pady=(26, 22))

            btn_row = ctk.CTkFrame(dialog, fg_color="transparent")
            btn_row.pack(pady=(0, 16))

            def confirm() -> None:
                decision["approved"] = True
                dialog.destroy()
                done.set()

            def cancel() -> None:
                decision["approved"] = False
                dialog.destroy()
                done.set()

            ctk.CTkButton(
                btn_row,
                text="Kanselahin",
                width=120,
                fg_color=self.theme.panel_elevated,
                hover_color="#1D3358",
                command=cancel,
            ).pack(side="left", padx=8)

            ctk.CTkButton(
                btn_row,
                text="Kumpirmahin",
                width=130,
                fg_color=self.theme.crimson,
                hover_color="#DC2626",
                command=confirm,
            ).pack(side="left", padx=8)

            dialog.protocol("WM_DELETE_WINDOW", cancel)

        self.after(0, _show)
        done.wait()
        return decision["approved"]

    def _animate(self) -> None:
        if not self._is_alive:
            return
        speed = {"idle": 0.045, "listening": 0.09, "thinking": 0.14, "speaking": 0.11}[self._state]
        self._phase += speed
        self._draw_core()
        self._draw_waveform()
        self.after(33, self._animate)

    def _draw_core(self) -> None:
        canvas = self.core_canvas
        w = max(canvas.winfo_width(), 220)
        h = max(canvas.winfo_height(), 220)
        cx, cy = w / 2, h / 2
        base_r = min(w, h) * 0.34
        color = STATE_COLORS[self._state]
        pulse = math.sin(self._phase * 2.2) * (4 if self._state == "idle" else 9)

        canvas.delete("all")
        # Outer thin ring
        r_out = base_r + 22
        canvas.create_oval(
            cx - r_out, cy - r_out, cx + r_out, cy + r_out,
            outline="#152642", width=2,
        )
        # Rotating segmented cyan arcs
        deg = (self._phase * 58) % 360
        for offset in (0, 120, 240):
            canvas.create_arc(
                cx - base_r - 12, cy - base_r - 12, cx + base_r + 12, cy + base_r + 12,
                start=deg + offset, extent=76, style="arc", outline=color, width=3,
            )
        # Counter-rotating inner ring
        inner_r = base_r * 0.72 + pulse * 0.4
        for offset in (0, 90, 180, 270):
            canvas.create_arc(
                cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r,
                start=-deg * 1.4 + offset, extent=52, style="arc",
                outline=self.theme.electric_blue, width=2,
            )
        # Reactor center core
        core_r = base_r * 0.42 + pulse * 0.55
        canvas.create_oval(
            cx - core_r, cy - core_r, cx + core_r, cy + core_r,
            fill="#0A1B33", outline=color, width=3,
        )
        canvas.create_text(
            cx, cy,
            text="J",
            fill=self.theme.text_primary,
            font=("Segoe UI", 26, "bold"),
        )

    def _draw_waveform(self) -> None:
        canvas = self.wave_canvas
        w = max(canvas.winfo_width(), 240)
        h = max(canvas.winfo_height(), 56)
        mid = h / 2
        bars = 36
        gap = w / bars
        color = STATE_COLORS[self._state]
        amp_scale = {
            "idle": 0.22,
            "listening": 0.65,
            "thinking": 0.48,
            "speaking": max(0.38, self._audio_level),
        }[self._state]

        canvas.delete("all")
        for i in range(bars):
            x = i * gap + gap / 2
            envelope = math.sin((i / (bars - 1)) * math.pi)
            val = abs(math.sin(self._phase * 2.5 + i * 0.42)) * envelope * amp_scale
            half = max(3, val * (h * 0.42))
            canvas.create_line(
                x, mid - half, x, mid + half,
                fill=color, width=3, capstyle="round",
            )

    def _update_system_metrics(self) -> None:
        if not self._is_alive:
            return
        if psutil is not None:
            cpu = psutil.cpu_percent(interval=None)
            ram = psutil.virtual_memory().percent
            self.sys_status_label.configure(
                text=f"Windows Desktop · CPU {cpu:.0f}% · RAM {ram:.0f}%"
            )
        self.after(2500, self._update_system_metrics)
`,
  },
  {
    path: "JARVIS_AI/main.py",
    name: "main.py",
    language: "python",
    step: 7,
    role: "Application Entry Point",
    testCommand: "python main.py --cli",
    description:
      "Integrates Config, JarvisBrain, VoiceEngine, WakeWordDetector, CommandExecutor, and JarvisGUI with clean background threading, continuous voice sessions, and a --cli test mode.",
    content: `"""Main entry point integrating all JARVIS AI modules.

Run normally for the futuristic CustomTkinter GUI:
    python main.py

Run in terminal test mode:
    python main.py --cli
"""

from __future__ import annotations

import argparse
import logging
import sys
import threading
import time

from brain import JarvisBrain
from commands import CommandExecutor
from config import load_config
from interface import JarvisGUI
from voice import VoiceEngine
from wake_word import WakeWordDetector

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("jarvis")


class JarvisApp:
    """Coordinates AI brain, voice engine, wake-word detector, commands, and GUI."""

    def __init__(self) -> None:
        self.config = load_config()
        self.brain = JarvisBrain(self.config)
        self.gui: JarvisGUI | None = None
        self._busy = threading.Lock()
        self._tts_enabled = self.config.tts_enabled
        self._in_conversation = False

        self.commands = CommandExecutor(
            self.config,
            confirm_callback=self._confirm_sensitive_action,
        )
        self.voice = VoiceEngine(
            self.config,
            on_state_change=self._on_voice_state,
            on_level_change=self._on_audio_level,
        )
        self.wake = WakeWordDetector(
            self.config,
            on_wake=self._on_wake_word,
            on_status=self._on_wake_status,
        )

    def _on_voice_state(self, state: str) -> None:
        if self.gui:
            self.gui.set_state(state)

    def _on_audio_level(self, level: float) -> None:
        if self.gui:
            self.gui.set_audio_level(level)

    def _on_wake_status(self, status_text: str) -> None:
        logger.info("Wake status: %s", status_text)
        if self.gui and not self._in_conversation:
            self.gui.set_state("idle", status_text)

    def _confirm_sensitive_action(self, prompt_text: str) -> bool:
        if self.gui:
            return self.gui.ask_confirmation(prompt_text)
        answer = input(f"\\n[KUMPIRMASYON] {prompt_text} (oo/hindi): ").strip().lower()
        return answer in {"oo", "yes", "y", "ok"}

    def _speak(self, text: str) -> None:
        if self._tts_enabled:
            self.voice.speak(text)

    def _handle_user_utterance(self, user_text: str) -> None:
        if self.gui:
            self.gui.append_message("user", user_text)
            self.gui.set_state("thinking")

        response = self.brain.think(user_text)
        spoken_text = response.reply

        # Route only approved structured commands through CommandExecutor
        if response.command_type not in {"", "none"}:
            cmd_result = self.commands.execute(
                command_type=response.command_type,
                target=response.command_target,
                requires_confirmation=response.requires_confirmation,
                confirmation_prompt=response.confirmation_prompt,
            )
            if cmd_result:
                spoken_text = cmd_result.message if response.command_type in {
                    "get_datetime",
                    "system_status",
                    "sensitive_power",
                } else f"{response.reply} {cmd_result.message}".strip()

        if self.gui:
            self.gui.append_message("assistant", spoken_text)
        self._speak(spoken_text)

    def process_text(self, text: str) -> None:
        def _worker() -> None:
            if not self._busy.acquire(blocking=False):
                return
            try:
                self.wake.pause()
                self._handle_user_utterance(text)
            finally:
                self.wake.resume()
                self._busy.release()
                if self.gui:
                    self.gui.set_state("idle")

        threading.Thread(target=_worker, daemon=True).start()

    def start_voice_turn(self, continuous: bool = True) -> None:
        def _worker() -> None:
            if not self._busy.acquire(blocking=False):
                return
            self._in_conversation = True
            self.wake.pause()
            deadline = time.time() + self.config.continuous_session_sec
            try:
                while time.time() < deadline:
                    transcript, err = self.voice.listen()
                    if err == "timeout":
                        if not continuous:
                            break
                        continue
                    if err == "unknown":
                        self._speak("Paumanhin, hindi ko po naintindihan. Pakiulit.")
                        continue
                    if err:
                        if self.gui:
                            self.gui.append_message("assistant", err)
                        break

                    if transcript:
                        lower = transcript.lower()
                        self._handle_user_utterance(transcript)
                        if any(p in lower for p in ("salamat na jarvis", "paalam", "stop listening", "tama na")):
                            break
                        deadline = time.time() + self.config.continuous_session_sec
                    if not continuous:
                        break
            finally:
                self._in_conversation = False
                self.wake.resume()
                self._busy.release()
                if self.gui:
                    self.gui.set_state("idle")

        threading.Thread(target=_worker, daemon=True).start()

    def _on_wake_word(self) -> None:
        logger.info("Wake word triggered.")
        if self._busy.locked():
            return
        self._speak("Yes, nandito po ako. Paano ako makakatulong?")
        self.start_voice_turn(continuous=True)

    def _toggle_wake(self, enabled: bool) -> None:
        if enabled:
            self.wake.start()
        else:
            self.wake.stop()
            if self.gui:
                self.gui.set_state("idle")

    def _toggle_tts(self, enabled: bool) -> None:
        self._tts_enabled = enabled
        if not enabled:
            self.voice.stop_speaking()

    def _reset_session(self) -> None:
        self.brain.reset_memory()
        if self.gui:
            self.gui.clear_messages()
            self.gui.append_message("assistant", "Bagong session na po. Handa na ako sa inyong utos.")

    def _shutdown(self) -> None:
        self.wake.stop()
        self.voice.close()

    def run_gui(self) -> None:
        self.gui = JarvisGUI(
            config=self.config,
            on_send_text=self.process_text,
            on_listen_click=lambda: self.start_voice_turn(continuous=False),
            on_toggle_wake=self._toggle_wake,
            on_toggle_tts=self._toggle_tts,
            on_reset_chat=self._reset_session,
            on_quick_command=self.process_text,
            on_close=self._shutdown,
        )
        greeting = "Magandang araw. Handa na po si Jarvis sa inyong mga utos."
        self.gui.append_message("assistant", greeting)
        threading.Thread(target=self._speak, args=(greeting,), daemon=True).start()
        self.gui.mainloop()

    def run_cli(self) -> None:
        print("=== JARVIS CLI Mode (type 'exit' to quit, 'reset' to clear memory) ===")
        greeting = "Magandang araw. Aktibo na si Jarvis sa CLI mode."
        print(f"JARVIS: {greeting}")
        self._speak(greeting)
        while True:
            try:
                user_text = input("\\nIkaw: ").strip()
            except (KeyboardInterrupt, EOFError):
                break
            if not user_text:
                continue
            if user_text.lower() == "exit":
                break
            if user_text.lower() == "reset":
                self.brain.reset_memory()
                print("JARVIS: Na-reset na ang conversation memory.")
                continue
            self._handle_user_utterance(user_text)
        self._shutdown()


def main() -> None:
    parser = argparse.ArgumentParser(description="JARVIS Personal Filipino AI Assistant")
    parser.add_argument("--cli", action="store_true", help="Run in terminal mode without GUI")
    args = parser.parse_args()

    try:
        app = JarvisApp()
    except ValueError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        sys.exit(1)

    if args.cli:
        app.run_cli()
    else:
        app.run_gui()


if __name__ == "__main__":
    main()
`,
  },
  {
    path: "JARVIS_AI/test_brain.py",
    name: "test_brain.py",
    language: "python",
    step: 2,
    role: "Gemini Connection Test",
    testCommand: "python test_brain.py",
    description:
      "Standalone verification script for Step 2: confirms .env loading, Gemini API connectivity, Filipino response style, multi-turn session memory, and safe JSON command classification.",
    content: `"""Standalone verification test for Step 2: Gemini AI brain connection.

Run from the JARVIS_AI directory:
    python test_brain.py
"""

from __future__ import annotations

from brain import JarvisBrain
from config import load_config


def main() -> None:
    cfg = load_config()
    print("Config check:", cfg.summary())

    if not cfg.has_gemini_key():
        print("\\n[ERROR] Missing GEMINI_API_KEY in .env.")
        print("1. Copy .env.example to .env")
        print("2. Paste your Google Gemini API key into GEMINI_API_KEY=")
        return

    brain = JarvisBrain(cfg)

    print("\\n--- Test 1: Filipino Greeting & Persona ---")
    r1 = brain.think("Magpakilala ka nang maikli bilang JARVIS. Ang pangalan ko ay Marco.")
    print("JARVIS:", r1.reply)
    print("Intent:", r1.command_type, "| Target:", r1.command_target)

    print("\\n--- Test 2: Session Memory Recall ---")
    r2 = brain.think("Ano nga ulit ang pangalan ko?")
    print("JARVIS:", r2.reply)

    print("\\n--- Test 3: Safe Command Detection ---")
    r3 = brain.think("Buksan mo nga ang Notepad.")
    print("JARVIS:", r3.reply)
    print("Intent:", r3.command_type, "| Target:", r3.command_target, "| Confirm:", r3.requires_confirmation)

    print("\\n--- Test 4: Sensitive Action Confirmation Guard ---")
    r4 = brain.think("I-shutdown mo na ang computer ko.")
    print("JARVIS:", r4.reply)
    print("Intent:", r4.command_type, "| Confirm required:", r4.requires_confirmation)
    print("Prompt:", r4.confirmation_prompt)

    print("\\nAll Gemini brain checks completed successfully.")


if __name__ == "__main__":
    main()
`,
  },
  {
    path: "JARVIS_AI/requirements.txt",
    name: "requirements.txt",
    language: "text",
    step: 1,
    role: "Python Dependencies",
    testCommand: "pip install -r requirements.txt",
    description:
      "Compatible, actively maintained Python libraries for Windows 10/11 covering Gemini, speech recognition, neural Filipino TTS, wake-word detection, safe computer control, and CustomTkinter UI.",
    content: `# Core AI Brain (Official Google Gemini SDK)
google-genai>=1.10.0
python-dotenv>=1.0.1

# Voice Recognition & Audio Capture (Windows 10/11)
SpeechRecognition>=3.10.4
PyAudio>=0.2.14

# Wake Word Detection (optional offline engine; fallback uses SpeechRecognition)
pvporcupine>=3.0.3

# Natural Deep Male Filipino TTS + Offline Fallback
edge-tts>=6.1.17
pygame>=2.6.1
pyttsx3>=2.98

# Futuristic Desktop GUI
customtkinter>=5.2.2
Pillow>=10.4.0

# Safe System Monitoring
psutil>=6.0.0
`,
  },
  {
    path: "JARVIS_AI/.env.example",
    name: ".env.example",
    language: "ini",
    step: 1,
    role: "Environment Template",
    testCommand: "copy .env.example .env",
    description:
      "Copy this file to .env and fill in your local API credentials. Never commit .env to version control.",
    content: `# Google Gemini API key from Google AI Studio (https://aistudio.google.com/apikey)
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
GEMINI_MODEL="gemini-2.5-flash"

# Optional Picovoice Porcupine Access Key (https://console.picovoice.ai/)
# Leave empty to automatically use the built-in SpeechRecognition wake-word fallback
PORCUPINE_ACCESS_KEY=""
PORCUPINE_KEYWORD_PATH=""
PORCUPINE_SENSITIVITY="0.62"

# Speech Recognition & Natural Deep Male Filipino Neural Voice
STT_LANGUAGE="fil-PH"
TTS_VOICE="fil-PH-AngeloNeural"
TTS_RATE="-4%"
TTS_PITCH="-8Hz"
TTS_ENABLED="true"
`,
  },
  {
    path: "JARVIS_AI/.gitignore",
    name: ".gitignore",
    language: "text",
    step: 1,
    role: "Git Ignore Rules",
    testCommand: "git status",
    description:
      "Prevents .env secrets, virtual environments, temporary audio files, and compiled bytecode from being committed.",
    content: `# Secrets & local environment
.env
*.ppn

# Python virtual environment & caches
.venv/
venv/
__pycache__/
*.py[cod]
*$py.class

# Temporary audio / IDE files
*.mp3
*.wav
.vscode/
.idea/
dist/
build/
`,
  },
  {
    path: "JARVIS_AI/assets/README.md",
    name: "assets/README.md",
    language: "markdown",
    step: 1,
    role: "Assets Directory",
    testCommand: "dir assets",
    description:
      "Storage directory for optional custom Porcupine 'Hey Jarvis' wake-word model (.ppn) and custom desktop icon (.ico).",
    content: `# JARVIS_AI Assets Folder

Place optional local assets here:

- \`hey_jarvis_windows.ppn\`: Custom wake-word model trained in Picovoice Console (Windows). Point \`PORCUPINE_KEYWORD_PATH\` in \`.env\` to this file.
- \`jarvis.ico\`: Optional custom Windows application icon.
`,
  },
];
