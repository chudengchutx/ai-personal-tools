#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
英语学习日记 v1.2
- 去掉侧边栏搜索框
- 解析器支持 markdown 格式
- 朗读 Tab：仅英文 + 中文翻译 + 重点解析，去掉复制Markdown按钮
- 触摸板滚动修复
- 新增「总结」Tab（Day总结 + 特别提醒）
- 必记解析重写（待真实格式后再细调）
"""

import customtkinter as ctk
import sqlite3
import re
import os
import json
import sys
import base64
import subprocess
import tempfile
import threading
import uuid
import urllib.request
import urllib.error
from datetime import datetime
from tkinter import messagebox

ctk.set_appearance_mode("light")
ctk.set_default_color_theme("blue")

DB_PATH  = os.path.expanduser("~/英语学习日记.db")
APP_DIR  = os.path.dirname(os.path.abspath(__file__))
TTS_CONFIG_PATH = os.path.join(APP_DIR, "tts_config.json")
VOLCENGINE_TTS_URL = "https://openspeech.bytedance.com/api/v1/tts"
DEFAULT_TTS_VOICE = "BV511_streaming"
ACCENT   = "#4A9EFF"
BG       = "#F5F5F7"
WHITE    = "white"
RED_TXT  = "#CC3333"
GRN_TXT  = "#1A7F3C"
GRAY     = "#888888"


def normalize_date(date_str: str) -> str:
    text = (date_str or "").strip()
    if not text:
        return datetime.now().strftime("%Y-%m-%d")

    normalized = (text.replace("年", "-")
                      .replace("月", "-")
                      .replace("日", "")
                      .replace("/", "-")
                      .replace(".", "-"))
    try:
        dt = datetime.strptime(normalized, "%Y-%m-%d")
    except ValueError as exc:
        raise ValueError("日期格式应为 YYYY-MM-DD，例如 2026-04-10") from exc
    return dt.strftime("%Y-%m-%d")


def load_tts_config():
    config = {
        "provider": "system",
        "app_id": "",
        "access_token": "",
        "voice_type": DEFAULT_TTS_VOICE,
        "cluster": "volcano_tts",
        "speed_ratio": 1.0,
    }

    if os.path.exists(TTS_CONFIG_PATH):
        try:
            with open(TTS_CONFIG_PATH, "r", encoding="utf-8") as f:
                file_config = json.load(f)
            if isinstance(file_config, dict):
                for key in config:
                    value = file_config.get(key)
                    if value not in (None, ""):
                        config[key] = value
        except Exception:
            pass

    env_mapping = {
        "app_id": os.environ.get("VOLCENGINE_TTS_APP_ID"),
        "access_token": os.environ.get("VOLCENGINE_TTS_ACCESS_TOKEN"),
        "voice_type": os.environ.get("VOLCENGINE_TTS_VOICE_TYPE"),
        "cluster": os.environ.get("VOLCENGINE_TTS_CLUSTER"),
        "provider": os.environ.get("ENGLISH_DIARY_TTS_PROVIDER"),
        "speed_ratio": os.environ.get("VOLCENGINE_TTS_SPEED_RATIO"),
    }
    for key, value in env_mapping.items():
        if value not in (None, ""):
            config[key] = value

    try:
        config["speed_ratio"] = float(config.get("speed_ratio", 1.0))
    except (TypeError, ValueError):
        config["speed_ratio"] = 1.0

    if config.get("app_id") and config.get("access_token"):
        config["provider"] = "volcengine"
    else:
        config["provider"] = "system"

    return config


def bind_scroll_wheel(scrollable_frame):
    canvas = (getattr(scrollable_frame, "_parent_canvas", None)
              or getattr(scrollable_frame, "_canvas", None))
    if canvas is None:
        return

    def _units_from_delta(delta):
        magnitude = abs(int(delta))
        if magnitude >= 60:
            units = max(1, round(magnitude / 60))
        else:
            units = max(1, round(magnitude / 3))
        units = min(units, 6)
        return -units if delta > 0 else units

    def _on_mousewheel(event):
        delta = getattr(event, "delta", 0)
        if not delta:
            return None
        canvas.yview_scroll(_units_from_delta(delta), "units")
        return "break"

    def _bind_tree(widget):
        cls_name = type(widget).__name__.lower()
        if "scrollbar" not in cls_name:
            already_bound = getattr(widget, "_diary_mousewheel_bound", False)
            if not already_bound:
                try:
                    widget.bind("<MouseWheel>", _on_mousewheel, add="+")
                    widget._diary_mousewheel_bound = True
                except Exception:
                    pass
        for child in widget.winfo_children():
            _bind_tree(child)

    _bind_tree(scrollable_frame)
    if not getattr(canvas, "_diary_mousewheel_bound", False):
        try:
            canvas.bind("<MouseWheel>", _on_mousewheel, add="+")
            canvas._diary_mousewheel_bound = True
        except Exception:
            pass

    root = scrollable_frame.winfo_toplevel()
    if not hasattr(root, "_diary_scroll_registry"):
        root._diary_scroll_registry = {}

        def _root_mousewheel(event):
            try:
                pointer_x = getattr(event, "x_root", 0) or root.winfo_pointerx()
                pointer_y = getattr(event, "y_root", 0) or root.winfo_pointery()
            except Exception:
                return None

            for frame, target_canvas in list(root._diary_scroll_registry.items()):
                try:
                    if not frame.winfo_exists():
                        del root._diary_scroll_registry[frame]
                        continue
                    rx, ry = frame.winfo_rootx(), frame.winfo_rooty()
                    rw, rh = frame.winfo_width(), frame.winfo_height()
                    if not (rx <= pointer_x <= rx + rw and ry <= pointer_y <= ry + rh):
                        continue
                    delta = getattr(event, "delta", 0)
                    if not delta or target_canvas.yview() == (0.0, 1.0):
                        return None
                    if sys.platform == "darwin":
                        units = -int(delta)
                    else:
                        units = int(-delta / 120) or (-1 if delta > 0 else 1)
                    target_canvas.yview_scroll(units, "units")
                    return "break"
                except Exception:
                    continue
            return None

        root.bind_all("<MouseWheel>", _root_mousewheel, add="+")

    root._diary_scroll_registry[scrollable_frame] = canvas


def bind_adaptive_wrap(container, label, padding=40, min_wrap=260):
    def _update_wrap(_event=None):
        try:
            if not container.winfo_exists() or not label.winfo_exists():
                return
            width = container.winfo_width()
            if width <= 1:
                return
            label.configure(wraplength=max(min_wrap, width - padding))
        except Exception:
            pass

    container.bind("<Configure>", _update_wrap, add="+")
    label.after(0, _update_wrap)


# ─────────────────────────────────────────────────────
#  数据库
# ─────────────────────────────────────────────────────
def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            day_number INTEGER, date TEXT,
            score TEXT, summary_notes TEXT,
            today_must TEXT,
            confusion_notes TEXT,
            special_notes TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS sentences (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER, sentence_num INTEGER,
            original TEXT, corrected TEXT, key_corrections TEXT
        );
        CREATE TABLE IF NOT EXISTS expressions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER, expression TEXT, meaning TEXT, example TEXT
        );
        CREATE TABLE IF NOT EXISTS essays (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id INTEGER,
            english_text TEXT, chinese_translation TEXT, expression_analysis TEXT
        );
    """)
    # 兼容旧版本：补充新列（如果不存在）
    for column_sql in (
        "ALTER TABLE sessions ADD COLUMN today_must TEXT",
        "ALTER TABLE sessions ADD COLUMN confusion_notes TEXT",
    ):
        try:
            conn.execute(column_sql)
            conn.commit()
        except Exception:
            pass
    return conn


