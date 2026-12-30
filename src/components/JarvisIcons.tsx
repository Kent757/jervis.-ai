import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

/** Crisp geometric arc-reactor reticle emblem */
export function JarvisArcIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <circle cx="12" cy="12" r="9" opacity={0.4} />
      <path d="M12 3a9 9 0 0 1 7.79 4.5" />
      <path d="M12 21a9 9 0 0 1-7.79-4.5" />
      <circle cx="12" cy="12" r="5" opacity={0.75} />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <path d="M12 5.5v1.6M12 16.9v1.6M5.5 12h1.6M16.9 12h1.6" opacity={0.6} />
    </svg>
  );
}

/** Minimalist precision HUD microphone icon */
export function HudMicIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <rect x="9" y="3.5" width="6" height="10.5" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v2.5M9 20.5h6" />
    </svg>
  );
}

/** Minimalist HUD muted microphone icon */
export function HudMicOffIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <path d="M9 9.5v1.5a3 3 0 0 0 5.12 2.12" />
      <path d="M15 9.5V6.5a3 3 0 0 0-5.4-1.8" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 10.6 5.05" />
      <path d="M18.5 11.5a6.48 6.48 0 0 1-.82 3.16" />
      <path d="M12 18v2.5M9 20.5h6" />
      <path d="M4 4l16 16" />
    </svg>
  );
}

/** Minimalist HUD audio speaker icon */
export function HudSpeakerIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <path d="M11 6.5 6.5 10H3.5v4h3L11 17.5V6.5Z" />
      <path d="M14.8 9.2a4 4 0 0 1 0 5.6" />
      <path d="M17.5 6.5a7.8 7.8 0 0 1 0 11" opacity={0.7} />
    </svg>
  );
}

/** Minimalist HUD muted speaker icon */
export function HudSpeakerOffIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <path d="M11 6.5 6.5 10H3.5v4h3L11 17.5V6.5Z" />
      <path d="M15 9.5l5 5M20 9.5l-5 5" />
    </svg>
  );
}

/** Minimalist HUD transcript feed icon */
export function HudTranscriptIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" opacity={0.75} />
      <path d="M7.5 9h9" />
      <path d="M7.5 12.5h6.5" />
      <path d="M7.5 16h4" opacity={0.7} />
    </svg>
  );
}

/** Minimalist HUD reset/cycle icon */
export function HudResetIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <path d="M4.5 12a7.5 7.5 0 1 1 2.2 5.3" />
      <path d="M4.5 7.5V12h4.5" />
    </svg>
  );
}

/** Minimalist HUD command shield reticle for sensitive confirmations */
export function HudShieldIcon({ className = "h-5 w-5", ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      <path d="M12 3.2 19.5 6.4v5.3c0 4.6-3.1 7.9-7.5 9.1-4.4-1.2-7.5-4.5-7.5-9.1V6.4L12 3.2Z" />
      <path d="M12 8.5v4.2" />
      <circle cx="12" cy="15.8" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}
