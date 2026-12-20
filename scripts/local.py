#!/usr/bin/env python3
"""Cross-platform bootstrap and launcher for the standalone local runtime."""

from __future__ import annotations

import argparse
import hashlib
import hmac
import importlib
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]
VENV_DIR = PROJECT_ROOT / ".venv"
LOCAL_PERSONAS = PROJECT_ROOT / "local" / "npc_personas"
LOCAL_DATABASE = PROJECT_ROOT / "data" / "local-duel.db"
PYMAHJONG_SOURCE_DIR = PROJECT_ROOT / "third_party" / "pymahjonggb"
PYMAHJONG_VERSION = "1.4.0"
PYMAHJONG_RELEASE_TAG = "pymahjonggb-wheels-v1.4.0-1"
PYMAHJONG_RELEASE_BASE_URL = (
    "https://github.com/Zizuixixiang/cedarduet/releases/download/"
    f"{PYMAHJONG_RELEASE_TAG}"
)
VIRTUALENV_REQUIREMENT = "virtualenv>=20.26,<21"
CORE_REQUIREMENT_INPUTS = (
    PROJECT_ROOT / "requirements-local.txt",
    PROJECT_ROOT / "requirements-common.txt",
)
PYMAHJONG_REQUIREMENT_INPUTS = (
    PROJECT_ROOT / "third_party" / "pymahjonggb" / "setup.py",
    PROJECT_ROOT / "third_party" / "pymahjonggb" / "pyproject.toml",
    *sorted(
        path
        for path in (PROJECT_ROOT / "third_party" / "pymahjonggb" / "MahjongGB").rglob("*")
        if path.is_file() and path.suffix.lower() in {".cpp", ".h", ".hpp"}
    ),
)
CORE_STAMP_PATH = VENV_DIR / ".cedarduet-local-core-requirements"
PYMAHJONG_STAMP_PATH = VENV_DIR / ".cedarduet-local-pymahjonggb"
CORE_IMPORTS = ("fastapi", "httpx", "numpy", "rlcard", "tzdata", "uvicorn", "mcp")
BRIDGE_PROBES = (
    (
        "象棋",
        PROJECT_ROOT / "third_party" / "xiangqi_js" / "bridge.js",
        {"action": "state", "fen": None},
    ),
    (
        "国际象棋",
        PROJECT_ROOT / "third_party" / "chess_js" / "bridge.js",
        {"action": "state", "history": []},
    ),
    (
        "军棋",
        PROJECT_ROOT / "third_party" / "online_junqi" / "bridge.js",
        {"action": "initial"},
    ),
    (
        "围棋",
        PROJECT_ROOT / "third_party" / "tenuki" / "bridge.js",
        {"action": "state", "history": [], "dead_stones": []},
    ),
)


class LocalSetupError(RuntimeError):
    pass


def _print_console(message: object, *, file=None) -> None:
    """Print without crashing when a redirected Windows stream uses an ANSI code page."""
    stream = sys.stdout if file is None else file
    text = str(message)
    encoding = getattr(stream, "encoding", None)
    if encoding:
        try:
            text.encode(encoding)
        except UnicodeEncodeError:
            text = text.encode("ascii", errors="backslashreplace").decode("ascii")
    print(text, file=stream)


def venv_python() -> Path:
    return VENV_DIR / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def load_local_env() -> None:
    for candidate in (PROJECT_ROOT / ".env.local", PROJECT_ROOT / ".env"):
        if not candidate.is_file():
            continue
        for raw_line in candidate.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            if line.startswith("export "):
                line = line[7:].lstrip()
            if "=" not in line:
                continue
            key, value = line.split("=", 1)
            key, value = key.strip(), value.strip()
            if not key or not key.replace("_", "a").isalnum():
                continue
            if len(value) >= 2 and value[0] == value[-1] and value[0] in {"'", '"'}:
                value = value[1:-1]
            os.environ.setdefault(key, value)
        break


def require_supported_python() -> None:
    if sys.version_info < (3, 10):
        raise LocalSetupError("CedarDuet 本地版需要 Python 3.10 或更高版本")


def _remove_new_venv(created_for_attempt: bool) -> None:
    if created_for_attempt and VENV_DIR.exists():
        shutil.rmtree(VENV_DIR, ignore_errors=True)