# ─────────────────────────────────────────────────────
#  解析器
# ─────────────────────────────────────────────────────
class SessionParser:

    # ── 公开入口 ──────────────────────────────────────
    def parse(self, raw: str, date: str) -> dict:
        # 同时保留原文和去 markdown 版本，分别用于不同字段
        t = self._strip_md(raw)
        return {
            "day_number":    self._day(t),
            "date":          date,
            "score":         self._score(t),
            "summary_notes": self._summary(t),
            "today_must":    self._today_must(t),
            "confusion_notes": self._confusions(t),
            "special_notes": self._special(t),
            "sentences":     self._sentences(t),
            "expressions":   self._expressions(t),
            "essay":         self._essay(t),
        }

    # ── Markdown 预处理 ───────────────────────────────
    def _strip_md(self, t: str) -> str:
        """去掉 markdown 标记，保留文本结构"""
        # 删除删除线 ~~text~~
        t = re.sub(r'~~(.+?)~~', r'\1', t)
        # 粗体 / 斜体（顺序：先处理三星，再双星，再单星）
        t = re.sub(r'\*\*\*(.+?)\*\*\*', r'\1', t, flags=re.DOTALL)
        t = re.sub(r'\*\*(.+?)\*\*',     r'\1', t, flags=re.DOTALL)
        t = re.sub(r'__(.+?)__',         r'\1', t, flags=re.DOTALL)
        # 标题 ## → 去掉 #
        t = re.sub(r'^#{1,6}\s+', '', t, flags=re.MULTILINE)
        # blockquote > → 去掉
        t = re.sub(r'^>\s?', '', t, flags=re.MULTILINE)
        # markdown 列表符号（行首的 - 或 *）→ 统一为 •
        t = re.sub(r'^[ \t]*[-\*]\s+', '• ', t, flags=re.MULTILINE)
        # 行内单星斜体（慎处理，放在列表处理之后）
        t = re.sub(r'\*([^*\n]+?)\*', r'\1', t)
        # 删除行内代码
        t = re.sub(r'`(.+?)`', r'\1', t)
        # 删除分割线
        t = re.sub(r'^[-\*_]{3,}\s*$', '', t, flags=re.MULTILINE)
        # markdown 表格行（含 | 字符的行，通常是总结表格）保留内容，去掉 |
        t = re.sub(r'^\|(.+)\|$', lambda m: m.group(1).replace('|', '  '), t, flags=re.MULTILINE)
        t = re.sub(r'^\|[-:\s|]+\|$', '', t, flags=re.MULTILINE)  # 删除表格分隔行
        return t

    # ── 天数 ──────────────────────────────────────────
    def _day(self, t):
        m = re.search(r'Day\s*(\d+)', t, re.IGNORECASE)
        return int(m.group(1)) if m else None

    # ── 评分 ──────────────────────────────────────────
    def _score(self, t):
        m = re.search(r'[⭐★✨]{1,5}', t)
        return m.group(0) if m else ""

    # ── 总结 ──────────────────────────────────────────
    def _summary(self, t):
        m = re.search(
            r'(?:📊\s*)?(?:Day\s*\d+\s*总结|今日总结)[：:]?\s*(.*?)(?=(?:今天|今日)的?\s*(?:\d+\s*个)?必记[点项]?|易混淆(?:词对)?[：:]?|必记[（(]|(?:📖\s*)?Day\s*\d+\s*·\s*朗读短文|朗读短文|\Z)',
            t, re.DOTALL | re.IGNORECASE)
        return m.group(1).strip() if m else ""

    # ── 今天的N个必记 ─────────────────────────────────
    def _today_must(self, t):
        m = re.search(
            r'(?:今天|今日)的?\s*(?:\d+\s*个)?必记[点项]?[：:]?\s*(.*?)(?=易混淆(?:词对)?[：:]?|必记[（(]|(?:📖\s*)?Day\s*\d+\s*·\s*朗读短文|朗读短文|\Z)',
            t, re.DOTALL | re.IGNORECASE)
        return m.group(1).strip() if m else ""

    # ── 易混淆 ────────────────────────────────────────
    def _confusions(self, t):
        m = re.search(
            r'易混淆(?:词对)?[：:]?\s*(.*?)(?=(?:📖\s*)?Day\s*\d+\s*·\s*朗读短文|朗读短文|特别提醒|Keep going|\Z)',
            t, re.DOTALL | re.IGNORECASE)
        return m.group(1).strip() if m else ""

    # ── 特别提醒 ──────────────────────────────────────
    def _special(self, t):
        STOP = r'(?=\n\n|Keep going|---|Day\s*\d+\s*总结|朗读短文|\Z)'
        for pat in [
            # "⚠️ 今天特别提醒你..." — 整行（最精确）
            r'⚠️[^\n]*今天特别提醒([^\n]+)',
            # "特别提醒：内容" 单行/多行，遇到空行停止
            r'特别提醒[你我]?[^\n]*[：:]\s*(.+?)' + STOP,
            # 通用 ⚠️ 行
            r'⚠️\s*([^\n]+)',
        ]:
            m = re.search(pat, t, re.DOTALL)
            if m:
                result = m.group(1).strip()
                if result:
                    return result
        return ""

    # ── 三句话 ───────────────────────────────────────
    def _sentences(self, t):
        results = []
        # 按"句子N"分块（向前看，不消耗）
        blocks = re.split(r'(?=句子\s*[123１２３])', t)
        for block in blocks:
            if not re.match(r'\s*句子\s*[123１２３]', block):
                continue
            s = {}
            # 支持"你写的"或"我写的"；内容可能在同行或下一行
            orig = re.search(
                r'[你我]写的[：:]\s*(.+?)(?=\n纠正版|\n关键纠错|\n句子\s*[123]|Day\s*\d|⚠️|\Z)',
                block, re.DOTALL)
            corr = re.search(
                r'纠正版[：:]\s*(.+?)(?=\n关键纠错|\n句子\s*[123]|Day\s*\d|⚠️|\Z)',
                block, re.DOTALL)
            key = re.search(
                r'关键纠错[：:]\s*(.+?)(?=\n句子\s*[123]|Day\s*\d|⚠️|\Z)',
                block, re.DOTALL)
            # 去掉首尾引号（markdown 中常见）
            def clean(txt):
                return txt.strip().strip('"').strip('"').strip('"').strip()
            if orig: s['original']        = clean(orig.group(1))
            if corr: s['corrected']       = clean(corr.group(1))
            if key:  s['key_corrections'] = key.group(1).strip()
            if s:
                results.append(s)
        return results

    # ── 必记表达 ─────────────────────────────────────
    def _expressions(self, t):
        return []

    # ── 朗读短文 ─────────────────────────────────────
    def _essay(self, t):
        essay = {}
        m_en = re.search(
            r'朗读短文[^\n]*\n+(.*?)(?=(?:🇨🇳\s*)?中文翻译|(?:🔍\s*)?重点表达解析|三句话练习|句子\s*[123]|今日总结|Day\s*\d+\s*总结|学习记录|特别提醒|\Z)',
            t, re.DOTALL)
        if m_en:
            essay['english'] = m_en.group(1).strip()

        m_cn = re.search(
            r'(?:🇨🇳\s*)?中文翻译[：:\n]+(.*?)(?=(?:🔍\s*)?重点表达解析|三句话练习|句子\s*[123]|今日总结|Day\s*\d+\s*总结|学习记录|特别提醒|量感说明|\Z)',
            t, re.DOTALL)
        if m_cn:
            essay['chinese'] = m_cn.group(1).strip()

        m_ana = re.search(
            r'(?:🔍\s*)?重点表达解析[：:\n]+(.*?)(?=三句话练习|句子\s*[123]|今日总结|Day\s*\d+\s*总结|学习记录|特别提醒|量感说明|\Z)',
            t, re.DOTALL)
        if m_ana:
            essay['analysis'] = m_ana.group(1).strip()

        return essay if essay else None

