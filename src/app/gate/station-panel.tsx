"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import jsQR from "jsqr";

type Result = {
  status: "ACCEPTED" | "DUPLICATE" | "REJECTED" | "QUEUED" | "TEST";
  type?: "IN" | "OUT";
  at?: string;
  staff?: { name: string; staffCode: string; company: string };
  message: string;
  note?: string;
  noteTone?: "ok" | "warn";
};
type HistoryItem = { key: number; time: string; name: string; type?: "IN" | "OUT"; note?: string; status: Result["status"] };
type QueuedScan = { code: string; scannedAt: string };

const STAFF_CODE = /EKKB1\.[A-Za-z0-9_-]{4,64}\.\d{6,12}\.[A-Za-z0-9_-]{22}/;
const RESULT_MS = 6000;
const RETRY_MS = 15_000;
/** The same code read again by the camera within this time is ignored. */
const SAME_CODE_MS = 8000;
const IDLE_FINISH_MS = 350;

/** US-layout character for the physical key a scanner "pressed" (independent of the PC's keyboard language). */
const US_KEYS: Record<string, [string, string]> = {
  Period: [".", ">"],
  Comma: [",", "<"],
  Minus: ["-", "_"],
  Equal: ["=", "+"],
  Slash: ["/", "?"],
  Backslash: ["\\", "|"],
  Semicolon: [";", ":"],
  Quote: ["'", '"'],
  BracketLeft: ["[", "{"],
  BracketRight: ["]", "}"],
  Backquote: ["`", "~"],
  Space: [" ", " "],
  NumpadDecimal: [".", "."],
  NumpadSubtract: ["-", "-"],
};
const SHIFT_DIGITS = ")!@#$%^&*(";

function scannerChar(e: KeyboardEvent): string {
  const code = e.code ?? "";
  if (/^Key[A-Z]$/.test(code)) return e.shiftKey ? code.slice(3) : code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return e.shiftKey ? SHIFT_DIGITS[Number(code[5])] : code[5];
  if (/^Numpad\d$/.test(code)) return code[6];
  const mapped = US_KEYS[code];
  if (mapped) return e.shiftKey ? mapped[1] : mapped[0];
  return e.key && e.key.length === 1 ? e.key : "";
}

/** Mask scanned payload for the gate display (security + readability). */
export function maskScanValue(raw: string): string {
  const clean = raw.replace(/[\r\n\t]/g, "").trim();
  if (!clean) return "";
  if (clean.length <= 8) return "X".repeat(clean.length);
  const middle = Math.max(0, Math.min(28, clean.length - 8));
  return `${clean.slice(0, 5)}${"X".repeat(middle)}${clean.slice(-3)}`;
}

function normalizeScanText(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, "").trim();
}

function extractStaffCode(raw: string): string | null {
  return normalizeScanText(raw).match(STAFF_CODE)?.[0] ?? null;
}

function beep(ok: boolean) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 1200 : 300;
    osc.type = ok ? "sine" : "square";
    gain.gain.value = 0.15;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.15 : 0.45));
    osc.onended = () => void ctx.close();
  } catch {
    // no sound available
  }
}

/**
 * Reads the staff member's own QR ("My QR" in the app) with a USB / Bluetooth scanner
 * (it types the code and presses Enter) or with this device's camera, and records IN / OUT.
 * Scans made while offline are kept in this browser and sent when the connection is back.
 */
