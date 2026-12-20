"""P2-02 experiment: probe Windows Paint native Win32 SetParent embedding."""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import json
import os
import platform
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.windows_paint import _blank_white_png, find_mspaint_executable


user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

EnumWindowsProc = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
GWL_STYLE = -16
WS_CHILD = 0x40000000
WS_POPUP = 0x80000000
WS_CAPTION = 0x00C00000
WS_THICKFRAME = 0x00040000
SWP_NOZORDER = 0x0004
SWP_FRAMECHANGED = 0x0020


def _paint_pids() -> set[int]:
    out = subprocess.run(
        ["tasklist", "/FI", "IMAGENAME eq mspaint.exe", "/FO", "CSV", "/NH"],
        capture_output=True, text=True, check=False,
    ).stdout
    pids: set[int] = set()
    for line in out.splitlines():
        parts = [p.strip('"') for p in line.split(",")]
        if len(parts) >= 2 and parts[1].isdigit():
            pids.add(int(parts[1]))
    return pids


def find_paint_windows() -> list[dict]:
    paint_pids = _paint_pids()
    results: list[dict] = []

    def callback(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        pid = wt.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        title_buf = ctypes.create_unicode_buffer(256)
        class_buf = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(hwnd, title_buf, 256)
        user32.GetClassNameW(hwnd, class_buf, 256)
        title = title_buf.value
        cls = class_buf.value
        if int(pid.value) in paint_pids or "Paint" in title or "画图" in title or cls == "MSPaintApp":
            dpi = 96
            if hasattr(user32, "GetDpiForWindow"):
                dpi = int(user32.GetDpiForWindow(hwnd) or 96)
            results.append({
                "hwnd": int(hwnd),
                "pid": int(pid.value),
                "title": title,
                "class": cls,
                "dpi": dpi,
            })
        return True

    user32.EnumWindows(EnumWindowsProc(callback), 0)
    return results


def run_experiment() -> dict:
    if os.name != "nt":
        return {"supported": False, "reason": "non-windows"}
    exe = find_mspaint_executable()
    report: dict = {
        "os": platform.platform(),
        "windows_version": platform.version(),
        "mspaint_exe": exe,
        "set_parent_ok": False,
        "child_retained_after_resize": False,
        "recommended_mode": "external_sync",
    }
    if not exe:
        report["reason"] = "mspaint.exe not found"
        return report

    import tkinter as tk

    with tempfile.TemporaryDirectory(prefix="p2-02-embed-") as tmp:
        png_path = Path(tmp) / "embed_probe.png"
        png_path.write_bytes(_blank_white_png(640, 420))

        before_hwnds = {w["hwnd"] for w in find_paint_windows()}
        proc = subprocess.Popen([exe, str(png_path)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        paint_win = None
        for _ in range(30):
            time.sleep(0.2)
            current = [w for w in find_paint_windows() if w["hwnd"] not in before_hwnds]
            if current:
                paint_win = current[0]
                break

        report["paint_window"] = paint_win
        if not paint_win:
            report["reason"] = "Paint window did not appear within timeout"
            subprocess.run(["taskkill", "/IM", "mspaint.exe", "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            return report

        root = tk.Tk()
        root.title("SmallGame Native Paint Host Experiment")
        root.geometry("900x600+80+80")
        frame = tk.Frame(root, width=860, height=540, bg="#ffffff")
        frame.pack(fill="both", expand=True, padx=20, pady=20)
        root.update()
        host_hwnd = frame.winfo_id()
        report["host_hwnd"] = int(host_hwnd)
        if hasattr(user32, "GetDpiForWindow"):
            report["host_dpi"] = int(user32.GetDpiForWindow(host_hwnd) or 96)

        paint_hwnd = paint_win["hwnd"]
        ctypes.set_last_error(0)
        prev_parent = user32.SetParent(paint_hwnd, host_hwnd)
        err = ctypes.get_last_error()
        report["set_parent_return"] = int(prev_parent)
        report["set_parent_last_error"] = int(err)

        actual_parent = int(user32.GetParent(paint_hwnd))
        report["actual_parent_after_setparent"] = actual_parent
        report["set_parent_ok"] = actual_parent == int(host_hwnd)

        # Attempt style adjustment & resize inside host frame.
        if report["set_parent_ok"]:
            style = user32.GetWindowLongW(paint_hwnd, GWL_STYLE)
            new_style = (style & ~(WS_POPUP | WS_CAPTION | WS_THICKFRAME)) | WS_CHILD
            user32.SetWindowLongW(paint_hwnd, GWL_STYLE, new_style)
            user32.SetWindowPos(paint_hwnd, 0, 0, 0, 860, 540, SWP_NOZORDER | SWP_FRAMECHANGED)
            root.update()
            time.sleep(0.5)
            # Resize host and check whether Paint stays parented & alive.
            root.geometry("960x640+80+80")
            root.update()
            user32.SetWindowPos(paint_hwnd, 0, 0, 0, 920, 580, SWP_NOZORDER | SWP_FRAMECHANGED)
            time.sleep(0.4)
            parent_after_resize = int(user32.GetParent(paint_hwnd))
            still_window = bool(user32.IsWindow(paint_hwnd))
            rect = wt.RECT()
            user32.GetClientRect(paint_hwnd, ctypes.byref(rect))
            report["parent_after_resize"] = parent_after_resize
            report["still_window_after_resize"] = still_window
            report["client_rect_after_resize"] = [rect.left, rect.top, rect.right, rect.bottom]
            report["child_retained_after_resize"] = (
                still_window and parent_after_resize == int(host_hwnd) and rect.right > 0 and rect.bottom > 0
            )
            # Detach cleanly before closing host.
            user32.SetParent(paint_hwnd, 0)

        root.destroy()
        subprocess.run(["taskkill", "/IM", "mspaint.exe", "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        time.sleep(0.3)
        proc.poll()

        # Modern Windows 11 Packaged Paint (WinUI 3 / XAML Islands) uses a
        # multi-HWND composition tree where cross-process SetParent is known to
        # break XAML Islands popups/menus/focus even if the top HWND reparents.
        is_modern_packaged = "WindowsApps" in (exe or "")
        report["is_modern_packaged_paint"] = is_modern_packaged
        if report["child_retained_after_resize"] and not is_modern_packaged:
            report["recommended_mode"] = "native_embed_optional"
            report["conclusion"] = "Classic Win32 Paint reparented cleanly; optional native embed is viable."
        else:
            report["recommended_mode"] = "external_sync"
            report["conclusion"] = (
                "Windows 11 Packaged Paint (WinUI 3 / MSIX) detected: cross-process SetParent "
                "is unsupported/unstable for XAML Islands focus, DPI & flyouts; keep external edit + file sync as default."
                if is_modern_packaged
                else "SetParent reparenting failed or detached after resize; keep external edit + file sync."
            )
    return report


if __name__ == "__main__":
    print(json.dumps(run_experiment(), ensure_ascii=False, indent=2))
