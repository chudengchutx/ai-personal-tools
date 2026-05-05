import { buildCsv, formatMoney, formatMonthlyPrice, getServiceOrderIndex, parseMembershipText } from "./parser.mjs";

const STORAGE_KEY = "ai-membership-parser:last-input";

const SAMPLE_TEXT = `站点：https://cheap-ai.vip
ChatGPT Plus 月付 145 元
Claude Pro 30天 129 元
Gemini Advanced 3个月 249 元

商家：cloudhub.top
ChatGPT Pro ￥1688 / 12个月
Claude Max 5x 年卡 1999 元
Grok SuperGrok 月卡 215 元

平台：mirror-card.io
ChatGPT Plus 158/月
Claude Pro ￥138 30天
Gemini Advanced 月卡 96 元
Grok SuperGrok 3个月 579 元`;

const sourceInput = document.getElementById("sourceInput");
const parseBtn = document.getElementById("parseBtn");
const sampleBtn = document.getElementById("sampleBtn");
const clearBtn = document.getElementById("clearBtn");
const downloadBtn = document.getElementById("downloadBtn");
const statusText = document.getElementById("statusText");
const offerCount = document.getElementById("offerCount");
const siteCount = document.getElementById("siteCount");
const lowestPrice = document.getElementById("lowestPrice");
const bestOfferStrip = document.getElementById("bestOfferStrip");
const noteList = document.getElementById("noteList");
const emptyState = document.getElementById("emptyState");
const tableWrap = document.getElementById("tableWrap");
const resultBody = document.getElementById("resultBody");

let currentResult = parseMembershipText("");

bootstrap();

function bootstrap() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    sourceInput.value = saved;
    runParse();
  } else {
    render();
  }
}

parseBtn.addEventListener("click", runParse);

sampleBtn.addEventListener("click", () => {
  sourceInput.value = SAMPLE_TEXT;
  setStatus("已填入示例文本，可以直接继续解析。");
  runParse();
});

clearBtn.addEventListener("click", () => {
  sourceInput.value = "";
  localStorage.removeItem(STORAGE_KEY);
  currentResult = parseMembershipText("");
  setStatus("已清空文本。");
  render();
});

downloadBtn.addEventListener("click", () => {
  if (!currentResult.offers.length) {
    return;
  }

  const csv = buildCsv(currentResult.offers);
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `ai-membership-prices-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);

  setStatus(`已导出 ${currentResult.offers.length} 条报价为 CSV。`);
});

function runParse() {
  const text = sourceInput.value.trim();
  localStorage.setItem(STORAGE_KEY, text);
  currentResult = parseMembershipText(text);

  if (!text) {
    setStatus("先贴入一些文本，再开始解析。");
  } else if (!currentResult.offers.length) {
    setStatus("没有找到有效报价，建议检查原文里是否包含价格和周期。");
  } else {
    setStatus(`解析完成，已识别 ${currentResult.offers.length} 条报价。`);
  }

  render();
}

function render() {
  renderMetrics();
  renderBestOffers();
  renderNotes();
  renderTable();
}

function renderMetrics() {
  offerCount.textContent = String(currentResult.stats.offerCount);
  siteCount.textContent = String(currentResult.stats.siteCount);
  lowestPrice.textContent = currentResult.stats.lowestMonthlyOffer
    ? formatMonthlyPrice(currentResult.stats.lowestMonthlyOffer)
    : "-";

  downloadBtn.disabled = !currentResult.offers.length;
}

function renderBestOffers() {
  const groups = new Map();

  currentResult.offers.forEach((offer) => {
    if (!Number.isFinite(offer.monthlyPrice)) {
      return;
    }

    const existing = groups.get(offer.serviceId);
    if (!existing || shouldReplace(existing, offer)) {
      groups.set(offer.serviceId, offer);
    }
  });

  const cards = [...groups.values()].sort((left, right) => {
    const leftIndex = getServiceOrderIndex(left.serviceId);
    const rightIndex = getServiceOrderIndex(right.serviceId);
    return leftIndex - rightIndex;
  });

  if (!cards.length) {
    bestOfferStrip.innerHTML = `<div class="best-card"><p class="dim-text">有结果后，这里会自动标出每个平台最低的月价。</p></div>`;
    return;
  }

  bestOfferStrip.innerHTML = cards
    .map(
      (offer) => `
        <article class="best-card">
          <div class="best-card__top">
            <span class="best-card__name">${escapeHtml(offer.productLabel)}</span>
            <span class="best-card__price">${escapeHtml(formatMonthlyPrice(offer))}</span>
          </div>
          <div class="best-card__meta">
            <span class="pill">${escapeHtml(offer.siteDisplay)}</span>
            <span>${escapeHtml(formatMoney(offer.price, offer.currency))} / ${escapeHtml(offer.periodLabel || "未识别周期")}</span>
          </div>
        </article>
      `
    )
    .join("");
}

function renderNotes() {
  noteList.innerHTML = currentResult.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("");
}

function renderTable() {
  if (!currentResult.offers.length) {
    emptyState.hidden = false;
    tableWrap.hidden = true;
    resultBody.innerHTML = "";
    return;
  }

  emptyState.hidden = true;
  tableWrap.hidden = false;

  resultBody.innerHTML = currentResult.offers
    .map(
      (offer) => `
        <tr>
          <td>
            <div class="product-cell">
              <span class="product-cell__name">${escapeHtml(offer.serviceName)}</span>
              <span class="site-badge">${escapeHtml(offer.productLabel)}</span>
            </div>
          </td>
          <td>${escapeHtml(offer.planLabel || "-")}</td>
          <td>${escapeHtml(offer.siteDisplay)}</td>
          <td>${escapeHtml(formatMoney(offer.price, offer.currency))}</td>
          <td>${escapeHtml(offer.periodLabel || "未识别")}</td>
          <td class="price-strong">${escapeHtml(formatMonthlyPrice(offer))}</td>
          <td><p class="snippet">${escapeHtml(offer.snippet)}</p></td>
        </tr>
      `
    )
    .join("");
}

function shouldReplace(current, candidate) {
  if (current.currency !== candidate.currency) {
    if (current.currency === "CNY") {
      return false;
    }
    if (candidate.currency === "CNY") {
      return true;
    }
  }

  if (current.monthlyPrice !== candidate.monthlyPrice) {
    return candidate.monthlyPrice < current.monthlyPrice;
  }

  return candidate.price < current.price;
}

function setStatus(text) {
  statusText.textContent = text;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