export function StationPanel({ site, gateKey }: { site: string; gateKey: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [queued, setQueued] = useState(0);
  const [camera, setCamera] = useState<"off" | "user" | "environment">("off");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [focused, setFocused] = useState(true);
  const [reading, setReading] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [scannerSeenAt, setScannerSeenAt] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);
  const [scanValue, setScanValue] = useState("");
  const [scanMasked, setScanMasked] = useState("");
  const testingRef = useRef(false);
  const captureRef = useRef<HTMLInputElement | null>(null);
  const bufferRef = useRef("");
  const lastKeyRef = useRef(0);
  const idleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const altDigitsRef = useRef("");
  const [, setTick] = useState(0);
  const seenKey = `ekk.station.scannerSeen.${site}`;

  useEffect(() => {
    const saved = Number(localStorage.getItem(seenKey));
    if (saved) setScannerSeenAt(saved);
    const timer = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(timer);
  }, [seenKey]);

  const markScannerSeen = useCallback(() => {
    const now = Date.now();
    localStorage.setItem(seenKey, String(now));
    setScannerSeenAt(now);
  }, [seenKey]);

  const focusCapture = useCallback(() => {
    if (camera !== "off") return;
    const el = captureRef.current;
    if (!el) return;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
  }, [camera]);

  const startTest = () => {
    testingRef.current = true;
    setTesting(true);
    window.focus();
    focusCapture();
  };
  const video = useRef<HTMLVideoElement | null>(null);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recent = useRef(new Map<string, number>());
  const queueKey = `ekk.station.${site}`;

  const readQueue = useCallback((): QueuedScan[] => {
    try {
      return JSON.parse(localStorage.getItem(queueKey) ?? "[]") as QueuedScan[];
    } catch {
      return [];
    }
  }, [queueKey]);
  const writeQueue = useCallback(
    (items: QueuedScan[]) => {
      localStorage.setItem(queueKey, JSON.stringify(items));
      setQueued(items.length);
    },
    [queueKey],
  );

  const show = useCallback((r: Result) => {
    setResult(r);
    if (r.staff && (r.status === "ACCEPTED" || r.status === "DUPLICATE")) {
      const when = new Date(r.at ?? Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setHistory((h) => [{ key: Date.now(), time: when, name: r.staff!.name, type: r.type, note: r.status === "DUPLICATE" ? "already recorded" : r.note, status: r.status }, ...h].slice(0, 6));
    }
    beep(r.status === "ACCEPTED" || r.status === "QUEUED" || r.status === "TEST");
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setResult(null), RESULT_MS);
  }, []);

  const post = useCallback(
    async (scans: QueuedScan[]) => {
      const res = await fetch("/api/attendance/station", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ site, key: gateKey, sentAt: new Date().toISOString(), scans }),
      });
      const body = await res.json().catch(() => null);
      if (res.status >= 500 || !body) throw new Error("offline");
      if (!body.success) return scans.map(() => ({ status: "REJECTED" as const, message: body.error ?? "Not recorded." }));
      return body.results as Result[];
    },
    [site, gateKey],
  );

  const submit = useCallback(
    async (raw: string) => {
      const code = extractStaffCode(raw);
      if (!code) {
        show({ status: "REJECTED", message: "This is not an EKK staff QR code. Open My QR in the app." });
        return;
      }
      const seen = recent.current.get(code);
      if (seen && Date.now() - seen < SAME_CODE_MS) {
        show({
          status: "DUPLICATE",
          message: "Scan already received — wait a moment before scanning again.",
        });
        return;
      }
      recent.current.set(code, Date.now());
      const scan = { code, scannedAt: new Date().toISOString() };
      try {
        const [r] = await post([scan]);
        show(r ?? { status: "REJECTED", message: "Not recorded." });
      } catch {
        writeQueue([...readQueue(), scan]);
        show({ status: "QUEUED", message: "No connection. The scan is saved and will be sent automatically." });
      }
    },
    [post, readQueue, show, writeQueue],
  );

  const clearCaptureField = useCallback(() => {
    bufferRef.current = "";
    setScanValue("");
    setScanMasked("");
    setReading(false);
    if (captureRef.current) captureRef.current.value = "";
  }, []);

  const finishScan = useCallback(
    (raw: string) => {
      const text = normalizeScanText(raw);
      clearCaptureField();
      if (text.length < 4) return;
      markScannerSeen();
      setScanMasked(maskScanValue(text));
      const code = extractStaffCode(text);
      if (testingRef.current) {
        testingRef.current = false;
        setTesting(false);
        const shown = text.length > 28 ? `${text.slice(0, 28)}…` : text;
        show({
          status: code ? "TEST" : "REJECTED",
          message: code
            ? "Scanner works. It read a staff QR code correctly (test only — nothing was recorded)."
            : `The scanner works but sent “${shown}”, which is not an EKK staff QR code. Set the scanner to keyboard mode with US English layout.`,
        });
        return;
      }
      if (code) {
        void submit(code);
        return;
      }
      if (text.length >= 10) {
        const shown = text.length > 28 ? `${text.slice(0, 28)}…` : text;
        show({
          status: "REJECTED",
          message: `The scanner sent “${shown}” (${text.length} characters), which is not an EKK staff QR code. Set the scanner to keyboard mode with US English layout (not Alt codes or another language), then scan again.`,
        });
      }
    },
    [clearCaptureField, markScannerSeen, show, submit],
  );

  // Send scans that were saved while offline.
  useEffect(() => {
    setQueued(readQueue().length);
    const timer = setInterval(async () => {
      const items = readQueue();
      if (!items.length) return;
      try {
        await post(items.slice(0, 50));
        writeQueue(readQueue().slice(Math.min(50, items.length)));
      } catch {
        // still offline
      }
    }, RETRY_MS);
    return () => clearInterval(timer);
  }, [post, readQueue, writeQueue]);

  // Keep the capture field focused so wedge scanners always type into the app.
  useEffect(() => {
    if (camera !== "off") return;
    focusCapture();
    const timer = setInterval(focusCapture, 1500);
    const onPointer = () => focusCapture();
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [camera, focusCapture]);

  // USB / Bluetooth scanners act as a keyboard. Prefer the dedicated capture input;
  // also keep window capture as a fallback when another control briefly has focus.
  useEffect(() => {
    const appendChar = (ch: string) => {
      if (!ch) return;
      bufferRef.current += ch;
      setScanValue(bufferRef.current);
      setScanMasked(maskScanValue(bufferRef.current));
      setReading(true);
      if (idleRef.current) clearTimeout(idleRef.current);
      idleRef.current = setTimeout(() => finishScan(bufferRef.current), IDLE_FINISH_MS);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt" && altDigitsRef.current) {
        const ch = String.fromCharCode(Number(altDigitsRef.current));
        altDigitsRef.current = "";
        if (ch >= " ") appendChar(ch);
      }
    };

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inCapture = target === captureRef.current;
      const inOtherField =
        !!target &&
        !inCapture &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (inOtherField) return;

      const now = Date.now();
      if (now - lastKeyRef.current > 1000) {
        bufferRef.current = "";
        setScanValue("");
        setScanMasked("");
      }
      lastKeyRef.current = now;

      const isTerminator =
        e.key === "Enter" ||
        e.key === "Tab" ||
        e.code === "Enter" ||
        e.code === "NumpadEnter" ||
        e.code === "Tab";
      if (isTerminator) {
        if (bufferRef.current || inCapture) e.preventDefault();
        if (idleRef.current) clearTimeout(idleRef.current);
        // Buffer is authoritative (physical-key rebuild); fall back to the field for paste.
        const field = captureRef.current?.value ?? "";
        finishScan(bufferRef.current.length >= field.length ? bufferRef.current : field || bufferRef.current);
        return;
      }

      if (e.altKey && /^Numpad\d$/.test(e.code)) {
        altDigitsRef.current += e.code[6];
        e.preventDefault();
        return;
      }

      const ch = scannerChar(e);
      if (!ch) return;
      // Always drive the buffer from the physical key so keyboard language / Caps Lock
      // cannot corrupt the code — including when the capture field is focused.
      e.preventDefault();
      appendChar(ch);
    };

    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      if (idleRef.current) clearTimeout(idleRef.current);
    };
  }, [finishScan]);

  // The scanner only reaches this page while its window has keyboard focus.
  useEffect(() => {
    const update = () => setFocused(document.hasFocus());
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    const timer = setInterval(update, 2000);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      clearInterval(timer);
    };
  }, []);

  // Camera scanning (BarcodeDetector where the browser has it, otherwise jsQR).
  useEffect(() => {
    if (camera === "off") return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> } })
      .BarcodeDetector;
    const detector = Detector ? new Detector({ formats: ["qr_code"] }) : null;
    let busy = false;
    setCameraError(null);
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: camera }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play().catch(() => undefined);
        timer = setInterval(async () => {
          const v = video.current;
          if (busy || !v || !ctx || v.readyState < 2 || !v.videoWidth) return;
          busy = true;
          try {
            if (detector) {
              const found = await detector.detect(v).catch(() => []);
              const hit = found.map((f) => f.rawValue).find((t) => extractStaffCode(t));
              if (hit) {
                const code = extractStaffCode(hit);
                if (code) {
                  setScanMasked(maskScanValue(code));
                  void submit(code);
                }
              }
              return;
            }
            const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
            canvas.width = Math.round(v.videoWidth * scale);
            canvas.height = Math.round(v.videoHeight * scale);
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const found = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" });
            const code = found?.data ? extractStaffCode(found.data) : null;
            if (code) {
              setScanMasked(maskScanValue(code));
              void submit(code);
            }
          } finally {
            busy = false;
          }
        }, 250);
      } catch {
        setCameraError("Camera not available. Allow camera access for this page, or use a QR scanner.");
        setCamera("off");
      }
    })();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [camera, submit]);

  const tone =
    result?.status === "TEST"
      ? "bg-sky-600 text-white"
      : result?.status === "ACCEPTED"
      ? "bg-emerald-500 text-white"
      : result?.status === "REJECTED"
        ? "bg-red-600 text-white"
        : result
          ? "bg-amber-400 text-black"
          : "bg-white/10 text-white";

  return (
    <div className="flex w-full flex-col items-center gap-4">
      <div className={`flex min-h-[min(46vh,420px)] w-full flex-col items-center justify-center gap-3 rounded-3xl p-6 text-center shadow-2xl transition-colors ${tone}`}>
        {result ? (
          <>
            {result.staff && <div className="text-3xl font-bold sm:text-4xl">{result.staff.name}</div>}
            {result.staff && (
              <div className="text-lg opacity-90">
                ID {result.staff.staffCode}
                {result.staff.company ? ` · ${result.staff.company}` : ""}
              </div>
            )}
            {result.status === "ACCEPTED" && result.type && (
              <div className="mt-2 text-5xl font-extrabold tracking-wide sm:text-6xl">{result.type === "IN" ? "IN" : "OUT"}</div>
            )}
            <div className="text-xl font-medium sm:text-2xl">{result.message}</div>
            {result.status === "ACCEPTED" && result.note && (
              <div className={`mt-1 rounded-full px-5 py-1.5 text-xl font-semibold ${result.noteTone === "warn" ? "bg-amber-300 text-black" : "bg-white/25"}`}>{result.note}</div>
            )}
          </>
        ) : camera !== "off" ? null : (
          <>
            <div className="text-2xl font-semibold sm:text-3xl">Show My QR here</div>
            <div className="max-w-md text-base text-white/75 sm:text-lg">
              No internet or GPS on your phone? Open <b>My QR</b> in the app and hold it in front of the scanner.
            </div>
          </>
        )}
        {camera !== "off" && (
          <video
            ref={video}
            playsInline
            muted
            autoPlay
            className={result ? "hidden" : "aspect-square w-full max-w-sm rounded-2xl bg-black object-cover"}
          />
        )}
      </div>

      {camera === "off" && (
        <div className="w-full rounded-2xl border border-white/15 bg-black/30 p-3 text-left">
          <label htmlFor="gate-scan-capture" className="mb-1 block text-xs font-semibold uppercase tracking-wider text-white/55">
            Scanned QR data
          </label>
          <input
            id="gate-scan-capture"
            ref={captureRef}
            type="text"
            inputMode="none"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label="Scanned QR data"
            data-testid="gate-scan-capture"
            value={scanValue}
            onChange={(e) => {
              const next = e.target.value;
              bufferRef.current = next;
              setScanValue(next);
              setScanMasked(maskScanValue(next));
              setReading(next.length > 0);
              if (idleRef.current) clearTimeout(idleRef.current);
              idleRef.current = setTimeout(() => finishScan(next), IDLE_FINISH_MS);
            }}
            onBlur={() => {
              // Immediately reclaim focus so the next scan is not lost.
              window.setTimeout(focusCapture, 0);
            }}
            className="w-full rounded-xl border border-white/20 bg-black/50 px-4 py-3 font-mono text-lg tracking-wide text-white outline-none ring-sky-400 focus:ring-2"
            placeholder="Waiting for scanner…"
            style={{ WebkitTextSecurity: "disc" } as CSSProperties}
          />
          <div className="mt-2 flex items-center justify-between gap-2 text-sm text-white/70">
            <span data-testid="gate-scan-masked">
              {scanMasked || "XXXXX — scan will appear here (masked)"}
            </span>
            {scanMasked && (
              <button
                type="button"
                className="rounded-full border border-white/20 px-2 py-0.5 text-xs text-white/70 hover:bg-white/10"
                onClick={() => {
                  clearCaptureField();
                  focusCapture();
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {!focused && camera === "off" && (
        <button
          type="button"
          onClick={() => {
            window.focus();
            focusCapture();
          }}
          className="w-full animate-pulse rounded-2xl bg-amber-400 px-4 py-3 text-center text-lg font-semibold text-black"
        >
          Scanner not active — click anywhere on this screen
        </button>
      )}
      {(focused || camera !== "off") && (() => {
        const minutesAgo = scannerSeenAt ? Math.round((Date.now() - scannerSeenAt) / 60000) : null;
        const working = camera !== "off" || (minutesAgo !== null && minutesAgo < 12 * 60);
        const lastRead = scannerSeenAt ? new Date(scannerSeenAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
        const [bg, text] = reading
          ? ["bg-sky-500", "Reading QR…"]
          : testing
            ? ["bg-violet-600", "Test mode — scan any QR code now (nothing is recorded)"]
            : camera !== "off"
              ? ["bg-emerald-600", "Camera ready — show My QR to the camera"]
              : working
                ? ["bg-emerald-600", `Scanner working · last read ${lastRead}${minutesAgo ? ` (${minutesAgo < 60 ? `${minutesAgo} min` : `${Math.floor(minutesAgo / 60)} h`} ago)` : ""}`]
                : ["bg-slate-500", "Waiting for the scanner — no scan received yet. Press “Test scanner” to check it."];
        return (
          <div role="status" className={`flex w-full items-center justify-center gap-3 rounded-2xl px-4 py-3 text-center text-lg font-semibold text-white ${bg}`}>
            {(working || reading || testing) && (
              <span className="relative flex h-3.5 w-3.5 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70" />
                <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-white" />
              </span>
            )}
            {text}
          </div>
        );
      })()}
      <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
        {queued > 0 && <span className="rounded-full bg-amber-400 px-3 py-1 font-medium text-black">{queued} scan(s) waiting to send</span>}
        {camera === "off" && (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              if (testing) {
                testingRef.current = false;
                setTesting(false);
              } else startTest();
              focusCapture();
            }}
            className="rounded-full border border-white/30 px-3 py-1 text-white/80 hover:bg-white/10"
          >
            {testing ? "Cancel test" : "Test scanner"}
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            setCamera(camera === "off" ? "user" : "off");
          }}
          className="rounded-full border border-white/30 px-3 py-1 text-white/80 hover:bg-white/10"
        >
          {camera === "off" ? "Use camera" : "Stop camera"}
        </button>
        {camera !== "off" && (
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              setCamera(camera === "user" ? "environment" : "user");
            }}
            className="rounded-full border border-white/30 px-3 py-1 text-white/80 hover:bg-white/10"
          >
            Switch camera
          </button>
        )}
      </div>
      {cameraError && <div className="text-sm text-amber-300">{cameraError}</div>}
      {history.length > 0 && (
        <div className="w-full rounded-2xl bg-white/5 p-3 text-left text-sm">
          <div className="mb-1 text-xs uppercase tracking-wider text-white/50">Last scans</div>
          {history.map((h) => (
            <div key={h.key} className="flex items-center gap-2 py-0.5 text-white/85">
              <span className="w-12 tabular-nums text-white/60">{h.time}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{h.name}</span>
              {h.type && <span className={`rounded px-1.5 text-xs font-bold ${h.type === "IN" ? "bg-emerald-500/80" : "bg-sky-500/80"}`}>{h.type}</span>}
              {h.note && <span className="truncate text-xs text-white/60">{h.note}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
