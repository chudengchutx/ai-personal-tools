const PLATFORM_RULES = [
  {
    id: "zhihu",
    match: () => location.hostname.includes("zhihu.com"),
    titleSelectors: [
      "input[placeholder*='标题']",
      "textarea[placeholder*='标题']",
      "input[placeholder*='输入标题']",
      "input[class*='Title']"
    ],
    editorSelectors: [
      ".DraftEditor-editorContainer [contenteditable='true']",
      ".RichTextEditor [contenteditable='true']",
      ".Public-DraftEditor-content [contenteditable='true']",
      ".DraftEditor-root [contenteditable='true']",
      ".ProseMirror[contenteditable='true']",
      "[contenteditable='true'][role='textbox']"
    ]
  },
  {
    id: "xiaohongshu",
    match: () => location.hostname.includes("xiaohongshu.com"),
    titleSelectors: [
      "input[placeholder*='标题']",
      "textarea[placeholder*='标题']",
      "input[placeholder*='填写标题']",
      "input[placeholder*='请输入标题']"
    ],
    editorSelectors: [
      ".ql-editor[contenteditable='true']",
      ".ql-editor",
      "div[contenteditable='true'][data-placeholder*='正文']",
      "div[contenteditable='true'][data-placeholder*='内容']",
      "div[contenteditable='true']"
    ]
  },
  {
    id: "bilibili",
    match: () => location.hostname.includes("bilibili.com"),
    titleSelectors: ["input[placeholder*='标题']", "textarea[placeholder*='标题']"],
    editorSelectors: [".ql-editor", "div[contenteditable='true']", "textarea[placeholder*='正文']"]
  },
  {
    id: "toutiao",
    match: () => location.hostname.includes("toutiao.com"),
    titleSelectors: ["input[placeholder*='标题']", "textarea[placeholder*='标题']"],
    editorSelectors: [".ProseMirror", ".ql-editor", "div[contenteditable='true']"]
  }
];

init().catch(() => undefined);

async function init() {
  const rule = PLATFORM_RULES.find((item) => item.match());
  if (!rule) {
    return;
  }

  const storage = await chrome.storage.local.get("pendingPublish");
  const payload = storage?.pendingPublish?.[rule.id];
  if (!payload) {
    return;
  }

  if (rule.id === "xiaohongshu") {
    debugXhs("发现待填充数据，开始自动填充流程");
  }

  const success =
    rule.id === "xiaohongshu"
      ? await tryFillXiaohongshuWithObserver(rule, payload)
      : await tryFillUntilTimeout(rule, payload);

  if (rule.id === "xiaohongshu") {
    debugXhs(`自动填充${success ? "成功" : "失败"}`);
  }

  if (success) {
    const updatedPending = { ...(storage.pendingPublish || {}) };
    delete updatedPending[rule.id];
    await chrome.storage.local.set({ pendingPublish: updatedPending });
  }
}

async function tryFillUntilTimeout(rule, payload) {
  const startedAt = Date.now();
  const timeoutMs = 60000;

  while (Date.now() - startedAt < timeoutMs) {
    const ok = await tryFill(rule, payload);
    if (ok) {
      return true;
    }
    await wait(1200);
  }

  return false;
}

async function tryFillXiaohongshuWithObserver(rule, payload) {
  const directOk = await tryFillUntilTimeout(rule, payload);
  if (directOk) {
    return true;
  }

  return await new Promise((resolve) => {
    const timeoutMs = 90000;
    const startedAt = Date.now();
    let finished = false;
    let timer = null;

    const done = (ok) => {
      if (finished) {
        return;
      }
      finished = true;
      observer.disconnect();
      if (timer) {
        clearInterval(timer);
      }
      resolve(ok);
    };

    const observer = new MutationObserver(async () => {
      if (Date.now() - startedAt > timeoutMs) {
        done(false);
        return;
      }
      const ok = await tryFill(rule, payload);
      if (ok) {
        done(true);
      }
    });

    observer.observe(document.documentElement || document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: false
    });

    timer = setInterval(async () => {
      if (Date.now() - startedAt > timeoutMs) {
        done(false);
        return;
      }
      const ok = await tryFill(rule, payload);
      if (ok) {
        done(true);
      }
    }, 1200);
  });
}