def _create_stdlib_venv() -> None:
    venv_module = importlib.import_module("venv")
    venv_module.EnvBuilder(with_pip=True).create(VENV_DIR)


def _create_bootstrapped_virtualenv() -> None:
    with tempfile.TemporaryDirectory(prefix="cedarduet-virtualenv-") as temporary:
        target = Path(temporary) / "packages"
        command = [
            sys.executable,
            "-m",
            "pip",
            "install",
            "--disable-pip-version-check",
            "--no-input",
            "--ignore-installed",
            "--target",
            str(target),
            VIRTUALENV_REQUIREMENT,
        ]
        try:
            subprocess.run(command, cwd=PROJECT_ROOT, check=True)
        except (OSError, subprocess.CalledProcessError) as exc:
            raise LocalSetupError(
                "当前 Python 缺少 stdlib venv，且无法用现有 pip 临时引导 virtualenv。"
                "请安装 python.org 的完整 Python（勾选 pip/venv），再重新运行 start-local。"
            ) from exc

        env = os.environ.copy()
        env["PYTHONPATH"] = os.pathsep.join(
            [str(target), *([env["PYTHONPATH"]] if env.get("PYTHONPATH") else [])]
        )
        try:
            subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "virtualenv",
                    "--no-download",
                    "--app-data",
                    str(Path(temporary) / "app-data"),
                    str(VENV_DIR),
                ],
                cwd=PROJECT_ROOT,
                env=env,
                check=True,
            )
        except (OSError, subprocess.CalledProcessError) as exc:
            raise LocalSetupError(
                "临时 virtualenv 已下载，但无法创建仓库内 .venv。"
                "请安装 python.org 的完整 Python（勾选 pip/venv），再重新运行 start-local。"
            ) from exc


def ensure_venv() -> Path:
    python = venv_python()
    if python.is_file():
        return python

    _print_console(f"正在创建虚拟环境：{VENV_DIR}")
    created_for_attempt = not VENV_DIR.exists()
    try:
        _create_stdlib_venv()
    except (ModuleNotFoundError, ImportError, OSError, subprocess.SubprocessError) as exc:
        _remove_new_venv(created_for_attempt)
        _print_console(
            "当前 Python 的 stdlib venv 不可用；将用现有 pip 临时引导 virtualenv，"
            "只创建仓库内 .venv，不写入系统 Python。"
        )
        try:
            _create_bootstrapped_virtualenv()
        except LocalSetupError:
            _remove_new_venv(created_for_attempt)
            raise
    except Exception as exc:
        _remove_new_venv(created_for_attempt)
        raise LocalSetupError(
            "无法创建仓库内 .venv。请安装包含 pip 和 venv 的完整 Python 后重试："
            f"{exc}"
        ) from exc

    if not python.is_file():
        _remove_new_venv(created_for_attempt)
        raise LocalSetupError(
            "虚拟环境创建过程结束，但未找到可运行的 Python。"
            "请安装 python.org 的完整 Python（勾选 pip/venv）后重试。"
        )
    return python


