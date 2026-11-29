import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StationPanel, maskScanValue } from "@/app/gate/station-panel";

const CODE = "EKKB1.AbCdEfGhIjKlMnOpQ_rS.59512345.Ab-dEfGhIjKlMnOpQrStUv";

/** Key events as a USB scanner sends them: the physical key (e.code) plus Shift for capitals. */
function scannerEvents(text: string, layoutChar: (ch: string) => string) {
  return [...text].map((ch) => {
    let code = "";
    let shiftKey = false;
    if (/[a-z]/i.test(ch)) {
      code = `Key${ch.toUpperCase()}`;
      shiftKey = ch !== ch.toLowerCase();
    } else if (/\d/.test(ch)) code = `Digit${ch}`;
    else if (ch === ".") code = "Period";
    else if (ch === "-") code = "Minus";
    else if (ch === "_") {
      code = "Minus";
      shiftKey = true;
    }
    return new KeyboardEvent("keydown", { key: layoutChar(ch), code, shiftKey, bubbles: true });
  });
}

describe("gate station scanner input", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, results: [{ status: "ACCEPTED", type: "IN", message: "Checked in at 07:00" }] })));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const sentCode = () => JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)).scans[0].code;

  it("masks scanned values for display", () => {
    expect(maskScanValue("ABCDEFGH")).toBe("XXXXXXXX");
    expect(maskScanValue("ABCDEFGHIJKLMNOP")).toMatch(/^ABCDE/);
    expect(maskScanValue("ABCDEFGHIJKLMNOP")).toContain("X");
    expect(maskScanValue("ABCDEFGHIJKLMNOP")).toMatch(/NOP$/);
    expect(maskScanValue("")).toBe("");
  });

  it("shows a masked capture field under the scanner box", () => {
    render(<StationPanel site="site1" gateKey="key1" />);
    expect(screen.getByTestId("gate-scan-capture")).toBeTruthy();
    expect(screen.getByTestId("gate-scan-masked").textContent).toMatch(/XXXXX/);
  });

  it("reads the code on an Arabic keyboard layout and without an Enter suffix", async () => {
    render(<StationPanel site="site1" gateKey="key1" />);
    await act(async () => {
      for (const e of scannerEvents(CODE, () => "ش")) window.dispatchEvent(e);
      vi.advanceTimersByTime(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentCode()).toBe(CODE);
  });

  it("reads the code when the scanner ends with Enter", async () => {
    render(<StationPanel site="site1" gateKey="key1" />);
    await act(async () => {
      for (const e of scannerEvents(CODE, (ch) => ch)) window.dispatchEvent(e);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentCode()).toBe(CODE);
  });

  it("reads the code when the scanner ends with Tab", async () => {
    render(<StationPanel site="site1" gateKey="key1" />);
    await act(async () => {
      for (const e of scannerEvents(CODE, (ch) => ch)) window.dispatchEvent(e);
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentCode()).toBe(CODE);
  });

  it("reads scanners that type every character as an Alt + number-pad code", async () => {
    render(<StationPanel site="site1" gateKey="key1" />);
    await act(async () => {
      for (const ch of CODE) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", code: "AltLeft", altKey: true, bubbles: true }));
        for (const d of String(ch.charCodeAt(0))) {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: d, code: `Numpad${d}`, altKey: true, bubbles: true }));
        }
        window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt", code: "AltLeft", bubbles: true }));
      }
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentCode()).toBe(CODE);
  });

  it("says what it received when the scanner sends something that is not a staff code", async () => {
    const view = render(<StationPanel site="site1" gateKey="key1" />);
    await act(async () => {
      for (const e of scannerEvents("HELLO-WORLD-12345", (ch) => ch)) window.dispatchEvent(e);
      vi.advanceTimersByTime(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(view.getByText(/The scanner sent “HELLO-WORLD-12345”/)).toBeTruthy();
  });

  it("says it is waiting until a scan has really arrived, then that the scanner works", async () => {
    const view = render(<StationPanel site="site1" gateKey="key1" />);
    expect(view.getByText(/Waiting for the scanner/)).toBeTruthy();
    await act(async () => {
      for (const e of scannerEvents(CODE, (ch) => ch)) window.dispatchEvent(e);
      vi.advanceTimersByTime(400);
    });
    expect(view.getByText(/Scanner working · last read/)).toBeTruthy();
  });

  it("tests the scanner without recording anything", async () => {
    const view = render(<StationPanel site="site1" gateKey="key1" />);
    fireEvent.click(view.getByText("Test scanner"));
    expect(view.getByText(/Test mode — scan any QR code now/)).toBeTruthy();
    await act(async () => {
      for (const e of scannerEvents(CODE, (ch) => ch)) window.dispatchEvent(e);
      vi.advanceTimersByTime(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(view.getByText(/Scanner works\. It read a staff QR code correctly/)).toBeTruthy();
  });

  it("shows a warning when the window does not have focus", async () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const view = render(<StationPanel site="site1" gateKey="key1" />);
    expect(view.getByText(/Scanner not active — click anywhere/)).toBeTruthy();
  });

  it("records attendance automatically from the capture field without extra clicks", async () => {
    render(<StationPanel site="site1" gateKey="key1" />);
    const input = screen.getByTestId("gate-scan-capture") as HTMLInputElement;
    await act(async () => {
      fireEvent.change(input, { target: { value: CODE } });
      vi.advanceTimersByTime(400);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentCode()).toBe(CODE);
  });
});