# ─────────────────────────────────────────────────────
#  主应用
# ─────────────────────────────────────────────────────
class DiaryApp(ctk.CTk):

    def __init__(self):
        super().__init__()
        self.title("英语学习日记")
        self.geometry("1160x800")
        self.minsize(860, 580)

        self.conn     = init_db()
        self.parser   = SessionParser()
        self._expr    = []
        self._card_i  = 0
        self._flipped = False
        self._tts     = None
        self._tts_audio_path = None
        self._tts_cancel = threading.Event()
        self._tts_loading = False
        self._tts_config = load_tts_config()

        self._build_ui()
        self._reload_sidebar()

    # ── 整体布局 ─────────────────────────────────────
    def _build_ui(self):
        self.grid_columnconfigure(1, weight=1)
        self.grid_rowconfigure(0, weight=1)

        # 左侧栏
        sb = ctk.CTkFrame(self, width=210, corner_radius=0, fg_color=WHITE)
        sb.grid(row=0, column=0, sticky="nsew")
        sb.grid_propagate(False)
        sb.grid_rowconfigure(2, weight=1)

        ctk.CTkLabel(sb, text="📚 英语学习日记",
                     font=ctk.CTkFont(size=14, weight="bold")
                     ).grid(row=0, column=0, padx=12, pady=(18, 8))

        ctk.CTkButton(sb, text="＋ 添加今日学习",
                      fg_color=ACCENT, hover_color="#3A8EEF",
                      height=32, command=self._open_import
                      ).grid(row=1, column=0, padx=10, pady=(0, 10), sticky="ew")

        self._list_frame = ctk.CTkScrollableFrame(sb, fg_color=WHITE)
        self._list_frame.grid(row=2, column=0, sticky="nsew", padx=4, pady=(0, 6))

        # 右侧主区
        self._main = ctk.CTkFrame(self, corner_radius=0, fg_color=BG)
        self._main.grid(row=0, column=1, sticky="nsew")
        self._main.grid_columnconfigure(0, weight=1)
        self._main.grid_rowconfigure(0, weight=1)
        self._show_empty()

    # ── 侧边栏 ───────────────────────────────────────
    def _reload_sidebar(self):
        for w in self._list_frame.winfo_children():
            w.destroy()
        rows = self.conn.execute(
            "SELECT * FROM sessions ORDER BY day_number DESC").fetchall()
        if not rows:
            ctk.CTkLabel(self._list_frame,
                         text="暂无记录\n点上方按钮添加",
                         font=ctk.CTkFont(size=12), text_color="#AAAAAA"
                         ).pack(pady=20)
            bind_scroll_wheel(self._list_frame)
            return
        for r in rows:
            self._sidebar_card(r)
        bind_scroll_wheel(self._list_frame)

    def _sidebar_card(self, row):
        sid  = row['id']
        card = ctk.CTkFrame(self._list_frame, fg_color=WHITE,
                             corner_radius=8, cursor="hand2")
        card.pack(fill="x", padx=4, pady=3)

        score_txt = f"  {row['score']}" if row['score'] else ""
        top = ctk.CTkLabel(card,
                            text=f"Day {row['day_number']}{score_txt}",
                            font=ctk.CTkFont(size=13, weight="bold"))
        top.pack(anchor="w", padx=10, pady=(8, 1))

        bot = ctk.CTkLabel(card, text=row['date'] or "",
                            font=ctk.CTkFont(size=11), text_color="#AAAAAA")
        bot.pack(anchor="w", padx=10, pady=(0, 6))

        del_btn = ctk.CTkButton(card, text="×", width=22, height=22,
                                 fg_color="transparent", text_color="#CCCCCC",
                                 hover_color="#FFEEEE",
                                 font=ctk.CTkFont(size=15),
                                 command=lambda s=sid: self._delete_day(s))
        del_btn.place(relx=1.0, rely=0.0, anchor="ne", x=-4, y=4)

        for w in (card, top, bot):
            w.bind("<Button-1>", lambda e, s=sid: self._show_session(s))

    def _delete_day(self, sid):
        row = self.conn.execute(
            "SELECT day_number, date FROM sessions WHERE id=?", (sid,)).fetchone()
        if not row:
            return
        ok = messagebox.askyesno(
            "删除确认",
            f"确定删除 Day {row['day_number']}（{row['date']}）？\n此操作不可撤销。")
        if not ok:
            return
        c = self.conn.cursor()
        for tbl in ("sentences", "expressions", "essays"):
            c.execute(f"DELETE FROM {tbl} WHERE session_id=?", (sid,))
        c.execute("DELETE FROM sessions WHERE id=?", (sid,))
        self.conn.commit()
        self._reload_sidebar()
        self._show_empty()

    # ── 右侧主区 ──────────────────────────────────────
    def _show_empty(self):
        self._clear_main()
        ctk.CTkLabel(self._main,
                     text="选择左侧的学习日记\n或点击「添加今日学习」",
                     font=ctk.CTkFont(size=15), text_color="#BBBBBB"
                     ).place(relx=0.5, rely=0.5, anchor="center")

    def _clear_main(self):
        self._stop_tts()
        for w in self._main.winfo_children():
            w.destroy()

    def _copy_text(self, text, button=None):
        content = (text or "").strip()
        if not content:
            return
        self.clipboard_clear()
        self.clipboard_append(content)
        self.update_idletasks()
        if button and button.winfo_exists():
            button.configure(text="已复制")
            self.after(1200, lambda b=button: b.winfo_exists() and b.configure(text="复制"))

    def _add_copy_button(self, parent, text_provider, x=-16, y=12):
        btn = ctk.CTkButton(
            parent, text="复制", width=52, height=24,
            fg_color="#F2F4F7", text_color="#444444", hover_color="#E3E7ED",
            font=ctk.CTkFont(size=11),
            command=lambda: self._copy_text(text_provider(), btn))
        btn.place(relx=1.0, rely=0.0, anchor="ne", x=x, y=y)
        return btn

    def _format_sentence_copy(self, sentence):
        parts = [f"句子 {sentence['sentence_num']}"]
        if sentence['original']:
            parts.append(f"我写的：{sentence['original']}")
        if sentence['corrected']:
            parts.append(f"纠正版：{sentence['corrected']}")
        if sentence['key_corrections']:
            parts.append(f"关键纠错：{sentence['key_corrections']}")
        return "\n\n".join(parts)

    def _current_expr_copy_text(self):
        if not self._expr:
            return ""
        expr = self._expr[self._card_i]
        parts = [expr['expression']]
        if expr['meaning']:
            parts.append(expr['meaning'])
        if expr['example']:
            parts.append(f"例：{expr['example']}")
        return "\n\n".join(parts)

    def _show_session(self, sid):
        c   = self.conn
        ses = c.execute("SELECT * FROM sessions    WHERE id=?", (sid,)).fetchone()
        ess = c.execute("SELECT * FROM essays      WHERE session_id=?", (sid,)).fetchone()
        exp = c.execute("SELECT * FROM expressions WHERE session_id=?", (sid,)).fetchall()
        snt = c.execute("SELECT * FROM sentences   WHERE session_id=? ORDER BY sentence_num",
                        (sid,)).fetchall()

        self._expr    = list(exp)
        self._card_i  = 0
        self._flipped = False

        self._clear_main()
        self._main.grid_rowconfigure(0, weight=0)
        self._main.grid_rowconfigure(1, weight=1)

        # 顶部标题
        hdr = ctk.CTkFrame(self._main, fg_color=WHITE, corner_radius=0, height=56)
        hdr.grid(row=0, column=0, sticky="ew")
        hdr.grid_propagate(False)
        score = f"  {ses['score']}" if ses['score'] else ""
        ctk.CTkLabel(hdr,
                     text=f"Day {ses['day_number']}{score}   ·   {ses['date'] or ''}",
                     font=ctk.CTkFont(size=18, weight="bold")
                     ).pack(side="left", padx=24, pady=14)

        # Tab 区
        tab_root = ctk.CTkFrame(self._main, fg_color=BG, corner_radius=0)
        tab_root.grid(row=1, column=0, sticky="nsew")
        tab_root.grid_columnconfigure(0, weight=1)
        tab_root.grid_rowconfigure(1, weight=1)

        tab_bar = ctk.CTkFrame(tab_root, fg_color=WHITE, height=44, corner_radius=0)
        tab_bar.grid(row=0, column=0, sticky="ew")
        tab_bar.grid_propagate(False)

        self._tab_content = ctk.CTkFrame(tab_root, fg_color=BG, corner_radius=0)
        self._tab_content.grid(row=1, column=0, sticky="nsew")
        self._tab_content.grid_columnconfigure(0, weight=1)
        self._tab_content.grid_rowconfigure(0, weight=1)

        tabs = [
            ("📖 朗读短文", "essay"),
            ("✏️ 三句话练习", "sent"),
            ("📝 今日总结",   "summary"),
        ]
        self._tab_btns = {}
        for name, key in tabs:
            btn = ctk.CTkButton(
                tab_bar, text=name, width=120, height=36,
                fg_color="transparent", text_color="#444444",
                hover_color="#F0F0F0", corner_radius=0,
                command=lambda k=key: self._switch_tab(k, ses, ess, exp, snt))
            btn.pack(side="left", padx=2, pady=4)
            self._tab_btns[key] = btn

        self._switch_tab("essay", ses, ess, exp, snt)

    def _switch_tab(self, key, ses, ess, exp, snt):
        for k, b in self._tab_btns.items():
            b.configure(fg_color=ACCENT if k == key else "transparent",
                        text_color="white" if k == key else "#444444")
        for w in self._tab_content.winfo_children():
            w.destroy()
        self._stop_tts()
        dispatch = {
            "essay":   lambda: self._tab_essay(ess, ses),
            "sent":    lambda: self._tab_sent(snt),
            "summary": lambda: self._tab_summary(ses),
        }
        dispatch[key]()

    # ── Tab：朗读短文 ─────────────────────────────────
    # 只展示：英文 + 中文翻译 + 重点解析
    def _tab_essay(self, ess, ses):
        scroll = ctk.CTkScrollableFrame(
            self._tab_content, fg_color=BG)
        scroll.pack(fill="both", expand=True, padx=20, pady=20)

        if not ess or not ess['english_text']:
            ctk.CTkLabel(scroll, text="暂无朗读短文",
                         font=ctk.CTkFont(size=15), text_color="#AAAAAA").pack(pady=60)
            bind_scroll_wheel(scroll)
            return

        english_text = ess['english_text']

        # 朗读按钮（唯一工具栏按钮）
        toolbar = ctk.CTkFrame(scroll, fg_color="transparent")
        toolbar.pack(fill="x", pady=(0, 12))
        self._tts_btn = ctk.CTkButton(
            toolbar, text="▶  朗读", width=100, height=30,
            fg_color="#34C759", hover_color="#28A745",
            command=lambda: self._toggle_tts(english_text))
        self._tts_btn.pack(side="left")

        def card(icon, title, body, title_color, body_size=15):
            f = ctk.CTkFrame(scroll, fg_color=WHITE, corner_radius=12)
            f.pack(fill="x", pady=(0, 14))
            self._add_copy_button(
                f, lambda t=title, b=body: f"{t}\n\n{b}")
            ctk.CTkLabel(f, text=f"{icon}  {title}",
                         font=ctk.CTkFont(size=12, weight="bold"),
                         text_color=title_color).pack(anchor="w", padx=18, pady=(14, 6))
            body_lbl = ctk.CTkLabel(
                f, text=body,
                font=ctk.CTkFont(size=body_size),
                justify="left", anchor="w", text_color="#1C1C1E")
            body_lbl.pack(fill="x", anchor="w", padx=18, pady=(0, 18))
            bind_adaptive_wrap(f, body_lbl, padding=36, min_wrap=320)

        card("📖", "英文朗读",   english_text,              ACCENT,   17)
        if ess['chinese_translation']:
            card("🇨🇳", "中文翻译", ess['chinese_translation'], GRAY,   14)
        if ess['expression_analysis']:
            card("💎", "重点表达解析", ess['expression_analysis'], "#FF9500", 13)
        bind_scroll_wheel(scroll)

    # ── Tab：必记表达翻卡 ─────────────────────────────
    def _tab_expr(self, exprs):
        self._expr    = list(exprs)
        self._card_i  = 0
        self._flipped = False

        outer = ctk.CTkFrame(self._tab_content, fg_color=BG)
        outer.pack(fill="both", expand=True, padx=50, pady=30)
        outer.grid_columnconfigure(0, weight=1)
        outer.grid_rowconfigure(1, weight=1)

        if not self._expr:
            ctk.CTkLabel(
                outer,
                text="暂无必记表达\n\n可能原因：\n① 内容中没有「必记（复习！）」关键词\n② 请把完整的 Claude 回复发给我，我来修复解析器",
                font=ctk.CTkFont(size=13), text_color="#AAAAAA", justify="center"
            ).place(relx=0.5, rely=0.5, anchor="center")
            return

        self._prog_lbl = ctk.CTkLabel(outer, text="",
                                       font=ctk.CTkFont(size=12), text_color="#AAAAAA")
        self._prog_lbl.grid(row=0, column=0, pady=(0, 8))

        self._flashcard = ctk.CTkFrame(outer, fg_color=WHITE,
                                        corner_radius=18, cursor="hand2")
        self._flashcard.grid(row=1, column=0, sticky="nsew")

        self._front_lbl = ctk.CTkLabel(
            self._flashcard, text="",
            font=ctk.CTkFont(size=28, weight="bold"))
        self._front_lbl.place(relx=0.5, rely=0.38, anchor="center")

        self._back_lbl = ctk.CTkLabel(
            self._flashcard, text="",
            font=ctk.CTkFont(size=15), text_color="#555555",
            justify="center")
        self._back_lbl.place(relx=0.5, rely=0.62, anchor="center")
        bind_adaptive_wrap(self._flashcard, self._back_lbl, padding=120, min_wrap=280)

        self._hint_lbl = ctk.CTkLabel(
            self._flashcard, text="点击翻转看释义",
            font=ctk.CTkFont(size=11), text_color="#CCCCCC")
        self._hint_lbl.place(relx=0.5, rely=0.88, anchor="center")
        self._add_copy_button(self._flashcard, self._current_expr_copy_text, x=-16, y=14)

        for w in (self._flashcard, self._front_lbl,
                  self._back_lbl, self._hint_lbl):
            w.bind("<Button-1>", self._flip)

        nav = ctk.CTkFrame(outer, fg_color="transparent")
        nav.grid(row=2, column=0, pady=(14, 0), sticky="ew")
        ctk.CTkButton(nav, text="← 上一个", width=110,
                      fg_color="#E8E8E8", text_color="#333", hover_color="#D5D5D5",
                      command=self._prev_card).pack(side="left")
        ctk.CTkButton(nav, text="下一个 →", width=110,
                      fg_color=ACCENT, hover_color="#3A8EEF",
                      command=self._next_card).pack(side="right")

        self._render_card()

    def _flip(self, _=None):
        self._flipped = not self._flipped
        self._render_card()

    def _render_card(self):
        if not self._expr:
            return
        e = self._expr[self._card_i]
        self._prog_lbl.configure(text=f"{self._card_i + 1} / {len(self._expr)}")
        if self._flipped:
            self._front_lbl.configure(text=e['expression'], text_color=ACCENT)
            back = e['meaning'] or ""
            if e['example']:
                back += f"\n\n例：{e['example']}"
            self._back_lbl.configure(text=back or "（无释义）")
            self._hint_lbl.configure(text="再翻看正面")
        else:
            self._front_lbl.configure(text=e['expression'], text_color="#1C1C1E")
            self._back_lbl.configure(text="")
            self._hint_lbl.configure(text="点击翻转看释义")

    def _prev_card(self):
        if self._card_i > 0:
            self._card_i -= 1
            self._flipped = False
            self._render_card()

    def _next_card(self):
        if self._card_i < len(self._expr) - 1:
            self._card_i += 1
            self._flipped = False
            self._render_card()

    # ── Tab：三句练习 ──────────────────────────────────
    def _tab_sent(self, sents):
        scroll = ctk.CTkScrollableFrame(self._tab_content, fg_color=BG)
        scroll.pack(fill="both", expand=True, padx=20, pady=20)

        if not sents:
            ctk.CTkLabel(
                scroll,
                text="暂无练习记录\n\n请确认内容中包含「句子1」「句子2」「句子3」",
                font=ctk.CTkFont(size=14), text_color="#AAAAAA", justify="center"
            ).pack(pady=60)
            bind_scroll_wheel(scroll)
            return

        for s in sents:
            f = ctk.CTkFrame(scroll, fg_color=WHITE, corner_radius=12)
            f.pack(fill="x", pady=(0, 14))
            self._add_copy_button(f, lambda sentence=s: self._format_sentence_copy(sentence))

            ctk.CTkLabel(f, text=f"句子 {s['sentence_num']}",
                         font=ctk.CTkFont(size=13, weight="bold")
                         ).pack(anchor="w", padx=18, pady=(14, 8))

            def row(label, text, color):
                if not text:
                    return
                ctk.CTkLabel(f, text=label,
                             font=ctk.CTkFont(size=11, weight="bold"),
                             text_color="#AAAAAA").pack(anchor="w", padx=18)
                body_lbl = ctk.CTkLabel(
                    f, text=text,
                    font=ctk.CTkFont(size=14),
                    justify="left", anchor="w", text_color=color)
                body_lbl.pack(fill="x", anchor="w", padx=18, pady=(2, 12))
                bind_adaptive_wrap(f, body_lbl, padding=36, min_wrap=320)

            row("我写的",  s['original'],        RED_TXT)
            row("纠正版",  s['corrected'],       GRN_TXT)
            row("关键纠错", s['key_corrections'], "#555555")
        bind_scroll_wheel(scroll)

    # ── Tab：总结 ─────────────────────────────────────
    def _tab_summary(self, ses):
        scroll = ctk.CTkScrollableFrame(self._tab_content, fg_color=BG)
        scroll.pack(fill="both", expand=True, padx=20, pady=20)

        def card(icon, title, body, title_color="#555555", body_size=14, bg=WHITE):
            if not body or not body.strip():
                return
            f = ctk.CTkFrame(scroll, fg_color=bg, corner_radius=12)
            f.pack(fill="x", pady=(0, 14))
            self._add_copy_button(
                f, lambda t=title, b=body: f"{t}\n\n{b}")
            ctk.CTkLabel(f, text=f"{icon}  {title}",
                         font=ctk.CTkFont(size=12, weight="bold"),
                         text_color=title_color).pack(anchor="w", padx=18, pady=(14, 6))
            body_lbl = ctk.CTkLabel(
                f, text=body,
                font=ctk.CTkFont(size=body_size),
                justify="left", anchor="w", text_color="#1C1C1E")
            body_lbl.pack(fill="x", anchor="w", padx=18, pady=(0, 18))
            bind_adaptive_wrap(f, body_lbl, padding=36, min_wrap=320)

        has_content = False

        summary = ses['summary_notes'] if ses['summary_notes'] else ""
        today_must = ses['today_must'] if ses['today_must'] else ""
        confusion = ses['confusion_notes'] if 'confusion_notes' in ses.keys() and ses['confusion_notes'] else ""
        special = ses['special_notes'] if ses['special_notes'] else ""

        if summary:
            card("📊", "今日总结", summary, ACCENT, 14)
            has_content = True
        if today_must:
            card("✅", "今天的必记点", today_must, GRN_TXT, 14)
            has_content = True
        if confusion:
            card("🔀", "易混淆", confusion, "#FF9500", 13, "#FFF8EC")
            has_content = True
        elif special:
            card("⚠️", "特别提醒", special, "#FF9500", 13, "#FFF8EC")
            has_content = True

        if not has_content:
            ctk.CTkLabel(scroll, text="暂无今日总结",
                         font=ctk.CTkFont(size=14), text_color="#AAAAAA").pack(pady=60)
        bind_scroll_wheel(scroll)

    # ── 朗读 TTS ──────────────────────────────────────
    def _toggle_tts(self, text):
        if self._tts_loading or (self._tts and self._tts.poll() is None):
            self._stop_tts()
        else:
            self._start_tts(text)

    def _start_tts(self, text):
        self._stop_tts()
        config = self._get_tts_config()
        if config["provider"] == "volcengine":
            self._tts_cancel = threading.Event()
            self._tts_loading = True
            self._set_tts_button_state(is_playing=True)
            threading.Thread(
                target=self._start_volcengine_tts,
                args=(text, config, self._tts_cancel),
                daemon=True
            ).start()
        else:
            self._start_system_tts(text)

    def _get_tts_config(self):
        self._tts_config = load_tts_config()
        return self._tts_config

    def _start_volcengine_tts(self, text, config, cancel_event):
        try:
            audio_path = self._fetch_volcengine_audio(text, config, cancel_event)
            self.after(
                0,
                lambda p=audio_path, txt=text, ev=cancel_event:
                    self._play_downloaded_tts(p, txt, ev)
            )
        except Exception as exc:
            print(f"豆包 TTS 错误: {exc}", file=sys.stderr)
            try:
                self.after(0, lambda txt=text, ev=cancel_event: self._fallback_tts(txt, ev))
            except RuntimeError:
                pass

    def _fetch_volcengine_audio(self, text, config, cancel_event):
        if cancel_event.is_set():
            raise RuntimeError("TTS 已取消")

        payload = {
            "app": {
                "appid": config["app_id"],
                "token": config["access_token"],
                "cluster": config.get("cluster", "volcano_tts"),
            },
            "user": {
                "uid": "english_diary_user",
            },
            "audio": {
                "voice_type": config.get("voice_type", DEFAULT_TTS_VOICE),
                "encoding": "mp3",
                "rate": 24000,
                "speed_ratio": config.get("speed_ratio", 1.0),
                "volume_ratio": 1.0,
                "pitch_ratio": 1.0,
            },
            "request": {
                "reqid": str(uuid.uuid4()),
                "text": text,
                "text_type": "plain",
                "operation": "query",
                "with_frontend": "1",
                "pure_english_opt": "1",
            },
        }

        request = urllib.request.Request(
            VOLCENGINE_TTS_URL,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer;{config['access_token']}",
                "Content-Type": "application/json",
            },
            method="POST",
        )

        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                raw = response.read()
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f"HTTP {exc.code}") from exc

        if cancel_event.is_set():
            raise RuntimeError("TTS 已取消")

        result = json.loads(raw.decode("utf-8"))
        if result.get("code") != 3000:
            raise RuntimeError(result.get("message") or result.get("msg") or "接口返回失败")

        audio_base64 = result.get("data")
        if not audio_base64:
            raise RuntimeError("未收到音频数据")

        audio_bytes = base64.b64decode(audio_base64)
        fd, path = tempfile.mkstemp(prefix="english_diary_tts_", suffix=".mp3")
        with os.fdopen(fd, "wb") as f:
            f.write(audio_bytes)
        return path

    def _play_downloaded_tts(self, audio_path, fallback_text, cancel_event):
        if cancel_event.is_set():
            self._cleanup_tts_audio(audio_path)
            self._tts_loading = False
            self._set_tts_button_state(is_playing=False)
            return
        try:
            proc = subprocess.Popen(
                ["afplay", audio_path],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            self._tts = proc
            self._tts_audio_path = audio_path
            self._tts_loading = False
            self._set_tts_button_state(is_playing=True)
            threading.Thread(target=self._tts_wait, args=(proc,), daemon=True).start()
        except Exception:
            self._cleanup_tts_audio(audio_path)
            self._fallback_tts(fallback_text, cancel_event)

    def _fallback_tts(self, text, cancel_event):
        if cancel_event.is_set():
            self._tts_loading = False
            self._set_tts_button_state(is_playing=False)
            return
        self._tts_loading = False
        self._start_system_tts(text)

    def _start_system_tts(self, text):
        try:
            proc = subprocess.Popen(
                ['say', '-v', 'Samantha', text],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            self._tts = proc
            self._tts_loading = False
            self._set_tts_button_state(is_playing=True)
            threading.Thread(target=self._tts_wait, args=(proc,), daemon=True).start()
        except Exception:
            self._tts = None
            self._tts_loading = False
            self._set_tts_button_state(is_playing=False)

    def _tts_wait(self, proc):
        proc.wait()
        try:
            self.after(0, lambda p=proc: self._on_tts_finished(p))
        except RuntimeError:
            pass

    def _on_tts_finished(self, proc):
        if self._tts is proc:
            self._tts = None
            self._tts_loading = False
            self._cleanup_tts_audio()
            self._set_tts_button_state(is_playing=False)

    def _stop_tts(self):
        self._tts_cancel.set()
        try:
            if self._tts and self._tts.poll() is None:
                self._tts.terminate()
        finally:
            self._tts = None
            self._tts_loading = False
            self._cleanup_tts_audio()
            self._set_tts_button_state(is_playing=False)

    def _cleanup_tts_audio(self, path=None):
        target = path or self._tts_audio_path
        if not target:
            return
        try:
            if os.path.exists(target):
                os.remove(target)
        except Exception:
            pass
        if target == self._tts_audio_path:
            self._tts_audio_path = None

    def _set_tts_button_state(self, is_playing):
        btn = getattr(self, "_tts_btn", None)
        if not btn or not btn.winfo_exists():
            return
        if is_playing:
            btn.configure(text="■  停止",
                          fg_color="#FF3B30", hover_color="#CC2A21")
        else:
            btn.configure(text="▶  朗读",
                          fg_color="#34C759", hover_color="#28A745")

    # ── 导入对话框 ────────────────────────────────────
    def _open_import(self):
        dlg = ctk.CTkToplevel(self)
        dlg.title("添加今日学习")
        dlg.geometry("720x620")
        dlg.grab_set()
        dlg.lift()

        ctk.CTkLabel(dlg, text="粘贴今日 Claude 学习内容",
                     font=ctk.CTkFont(size=16, weight="bold")).pack(pady=(20, 4))
        ctk.CTkLabel(dlg,
                     text="支持纯文本和 Markdown 格式，把 Claude 的完整回复粘贴进来即可",
                     font=ctk.CTkFont(size=12), text_color=GRAY).pack(pady=(0, 10))

        txt = ctk.CTkTextbox(dlg, font=ctk.CTkFont(size=13))
        txt.pack(fill="both", expand=True, padx=20)
        PLACEHOLDER = "在此粘贴 Claude 的学习总结（纯文本或 Markdown 均可）…"
        txt.insert("1.0", PLACEHOLDER)
        txt.bind("<FocusIn>",
                 lambda e: txt.delete("1.0", "end")
                 if PLACEHOLDER in txt.get("1.0", "3.0") else None)

        bot = ctk.CTkFrame(dlg, fg_color="transparent")
        bot.pack(fill="x", padx=20, pady=14)
        ctk.CTkLabel(bot, text="日期：").pack(side="left")
        today_str = datetime.now().strftime("%Y-%m-%d")
        date_e = ctk.CTkEntry(bot, placeholder_text=today_str, width=140)
        date_e.insert(0, today_str)
        date_e.pack(side="left", padx=8)

        def do_save():
            raw = txt.get("1.0", "end").strip()
            if not raw or PLACEHOLDER in raw:
                messagebox.showwarning("提示", "请先粘贴内容", parent=dlg)
                return
            try:
                date_str = normalize_date(date_e.get())
            except ValueError as exc:
                messagebox.showwarning("日期格式错误", str(exc), parent=dlg)
                return
            sid = self._save(raw, date_str)
            if sid:
                dlg.destroy()
                self._reload_sidebar()
                self._show_session(sid)
            else:
                messagebox.showerror(
                    "保存失败",
                    "内容格式无法识别。\n\n请确认内容包含「句子1」「朗读短文」等关键词，\n或把内容直接发给我来修复解析器。",
                    parent=dlg)

        ctk.CTkButton(bot, text="取消",
                      fg_color="#E8E8E8", text_color="#333", hover_color="#D5D5D5",
                      command=dlg.destroy).pack(side="left", padx=(20, 0))
        ctk.CTkButton(bot, text="保存", fg_color=ACCENT,
                      command=do_save).pack(side="right")

    # ── 保存到数据库 ──────────────────────────────────
    def _save(self, raw, date):
        try:
            data = self.parser.parse(raw, date)
            if data['day_number'] is None:
                res = self.conn.execute(
                    "SELECT MAX(day_number) FROM sessions").fetchone()
                data['day_number'] = (res[0] or 0) + 1

            c = self.conn.cursor()
            c.execute("""
                INSERT INTO sessions
                  (day_number,date,score,summary_notes,today_must,confusion_notes,special_notes)
                VALUES (?,?,?,?,?,?,?)""",
                (data['day_number'], data['date'], data['score'],
                 data['summary_notes'], data['today_must'],
                 data['confusion_notes'], data['special_notes']))
            sid = c.lastrowid

            for i, s in enumerate(data['sentences'], 1):
                c.execute("""
                    INSERT INTO sentences
                      (session_id,sentence_num,original,corrected,key_corrections)
                    VALUES (?,?,?,?,?)""",
                    (sid, i, s.get('original'), s.get('corrected'),
                     s.get('key_corrections')))

            for e in data['expressions']:
                c.execute("""
                    INSERT INTO expressions
                      (session_id,expression,meaning,example)
                    VALUES (?,?,?,?)""",
                    (sid, e['expression'], e['meaning'], e['example']))

            if data['essay']:
                es = data['essay']
                c.execute("""
                    INSERT INTO essays
                      (session_id,english_text,chinese_translation,expression_analysis)
                    VALUES (?,?,?,?)""",
                    (sid, es.get('english'), es.get('chinese'), es.get('analysis')))

            self.conn.commit()
            return sid
        except Exception:
            import traceback; traceback.print_exc()
            return None

    def destroy(self):
        self._stop_tts()
        if hasattr(self, "conn") and self.conn:
            self.conn.close()
            self.conn = None
        super().destroy()


if __name__ == "__main__":
    app = DiaryApp()
    app.mainloop()