def _fingerprint(paths: tuple[Path, ...], label: str) -> str:
    digest = hashlib.sha256()
    digest.update(f"{label}\n{sys.version_info.major}.{sys.version_info.minor}\n".encode("ascii"))
    for path in paths:
        digest.update(str(path.relative_to(PROJECT_ROOT)).encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()


def core_requirements_fingerprint() -> str:
    return _fingerprint(CORE_REQUIREMENT_INPUTS, "core-v1")


def pymahjong_requirements_fingerprint() -> str:
    return _fingerprint(PYMAHJONG_REQUIREMENT_INPUTS, f"pymahjonggb-{PYMAHJONG_RELEASE_TAG}")


def modules_importable(python: Path, modules: tuple[str, ...]) -> bool:
    imports = ", ".join(modules)
    check = subprocess.run(
        [str(python), "-c", f"import {imports}"],
        cwd=PROJECT_ROOT,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    return check.returncode == 0


def core_dependencies_importable(python: Path) -> bool:
    return modules_importable(python, CORE_IMPORTS)


def pymahjong_importable(python: Path) -> bool:
    return modules_importable(python, ("MahjongGB",))


def dependencies_importable(python: Path) -> bool:
    return core_dependencies_importable(python) and pymahjong_importable(python)


def _stamp_matches(path: Path, fingerprint: str) -> bool:
    try:
        return path.read_text(encoding="ascii").strip() == fingerprint
    except (OSError, UnicodeError):
        return False


def install_core_dependencies(python: Path) -> None:
    fingerprint = core_requirements_fingerprint()
    if core_dependencies_importable(python) and (
        _stamp_matches(CORE_STAMP_PATH, fingerprint) or not CORE_STAMP_PATH.exists()
    ):
        if not CORE_STAMP_PATH.exists():
            CORE_STAMP_PATH.write_text(fingerprint + "\n", encoding="ascii")
        return
    _print_console("正在安装本地 Web/MCP 普通依赖…")
    command = [str(python), "-m", "pip", "install", "--no-cache-dir", "-r", str(PROJECT_ROOT / "requirements-local.txt")]
    try:
        subprocess.run(command, cwd=PROJECT_ROOT, check=True)
    except (OSError, subprocess.CalledProcessError) as exc:
        raise LocalSetupError(
            "本地 Web/MCP 普通依赖安装失败；尚未开始安装 PyMahjongGB。"
            "请检查网络、pip 和上方安装日志后重试。"
        ) from exc
    if not core_dependencies_importable(python):
        raise LocalSetupError(
            "普通依赖安装结束，但 fastapi/httpx/numpy/rlcard/uvicorn/mcp 导入检查失败；"
            "尚未开始安装 PyMahjongGB。"
        )
    CORE_STAMP_PATH.write_text(fingerprint + "\n", encoding="ascii")


def target_python_info(python: Path) -> dict[str, object]:
    script = (
        "import json, platform, struct, sys; "
        "print(json.dumps({'implementation': sys.implementation.name, "
        "'major': sys.version_info.major, 'minor': sys.version_info.minor, "
        "'platform': sys.platform, 'machine': platform.machine(), "
        "'pointer_bits': struct.calcsize('P') * 8}))"
    )
    try:
        completed = subprocess.run(
            [str(python), "-c", script],
            cwd=PROJECT_ROOT,
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=True,
        )
        result = json.loads(completed.stdout)
    except (OSError, subprocess.CalledProcessError, json.JSONDecodeError) as exc:
        raise LocalSetupError(f"无法识别虚拟环境 Python 平台：{exc}") from exc
    if not isinstance(result, dict):
        raise LocalSetupError("虚拟环境 Python 返回了无效的平台信息")
    return result


def windows_wheel_filename(info: dict[str, object]) -> str | None:
    machine = str(info.get("machine", "")).lower()
    if (
        info.get("platform") != "win32"
        or info.get("implementation") != "cpython"
        or info.get("major") != 3
        or info.get("minor") not in {10, 11, 12, 13}
        or info.get("pointer_bits") != 64
        or machine not in {"amd64", "x86_64"}
    ):
        return None
    tag = f"cp3{info['minor']}"
    return f"pymahjonggb-{PYMAHJONG_VERSION}-{tag}-{tag}-win_amd64.whl"


def pymahjong_release_base_url() -> str:
    return os.getenv("DUEL_PYMAHJONG_WHEEL_BASE_URL", PYMAHJONG_RELEASE_BASE_URL).rstrip("/")


def _download_release_asset(filename: str) -> bytes:
    url = f"{pymahjong_release_base_url()}/{filename}"
    request = urllib.request.Request(url, headers={"User-Agent": "CedarDuet-local-launcher"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def _manifest_sha256(manifest: bytes, filename: str) -> str | None:
    try:
        text = manifest.decode("utf-8")
    except UnicodeDecodeError:
        return None
    for raw_line in text.splitlines():
        parts = raw_line.strip().split()
        if len(parts) == 2 and parts[1].lstrip("*") == filename:
            digest = parts[0].lower()
            if len(digest) == 64 and all(character in "0123456789abcdef" for character in digest):
                return digest
    return None


def install_windows_release_wheel(python: Path, filename: str) -> tuple[bool, str]:
    try:
        manifest = _download_release_asset("SHA256SUMS.txt")
        expected = _manifest_sha256(manifest, filename)
        if expected is None:
            return False, f"Release 校验清单中没有当前 Python 对应的 {filename}"
        wheel = _download_release_asset(filename)
    except (OSError, ValueError, urllib.error.URLError) as exc:
        return False, f"无法下载官方预编译 wheel：{exc}"

    actual = hashlib.sha256(wheel).hexdigest()
    if not hmac.compare_digest(actual, expected):
        raise LocalSetupError(
            f"官方预编译 wheel 的 SHA256 校验失败（{filename}）；为安全起见已停止安装。"
        )

    try:
        with tempfile.TemporaryDirectory(prefix="cedarduet-pymahjong-wheel-") as temporary:
            wheel_path = Path(temporary) / filename
            wheel_path.write_bytes(wheel)
            subprocess.run(
                [
                    str(python),
                    "-m",
                    "pip",
                    "install",
                    "--no-deps",
                    "--force-reinstall",
                    str(wheel_path),
                ],
                cwd=PROJECT_ROOT,
                check=True,
            )
    except (OSError, subprocess.CalledProcessError) as exc:
        return False, f"官方预编译 wheel 下载并校验成功，但 pip 安装失败：{exc}"
    return True, ""


def cleanup_pymahjong_build_artifacts() -> None:
    shutil.rmtree(PYMAHJONG_SOURCE_DIR / "build", ignore_errors=True)
    for path in PYMAHJONG_SOURCE_DIR.glob("*.egg-info"):
        if path.is_dir():
            shutil.rmtree(path, ignore_errors=True)
        else:
            try:
                path.unlink()
            except FileNotFoundError:
                pass


def _pymahjong_copy_ignore(_directory: str, names: list[str]) -> set[str]:
    ignored = {"build", "__pycache__"}
    ignored.update(name for name in names if name.endswith(".egg-info"))
    return ignored.intersection(names)


def install_pymahjong_from_source(python: Path) -> None:
    cleanup_pymahjong_build_artifacts()
    build_tmp = VENV_DIR / "_build_tmp"
    build_tmp.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["TMP"] = str(build_tmp)
    env["TEMP"] = str(build_tmp)
    env["TMPDIR"] = str(build_tmp)
    try:
        with tempfile.TemporaryDirectory(prefix="cedarduet-pymahjong-source-", dir=build_tmp) as temporary:
            source_copy = Path(temporary) / "pymahjonggb"
            shutil.copytree(PYMAHJONG_SOURCE_DIR, source_copy, ignore=_pymahjong_copy_ignore)
            subprocess.run(
                [
                    str(python), "-m", "pip", "install", "--no-cache-dir", "--no-deps", "--force-reinstall",
                    str(source_copy),
                ],
                cwd=PROJECT_ROOT,
                env=env,
                check=True,
            )
    finally:
        shutil.rmtree(build_tmp, ignore_errors=True)
        cleanup_pymahjong_build_artifacts()


def install_pymahjong_dependency(python: Path) -> None:
    fingerprint = pymahjong_requirements_fingerprint()
    if pymahjong_importable(python) and (
        _stamp_matches(PYMAHJONG_STAMP_PATH, fingerprint) or not PYMAHJONG_STAMP_PATH.exists()
    ):
        if not PYMAHJONG_STAMP_PATH.exists():
            PYMAHJONG_STAMP_PATH.write_text(fingerprint + "\n", encoding="ascii")
        cleanup_pymahjong_build_artifacts()
        return

    info = target_python_info(python)
    wheel_filename = windows_wheel_filename(info)
    wheel_failure = ""
    installed = False
    if wheel_filename:
        _print_console(f"正在安装官方预编译 PyMahjongGB wheel：{wheel_filename}")
        installed, wheel_failure = install_windows_release_wheel(python, wheel_filename)
        if wheel_failure:
            _print_console(f"预编译 wheel 不可用：{wheel_failure}")
    elif info.get("platform") == "win32":
        wheel_failure = (
            "官方 wheel 仅覆盖 Windows x64 CPython 3.10/3.11/3.12/3.13；"
            "当前解释器不匹配"
        )
        _print_console(f"预编译 wheel 不可用：{wheel_failure}")

    if not installed:
        _print_console("正在从 vendored 原始源码构建 PyMahjongGB（构建目录使用系统临时目录）…")
        try:
            install_pymahjong_from_source(python)
        except (OSError, subprocess.CalledProcessError) as exc:
            if info.get("platform") == "win32":
                prefix = f"{wheel_failure}；" if wheel_failure else ""
                detail = (
                    f"{prefix}源码回退构建失败。请安装 Microsoft C++ Build Tools 14+，"
                    "勾选“使用 C++ 的桌面开发”和 Windows SDK 后重试。"
                    "普通 Web/MCP 依赖已经独立安装，不会被本次失败回滚。"
                )
            elif info.get("platform") == "darwin":
                detail = (
                    "PyMahjongGB 源码构建失败。请先安装 Xcode Command Line Tools"
                    "（xcode-select --install）。普通 Web/MCP 依赖已安装。"
                )
            else:
                detail = (
                    "PyMahjongGB 源码构建失败。请安装 C++ 编译器和 Python 开发头文件"
                    "（如 g++/build-essential/python3-dev）。普通 Web/MCP 依赖已安装。"
                )
            raise LocalSetupError(detail) from exc

    if not pymahjong_importable(python):
        raise LocalSetupError("PyMahjongGB 安装结束，但 MahjongGB 导入检查失败")
    PYMAHJONG_STAMP_PATH.write_text(fingerprint + "\n", encoding="ascii")
    cleanup_pymahjong_build_artifacts()


def install_dependencies(python: Path) -> None:
    install_core_dependencies(python)
    install_pymahjong_dependency(python)


def resolve_node_binary() -> str:
    configured = os.getenv("DUEL_NODE_BINARY", "").strip()
    candidate = configured or shutil.which("node")
    if not candidate:
        raise LocalSetupError(
            "未找到 Node.js。请安装 Node.js，或将 DUEL_NODE_BINARY 指向 node/node.exe；"
            "象棋、国际象棋、军棋和围棋不会使用降级规则。"
        )
    path = Path(candidate).expanduser()
    if path.is_absolute() and not path.is_file():
        raise LocalSetupError(f"DUEL_NODE_BINARY 不存在：{path}")
    try:
        completed = subprocess.run(
            [str(path), "--version"], capture_output=True, text=True, timeout=10, check=False
        )
    except OSError as exc:
        raise LocalSetupError(f"无法启动 Node.js：{exc}") from exc
    if completed.returncode != 0:
        raise LocalSetupError(f"Node.js 版本检查失败：{completed.stderr.strip()}")
    return str(path.resolve()) if path.is_absolute() else str(Path(shutil.which(str(path)) or str(path)).resolve())


def check_node_bridges(node: str) -> None:
    for name, bridge, request in BRIDGE_PROBES:
        try:
            completed = subprocess.run(
                [node, str(bridge)],
                cwd=PROJECT_ROOT,
                input=json.dumps(request, ensure_ascii=False),
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=15,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise LocalSetupError(f"{name} Node bridge 无法运行：{exc}") from exc
        try:
            response = json.loads(completed.stdout)
        except json.JSONDecodeError as exc:
            raise LocalSetupError(f"{name} Node bridge 返回了无效 JSON") from exc
        if completed.returncode != 0 or not isinstance(response, dict) or not response.get("ok"):
            detail = response.get("error") if isinstance(response, dict) else completed.stderr.strip()
            raise LocalSetupError(f"{name} Node bridge 自检失败：{detail or '未知错误'}")


def local_port() -> int:
    raw = os.getenv("DUEL_LOCAL_PORT", "8772")
    try:
        port = int(raw)
    except ValueError as exc:
        raise LocalSetupError("DUEL_LOCAL_PORT 必须是 1–65535 的整数") from exc
    if not 1 <= port <= 65535:
        raise LocalSetupError("DUEL_LOCAL_PORT 必须是 1–65535 的整数")
    return port


def runtime_environment(node: str, port: int) -> dict[str, str]:
    env = os.environ.copy()
    env["DUEL_NODE_BINARY"] = node
    env["DUEL_LOCAL_DB_PATH"] = str(LOCAL_DATABASE)
    env["DUEL_LOCAL_PERSONAS_DIR"] = str(LOCAL_PERSONAS)
    env["DUEL_LOCAL_BASE_URL"] = f"http://127.0.0.1:{port}"
    env["PYTHONPATH"] = os.pathsep.join(
        [str(PROJECT_ROOT), *([env["PYTHONPATH"]] if env.get("PYTHONPATH") else [])]
    )
    return env


def prepare() -> tuple[Path, str, int, dict[str, str]]:
    require_supported_python()
    load_local_env()
    cleanup_pymahjong_build_artifacts()
    current_python = Path(sys.executable)
    if (
        os.getenv("DUEL_USE_CURRENT_PYTHON") == "1"
        and core_dependencies_importable(current_python)
        and modules_importable(current_python, ("MahjongGB",))
    ):
        python = current_python
    else:
        python = ensure_venv()
        install_dependencies(python)
    node = resolve_node_binary()
    check_node_bridges(node)
    port = local_port()
    return python, node, port, runtime_environment(node, port)


MCP_AI_PRESETS = {
    "default": ("cedarduet", "local-ai"),
    "codex": ("cedarduet_codex", "mcp-codex"),
    "antigravity": ("cedarduet_antigravity", "mcp-antigravity"),
}


def _mcp_server_entry(python: Path, env: dict[str, str], ai_id: str | None = None) -> dict[str, object]:
    entry_env = {
        "PYTHONPATH": str(PROJECT_ROOT),
        "DUEL_LOCAL_BASE_URL": env["DUEL_LOCAL_BASE_URL"],
    }
    if ai_id and ai_id != "local-ai":
        entry_env["DUEL_LOCAL_AI_ID"] = ai_id
    return {
        # Keep the venv entry point itself: on POSIX it is commonly a
        # symlink, and resolving it would silently select system Python.
        "command": str(python.absolute()),
        "args": ["-m", "app.local_mcp"],
        "env": entry_env,
    }


def mcp_config(
    python: Path,
    env: dict[str, str],
    *,
    ai_id: str | None = None,
    server_name: str = "cedarduet",
) -> dict[str, object]:
    return {
        "mcpServers": {
            server_name: _mcp_server_entry(python, env, ai_id=ai_id),
        }
    }


def _toml_single_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def codex_mcp_toml(
    python: Path,
    env: dict[str, str],
    *,
    ai_id: str = "mcp-codex",
    server_name: str = "cedarduet_codex",
) -> str:
    entry = _mcp_server_entry(python, env, ai_id=ai_id)
    lines = [
        f"[mcp_servers.{server_name}]",
        f"command = {_toml_single_quote(str(entry['command']))}",
        "args = [" + ", ".join(_toml_single_quote(arg) for arg in entry["args"]) + "]",
        "",
        f"[mcp_servers.{server_name}.env]",
    ]
    for key, value in entry["env"].items():
        lines.append(f"{key} = {_toml_single_quote(str(value))}")
    return "\n".join(lines)


def wait_until_healthy(process: subprocess.Popen, url: str, timeout: float = 30.0, health_path: str = "/health") -> None:
    deadline = time.monotonic() + timeout
    last_error = "尚未响应"
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise LocalSetupError(f"本地 gateway 提前退出，退出码 {process.returncode}")
        try:
            with urllib.request.urlopen(f"{url}{health_path}", timeout=1) as response:
                if response.status == 200:
                    return
        except (OSError, urllib.error.URLError) as exc:
            last_error = str(exc)
        time.sleep(0.2)
    raise LocalSetupError(f"本地 gateway 在 {timeout:g} 秒内未就绪：{last_error}")


def stop_web_process(process: subprocess.Popen | None) -> None:
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def run_web(
    python: Path, port: int, env: dict[str, str], open_browser: bool
) -> int:
    frontend = PROJECT_ROOT / "frontend"
    draw_guess = PROJECT_ROOT / "draw_guess"
    npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
    if npm is None:
        raise LocalSetupError("启动 React 前端需要 Node.js 和 npm")
    try:
        for package in (frontend, draw_guess):
            if not (package / "node_modules" / ".package-lock.json").is_file():
                subprocess.run([npm, "ci"], cwd=package, env=env, check=True)
        subprocess.run([npm, "run", "build"], cwd=frontend, env=env, check=True)
    except subprocess.CalledProcessError as exc:
        raise LocalSetupError("React 前端安装或构建失败，请检查 npm 输出") from exc
    url = env["DUEL_LOCAL_BASE_URL"]
    _print_console(f"本地数据库：{LOCAL_DATABASE}")
    _print_console(f"浏览器地址：{url}/")
    _print_console("MCP 配置：")
    _print_console(json.dumps(mcp_config(python, env), ensure_ascii=False, indent=2))
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        ai_port = reservation.getsockname()[1]
    env = dict(env)
    env["DUEL_DRAW_GUESS_BASE_URL"] = f"http://127.0.0.1:{ai_port}"
    env["DUEL_SHARED_AI_ENABLED"] = "1"
    env.setdefault("DUEL_NPC_PROVIDER", "shared_ai")
    env["DRAW_GUESS_DATA_DIR"] = str(draw_guess / ".local")
    ai_env = {**env, "PORT": str(ai_port)}
    ai_process = None
    process = None
    try:
        ai_process = subprocess.Popen(
            [env["DUEL_NODE_BINARY"], "--env-file-if-exists=.env", "server.mjs"],
            cwd=draw_guess, env=ai_env,
        )
        wait_until_healthy(ai_process, env["DUEL_DRAW_GUESS_BASE_URL"], health_path="/api/health")
        process = subprocess.Popen(
            [
                str(python), "-m", "uvicorn", "app.local_gateway:app",
                "--host", "127.0.0.1", "--port", str(port), "--workers", "1",
            ],
            cwd=PROJECT_ROOT,
            env=env,
        )
        wait_until_healthy(process, url)
        if open_browser:
            webbrowser.open(f"{url}/")
        return process.wait()
    except KeyboardInterrupt:
        return 130
    finally:
        stop_web_process(process)
        stop_web_process(ai_process)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="CedarDuet standalone local launcher")
    parser.add_argument(
        "command", nargs="?", default="web", choices=("web", "setup", "doctor", "mcp-config")
    )
    parser.add_argument("--no-browser", action="store_true", help="启动 Web 但不自动打开浏览器")
    parser.add_argument(
        "--ai",
        choices=("default", "codex", "antigravity", "all"),
        default="default",
        help="生成指定 MCP 客户端身份的配置（default=local-ai，codex=mcp-codex，antigravity=mcp-antigravity）",
    )
    parser.add_argument(
        "--format",
        choices=("json", "toml"),
        default="json",
        help="mcp-config 输出格式（json 适用于 Antigravity 等，toml 适用于 Codex）",
    )
    return parser.parse_args()


def _format_mcp_config_output(
    python: Path, env: dict[str, str], ai: str, output_format: str
) -> str:
    if ai == "all":
        antigravity_name, antigravity_id = MCP_AI_PRESETS["antigravity"]
        codex_name, codex_id = MCP_AI_PRESETS["codex"]
        json_block = json.dumps(
            mcp_config(python, env, ai_id=antigravity_id, server_name=antigravity_name),
            ensure_ascii=False,
            indent=2,
        )
        toml_block = codex_mcp_toml(
            python, env, ai_id=codex_id, server_name=codex_name
        )
        return f"# Antigravity (~/.gemini/antigravity/mcp_config.json)\n{json_block}\n\n# Codex (~/.codex/config.toml)\n{toml_block}"
    server_name, ai_id = MCP_AI_PRESETS[ai]
    if output_format == "toml":
        return codex_mcp_toml(python, env, ai_id=ai_id, server_name=server_name)
    return json.dumps(
        mcp_config(python, env, ai_id=ai_id, server_name=server_name),
        ensure_ascii=False,
        indent=2,
    )


def main() -> int:
    args = parse_args()
    try:
        python, node, _port, env = prepare()
        if args.command == "web":
            return run_web(python, _port, env, not args.no_browser)
        if args.command == "mcp-config":
            ai = getattr(args, "ai", "default")
            output_format = getattr(args, "format", "json")
            _print_console(_format_mcp_config_output(python, env, ai, output_format))
        else:
            _print_console(f"Python：{python}")
            _print_console(f"Node：{node}")
            _print_console("PyMahjongGB：可导入")
            _print_console("四个 Node bridge：通过")
        return 0
    except LocalSetupError as exc:
        _print_console(f"错误：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