async function tryFill(rule, payload) {
  const titleInput =
    rule.id === "xiaohongshu"
      ? pickXiaohongshuTitle(rule.titleSelectors)
      : pickFirst(rule.titleSelectors);
  const editor =
    rule.id === "xiaohongshu"
      ? pickXiaohongshuEditor(rule.editorSelectors)
      : pickFirst(rule.editorSelectors);
  if (!titleInput || !editor) {
    if (rule.id === "xiaohongshu") {
      debugXhs(`未定位到必需节点: title=${Boolean(titleInput)} editor=${Boolean(editor)}`);
    }
    return false;
  }

  const titleOk = fillTitle(titleInput, payload.title);
  const editorOk =
    rule.id === "xiaohongshu"
      ? fillXiaohongshuEditor(editor, payload.contentHtml, payload.plainText)
      : fillEditor(editor, payload.contentHtml, payload.plainText);

  if (rule.id === "xiaohongshu") {
    debugXhs(`填充尝试结果: titleOk=${titleOk} editorOk=${editorOk}`);
  }

  if (titleOk && editorOk) {
    return true;
  }

  // 小红书发布页可能先挂载空编辑器，稍后再可写；失败时再做短重试。
  if (rule.id === "xiaohongshu") {
    for (let i = 0; i < 8; i += 1) {
      await wait(450);
      const latestEditor = pickXiaohongshuEditor(rule.editorSelectors);
      const latestTitle = pickXiaohongshuTitle(rule.titleSelectors);
      if (!latestEditor || !latestTitle) {
        continue;
      }
      const titleRetryOk = fillTitle(latestTitle, payload.title);
      const editorRetryOk = fillXiaohongshuEditor(
        latestEditor,
        payload.contentHtml,
        payload.plainText
      );
      if (titleRetryOk && editorRetryOk) {
        return true;
      }
    }
  }

  return false;
}

function pickFirst(selectors) {
  for (const selector of selectors) {
    const node = document.querySelector(selector);
    if (node) {
      return node;
    }
  }
  return null;
}

function fillTitle(el, text) {
  if (!text) {
    return true;
  }

  el.focus();
  if (isTextInput(el)) {
    setNativeValue(el, text);
    dispatchInput(el);
    dispatchKeyboard(el);
    return readInputValue(el).trim().length > 0;
  }

  el.textContent = text;
  dispatchInput(el);
  dispatchKeyboard(el);
  return readContentText(el).trim().length > 0;
}

function fillEditor(el, html, plainText) {
  el.focus();
  const safeHtml = sanitizeHtml(html);
  const fallbackHtml = textToParagraphHtml(plainText);

  if (isTextInput(el)) {
    setNativeValue(el, plainText);
    dispatchInput(el);
    dispatchKeyboard(el);
    return readInputValue(el).trim().length > 0;
  }

  // 先尝试模拟真实编辑行为，再回退到直接写入。
  if (tryExecInsert(el, safeHtml || fallbackHtml, plainText)) {
    const text = readContentText(el);
    if (text.trim().length > 0) {
      return true;
    }
  }

  el.innerHTML = safeHtml || fallbackHtml;
  dispatchInput(el);
  dispatchKeyboard(el);
  if (readContentText(el).trim().length > 0) {
    return true;
  }

  el.textContent = plainText || "";
  dispatchInput(el);
  dispatchKeyboard(el);
  return readContentText(el).trim().length > 0;
}

function fillXiaohongshuEditor(el, html, plainText) {
  const safeHtml = sanitizeHtml(html);
  const plain = String(plainText || "").trim();
  el.focus();

  const quill = getQuillInstance(el);
  if (quill) {
    try {
      quill.setText("");
      if (safeHtml) {
        quill.clipboard.dangerouslyPasteHTML(0, safeHtml);
      } else {
        quill.setText(plain);
      }
      const text = String(quill.getText() || "").trim();
      if (text.length > 0) {
        dispatchInput(el);
        dispatchKeyboard(el);
        return true;
      }
    } catch (_error) {
      // 回退到通用策略
    }
  }

  if (tryPasteEvent(el, safeHtml, plain)) {
    const text = readContentText(el);
    if (text.length > 0) {
      return true;
    }
  }

  return fillEditor(el, safeHtml, plain);
}

