#!/bin/bash
# 英语学习日记 — 启动脚本
# 双击运行即可

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"
LOG="$HOME/英语学习日记_错误日志.txt"
VENV_DIR="$APP_DIR/.venv"
VENV_PY="$VENV_DIR/bin/python"

echo "=============================" >> "$LOG"
echo "启动时间: $(date)" >> "$LOG"

# ── 找到支持 tkinter 的 Python ──────────────────────
find_python() {
  for py in \
    /opt/homebrew/bin/python3 \
    /usr/local/bin/python3 \
    /opt/homebrew/bin/python3.12 \
    /opt/homebrew/bin/python3.11 \
    /opt/homebrew/bin/python3.10 \
    /usr/local/bin/python3.12 \
    /usr/local/bin/python3.11 \
    $(which python3 2>/dev/null) \
    python3
  do
    if "$py" -c "import tkinter" 2>/dev/null; then
      echo "$py"
      return 0
    fi
  done
  return 1
}

if [ -x "$VENV_PY" ] && "$VENV_PY" -c "import tkinter" >/dev/null 2>&1; then
  PYTHON="$VENV_PY"
else
  SYSTEM_PYTHON=$(find_python)

  if [ -z "$SYSTEM_PYTHON" ]; then
    echo "❌ 未找到带 tkinter 的 Python" >> "$LOG"
    osascript -e 'display dialog "未找到支持 tkinter 的 Python。\n\n请安装 Python：\nhttps://www.python.org/downloads/\n\n或用 Homebrew：\nbrew install python-tk" buttons {"确定"} default button 1 with title "英语学习日记 — 启动失败"'
    exit 1
  fi

  if [ ! -x "$VENV_PY" ]; then
    echo "📦 正在创建应用独立环境: $VENV_DIR" >> "$LOG"
    if ! "$SYSTEM_PYTHON" -m venv "$VENV_DIR" 2>> "$LOG"; then
      osascript -e "display dialog \"无法创建应用独立环境。\n\n错误日志已保存到：\n$LOG\" buttons {\"确定\"} default button 1 with title \"英语学习日记 — 启动失败\""
      exit 1
    fi
  fi

  PYTHON="$VENV_PY"
fi

echo "✅ 使用 Python: $PYTHON ($($PYTHON --version 2>&1))" >> "$LOG"

# ── 检查 customtkinter 依赖 ──────────────────────────
if ! "$PYTHON" -c "import customtkinter" 2>> "$LOG"; then
  echo "📦 正在安装 customtkinter 到应用独立环境" >> "$LOG"
  if ! "$PYTHON" -m pip install customtkinter 2>> "$LOG"; then
    echo "❌ 安装 customtkinter 失败" >> "$LOG"
    osascript -e "display dialog \"无法在应用独立环境中安装 customtkinter。\n\n请先在终端执行：\n$PYTHON -m pip install customtkinter\n\n错误日志已保存到：\n$LOG\" buttons {\"确定\"} default button 1 with title \"英语学习日记 — 缺少依赖\""
    exit 1
  fi
fi

echo "✅ customtkinter 已就绪" >> "$LOG"

# ── 启动应用 ─────────────────────────────────────────
echo "🚀 正在启动英语学习日记..."
$PYTHON 英语学习日记.py 2>> "$LOG"
STATUS=$?

if [ $STATUS -ne 0 ]; then
  osascript -e "display dialog \"App 启动失败，错误日志已保存到：\n$LOG\" buttons {\"确定\"} default button 1 with title \"英语学习日记 — 错误\""
fi