function getQuillInstance(el) {
  if (el && typeof el === "object" && el.__quill) {
    return el.__quill;
  }

  const container = el?.closest?.(".ql-container");
  if (container && container.__quill) {
    return container.__quill;
  }

  const editor = el?.closest?.(".ql-editor");
  if (editor && editor.__quill) {
    return editor.__quill;
  }

  return null;
}

function pickXiaohongshuTitle(selectors) {
  const candidate = pickFirstVisible(selectors);
  if (candidate) {
    debugXhs(`命中标题选择器: ${candidate.tagName.toLowerCase()}.${candidate.className || ""}`);
    return candidate;
  }

  const fallback = Array.from(document.querySelectorAll("input, textarea")).find((node) => {
    if (!isVisible(node)) {
      return false;
    }
    const placeholder = `${node.getAttribute("placeholder") || ""}${node.getAttribute("aria-label") || ""}`;
    return /标题|title|笔记/i.test(placeholder);
  });
  if (fallback) {
    debugXhs("使用标题兜底节点");
  }
  return fallback || null;
}

function pickXiaohongshuEditor(selectors) {
  const candidate = pickFirstVisible(selectors);
  if (candidate) {
    debugXhs(`命中正文选择器: ${candidate.tagName.toLowerCase()}.${candidate.className || ""}`);
    return candidate;
  }

  const editable = Array.from(document.querySelectorAll("div[contenteditable='true'], [role='textbox']"))
    .filter((node) => isVisible(node))
    .sort((a, b) => b.clientHeight - a.clientHeight);
  if (editable[0]) {
    debugXhs("使用正文兜底节点");
  }
  return editable[0] || null;
}

function pickFirstVisible(selectors) {
  for (const selector of selectors) {
    const nodes = Array.from(document.querySelectorAll(selector));
    const visible = nodes.find((node) => isVisible(node));
    if (visible) {
      return visible;
    }
  }
  return null;
}

function isVisible(node) {
  if (!node || !node.getBoundingClientRect) {
    return false;
  }
  const rect = node.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) {
    return false;
  }
  const style = window.getComputedStyle(node);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function tryPasteEvent(el, html, plainText) {
  try {
    const dt = new DataTransfer();
    if (html) {
      dt.setData("text/html", html);
    }
    dt.setData("text/plain", plainText || "");

    const event = new ClipboardEvent("paste", {
      clipboardData: dt,
      bubbles: true,
      cancelable: true
    });

    el.dispatchEvent(event);
    dispatchInput(el);
    dispatchKeyboard(el);
    return true;
  } catch (_error) {
    return false;
  }
}

function tryExecInsert(el, html, plainText) {
  try {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);

    document.execCommand("selectAll", false);
    document.execCommand("delete", false);
    if (html) {
      document.execCommand("insertHTML", false, html);
    } else {
      document.execCommand("insertText", false, plainText || "");
    }

    dispatchInput(el);
    dispatchKeyboard(el);
    return true;
  } catch (_error) {
    return false;
  }
}

function isTextInput(el) {
  const tag = (el.tagName || "").toLowerCase();
  return tag === "textarea" || tag === "input";
}

function setNativeValue(el, value) {
  const prototype = Object.getPrototypeOf(el);
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
  if (descriptor?.set) {
    descriptor.set.call(el, value);
    return;
  }
  el.value = value;
}

function readInputValue(el) {
  return typeof el.value === "string" ? el.value : "";
}

function readContentText(el) {
  return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
}

function sanitizeHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .trim();
}

function textToParagraphHtml(text) {
  return String(text || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function dispatchKeyboard(el) {
  el.dispatchEvent(
    new KeyboardEvent("keydown", {
      bubbles: true,
      key: "a",
      code: "KeyA"
    })
  );
  el.dispatchEvent(
    new KeyboardEvent("keyup", {
      bubbles: true,
      key: "a",
      code: "KeyA"
    })
  );
}

function dispatchInput(el) {
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: " ", code: "Space" }));
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function debugXhs(message) {
  if (!location.hostname.includes("xiaohongshu.com")) {
    return;
  }
  const text = `[Distributor][XHS] ${message}`;
  console.info(text);
}
