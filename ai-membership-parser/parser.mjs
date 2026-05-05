const SERVICE_DEFINITIONS = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    matcher: /\bchatgpt\b|\bgpt\s*(?:plus|pro|team)\b|\bopenai\b/gi
  },
  {
    id: "claude",
    name: "Claude",
    matcher: /\bclaude\b/gi
  },
  {
    id: "grok",
    name: "Grok",
    matcher: /\bsuper\s*grok\b|\bgrok\b|\bx\s*premium\+?\b/gi
  },
  {
    id: "gemini",
    name: "Gemini",
    matcher: /\bgemini\b|\bgoogle\s*one\s*ai\s*(?:premium|pro|ultra)\b|\bgoogle\s*ai\s*(?:pro|ultra)\b/gi
  }
];

const PERIOD_SOURCE = [
  "12\\s*个?月",
  "6\\s*个?月",
  "3\\s*个?月",
  "1\\s*个?月",
  "365\\s*天",
  "180\\s*天",
  "90\\s*天",
  "30\\s*天",
  "7\\s*天",
  "1\\s*天",
  "年(?:付|卡)?",
  "每年",
  "月(?:付|卡)?",
  "每月",
  "季度",
  "季(?:付|卡)?",
  "每季",
  "周(?:付|卡)?",
  "每周",
  "天(?:付|卡)?",
  "每日",
  "annual",
  "yearly",
  "year",
  "monthly",
  "month",
  "quarterly",
  "quarter",
  "weekly",
  "week",
  "daily",
  "day"
].join("|");

const CURRENCY_SOURCE = "(?:US\\$|USD|CNY|RMB|￥|¥|\\$|人民币|元|块|美元|美金|刀)";

const PERIOD_FIRST_REGEX = new RegExp(
  `(?<period>${PERIOD_SOURCE})(?:方案|会员|订阅)?\\s*(?:仅|只要|低至|售价|价格|price|for|:|：)?\\s*(?<currency>${CURRENCY_SOURCE})?\\s*(?<price>\\d{1,5}(?:\\.\\d{1,2})?)`,
  "gi"
);

const PRICE_SLASH_PERIOD_REGEX = new RegExp(
  `(?<currency>${CURRENCY_SOURCE})?\\s*(?<price>\\d{1,5}(?:\\.\\d{1,2})?)(?:\\s*(?<currency2>${CURRENCY_SOURCE}))?\\s*(?:\\/|每)\\s*(?<period>${PERIOD_SOURCE})`,
  "gi"
);

const CURRENCY_PRICE_PERIOD_REGEX = new RegExp(
  `(?<currency>${CURRENCY_SOURCE})\\s*(?<price>\\d{1,5}(?:\\.\\d{1,2})?)(?:\\s*(?<currency2>${CURRENCY_SOURCE}))?\\s+(?<period>${PERIOD_SOURCE})`,
  "gi"
);

const GENERIC_PRICE_REGEX = new RegExp(
  `(?<currency>${CURRENCY_SOURCE})?\\s*(?<price>\\d{1,5}(?:\\.\\d{1,2})?)(?:\\s*(?<currency2>${CURRENCY_SOURCE}))?`,
  "gi"
);

const SITE_URL_REGEX = /https?:\/\/[^\s<>()]+/gi;
const SITE_DOMAIN_REGEX =
  /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}(?:\/[^\s<>()]*)?/gi;
const SITE_LABEL_REGEX = /(?:网站|站点|平台|商家|店铺|网址)\s*[:：]\s*([^\n，,；;]+)/gi;

const PERIOD_RULES = [
  { regex: /12\s*个?月|365\s*天|1\s*年|年(?:付|卡)?|每年|annual|yearly|year/i, months: 12, label: "12个月" },
  { regex: /6\s*个?月|180\s*天/i, months: 6, label: "6个月" },
  { regex: /3\s*个?月|90\s*天|季度|季(?:付|卡)?|每季|quarterly|quarter/i, months: 3, label: "3个月" },
  { regex: /1\s*个?月|30\s*天|月(?:付|卡)?|每月|monthly|month/i, months: 1, label: "1个月" },
  { regex: /7\s*天|1\s*周|周(?:付|卡)?|每周|weekly|week/i, months: 7 / 30, label: "1周" },
  { regex: /1\s*天|天(?:付|卡)?|每日|daily|day/i, months: 1 / 30, label: "1天" }
];

const PLAN_RULES = {
  chatgpt: [
    { regex: /\bpro\b|专业版/i, label: "Pro" },
    { regex: /\bteam\b|团队版/i, label: "Team" },
    { regex: /\bplus\b|增强版/i, label: "Plus" }
  ],
  claude: [
    {
      regex: /\bmax\b\s*(20x|5x)?|最高档|高配版/i,
      label: (match) => (match[1] ? `Max ${match[1].toUpperCase()}` : "Max")
    },
    { regex: /\bteam\b|团队版/i, label: "Team" },
    { regex: /\bpro\b|专业版/i, label: "Pro" }
  ],
  grok: [
    { regex: /super\s*grok|超强版/i, label: "SuperGrok" },
    { regex: /\bpremium\s*\+\b|premium\+|高级\+/i, label: "Premium+" },
    { regex: /\bpremium\b|高级版/i, label: "Premium" }
  ],
  gemini: [
    { regex: /\bultra\b|旗舰版/i, label: "Ultra" },
    { regex: /\badvanced\b|增强版|高级版/i, label: "Advanced" },
    { regex: /\bai\s*pro\b|\bpro\b|专业版/i, label: "Pro" },
    { regex: /\bpremium\b/i, label: "Premium" }
  ]
};

const SERVICE_ORDER = SERVICE_DEFINITIONS.map((item) => item.id);
const CURRENCY_PRIORITY = { CNY: 0, USD: 1, UNKNOWN: 2 };

export function parseMembershipText(input) {
  const source = normalizeInput(input);
  if (!source) {
    return buildEmptyResult();
  }

  const offers = [];
  const unresolvedSegments = [];
  const blocks = splitIntoBlocks(source);

  blocks.forEach((block, blockIndex) => {
    const siteHints = extractSiteHints(block);
    const serviceMentions = findServiceMentions(block);

    if (!serviceMentions.length) {
      return;
    }

    serviceMentions.forEach((mention, mentionIndex) => {
      const nextMention = serviceMentions[mentionIndex + 1];
      const segment = block.slice(mention.index, nextMention?.index ?? block.length).trim();

      if (!segment) {
        return;
      }

      const pricingEntries = extractPricingEntries(segment);
      if (!pricingEntries.length) {
        unresolvedSegments.push({
          serviceId: mention.serviceId,
          snippet: createSnippet(segment)
        });
        return;
      }

      const siteHint = resolveSiteHint(siteHints, mention.index, nextMention?.index ?? block.length);

      pricingEntries.forEach((entry, entryIndex) => {
        const localContext = segment.slice(Math.max(0, entry.start - 30), Math.min(segment.length, entry.end + 36));
        const offer = normalizeOffer({
          blockIndex,
          mentionIndex,
          entryIndex,
          serviceId: mention.serviceId,
          serviceName: mention.serviceName,
          siteHint,
          planLabel: detectPlanLabel(mention.serviceId, localContext) || detectPlanLabel(mention.serviceId, segment),
          segment,
          entry
        });

        offers.push(offer);
      });
    });
  });

  const dedupedOffers = dedupeOffers(offers).sort(compareOffers);
  const notes = buildNotes(dedupedOffers, unresolvedSegments);
  const currencies = [...new Set(dedupedOffers.map((item) => item.currency))];

  return {
    offers: dedupedOffers,
    notes,
    unresolvedSegments,
    stats: {
      offerCount: dedupedOffers.length,
      siteCount: countRecognizedSites(dedupedOffers),
      serviceCount: new Set(dedupedOffers.map((item) => item.serviceId)).size,
      currencies,
      lowestMonthlyOffer: dedupedOffers.find((item) => Number.isFinite(item.monthlyPrice)) || null
    }
  };
}

export function buildCsv(offers) {
  const rows = [
    ["产品", "套餐", "站点", "标价", "周期", "折合月价", "原文片段"]
  ];

  offers.forEach((offer) => {
    rows.push([
      offer.serviceName,
      offer.planLabel || "-",
      offer.siteDisplay,
      formatMoney(offer.price, offer.currency),
      offer.periodLabel || "未识别",
      formatMonthlyPrice(offer),
      offer.snippet
    ]);
  });

  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

export function formatMoney(value, currency = "CNY") {
  if (!Number.isFinite(value)) {
    return "-";
  }

  const amount = Number.isInteger(value) ? String(value) : value.toFixed(2);
  if (currency === "USD") {
    return `$${amount}`;
  }
  if (currency === "CNY") {
    return `¥${amount}`;
  }
  return amount;
}

export function formatMonthlyPrice(offer) {
  if (!Number.isFinite(offer.monthlyPrice)) {
    return "无法折算";
  }

  const prefix = offer.periodMonths === 1 ? "" : "≈";
  return `${prefix}${formatMoney(offer.monthlyPrice, offer.currency)}/月`;
}

export function getServiceOrderIndex(serviceId) {
  const index = SERVICE_ORDER.indexOf(serviceId);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

function buildEmptyResult() {
  return {
    offers: [],
    notes: ["贴入文本后，工具会在这里展示解析结果。"],
    unresolvedSegments: [],
    stats: {
      offerCount: 0,
      siteCount: 0,
      serviceCount: 0,
      currencies: [],
      lowestMonthlyOffer: null
    }
  };
}

function normalizeInput(input) {
  return String(input || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .trim();
}

function splitIntoBlocks(text) {
  return text
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
}

function extractSiteHints(text) {
  const hints = [];

  for (const match of text.matchAll(SITE_URL_REGEX)) {
    const normalized = normalizeSite(match[0]);
    if (normalized) {
      hints.push({ ...normalized, index: match.index ?? 0 });
    }
  }

  for (const match of text.matchAll(SITE_DOMAIN_REGEX)) {
    const normalized = normalizeSite(match[0]);
    if (normalized) {
      hints.push({ ...normalized, index: match.index ?? 0 });
    }
  }

  for (const match of text.matchAll(SITE_LABEL_REGEX)) {
    const label = compactWhitespace(match[1] || "");
    if (label) {
      hints.push({
        domain: "",
        display: label,
        url: "",
        index: match.index ?? 0
      });
    }
  }

  return dedupeSiteHints(hints).sort((left, right) => left.index - right.index);
}

function normalizeSite(raw) {
  const cleaned = String(raw || "").replace(/[)）>,，。；;]+$/g, "").trim();
  if (!cleaned) {
    return null;
  }

  try {
    const url = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    const parsed = new URL(url);
    const domain = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    if (!domain) {
      return null;
    }
    return {
      domain,
      display: domain,
      url: parsed.toString()
    };
  } catch (_error) {
    return null;
  }
}

function dedupeSiteHints(hints) {
  const map = new Map();

  hints.forEach((hint) => {
    const key = `${hint.index}:${hint.domain || hint.display}`;
    if (!map.has(key)) {
      map.set(key, hint);
    }
  });

  return [...map.values()];
}

function findServiceMentions(text) {
  const mentions = [];

  SERVICE_DEFINITIONS.forEach((service) => {
    service.matcher.lastIndex = 0;

    for (const match of text.matchAll(service.matcher)) {
      mentions.push({
        serviceId: service.id,
        serviceName: service.name,
        index: match.index ?? 0,
        length: match[0].length
      });
    }
  });

  mentions.sort((left, right) => {
    if (left.index !== right.index) {
      return left.index - right.index;
    }
    return right.length - left.length;
  });

  const filtered = [];
  let occupiedUntil = -1;

  mentions.forEach((mention) => {
    if (mention.index < occupiedUntil) {
      return;
    }

    const previous = filtered[filtered.length - 1];
    if (previous && previous.serviceId === mention.serviceId) {
      const between = text.slice(previous.index + previous.length, mention.index);
      if (mention.index - previous.index < 18 && !/\d/.test(between)) {
        return;
      }
    }

    filtered.push(mention);
    occupiedUntil = mention.index + mention.length;
  });

  return filtered;
}

function extractPricingEntries(segment) {
  const entries = [];
  const rules = [
    { regex: PERIOD_FIRST_REGEX, type: "period-first" },
    { regex: PRICE_SLASH_PERIOD_REGEX, type: "price-slash-period" },
    { regex: CURRENCY_PRICE_PERIOD_REGEX, type: "currency-price-period" }
  ];

  rules.forEach(({ regex, type }) => {
    regex.lastIndex = 0;
    for (const match of segment.matchAll(regex)) {
      const price = Number(match.groups?.price);
      const periodInfo = normalizePeriod(match.groups?.period);
      if (!Number.isFinite(price) || !periodInfo) {
        continue;
      }

      entries.push({
        type,
        start: match.index ?? 0,
        end: (match.index ?? 0) + match[0].length,
        raw: compactWhitespace(match[0]),
        price,
        currency: normalizeCurrency(match.groups?.currency, match.groups?.currency2, match[0]),
        periodLabel: periodInfo.label,
        periodMonths: periodInfo.months
      });
    }
  });

  if (entries.length) {
    return dedupePricingEntries(entries);
  }

  const uniquePeriod = detectUniquePeriod(segment);
  if (uniquePeriod) {
    const fallbackEntries = extractFallbackEntries(segment, uniquePeriod);
    if (fallbackEntries.length) {
      return dedupePricingEntries(fallbackEntries);
    }
  }

  const bareFallback = extractBarePriceFallback(segment);
  return bareFallback ? [bareFallback] : [];
}

function detectUniquePeriod(segment) {
  const matches = [];

  PERIOD_RULES.forEach((rule) => {
    const all = [...segment.matchAll(new RegExp(rule.regex.source, "gi"))];
    all.forEach(() => matches.push({ label: rule.label, months: rule.months }));
  });

  const unique = [...new Map(matches.map((item) => [item.label, item])).values()];
  return unique.length === 1 ? unique[0] : null;
}

function extractFallbackEntries(segment, periodInfo) {
  const entries = [];
  const numbers = [...segment.matchAll(GENERIC_PRICE_REGEX)];

  const plausibleMatches = numbers.filter((match) => {
    const price = Number(match.groups?.price);
    if (!Number.isFinite(price) || price <= 0) {
      return false;
    }

    const before = segment.slice(Math.max(0, (match.index ?? 0) - 8), match.index ?? 0);
    const after = segment.slice(match.index ?? 0, Math.min(segment.length, (match.index ?? 0) + match[0].length + 8));
    const surrounding = `${before}${after}`.toLowerCase();

    if (/(天|个月|月|年|季度|季|周|day|week|month|year|quarter)/i.test(after.trim())) {
      return false;
    }

    return Boolean(match.groups?.currency || match.groups?.currency2) || /价格|售价|price|仅|只要|低至|元|块|美元|美金|刀|￥|¥|\$/.test(surrounding) || numbers.length === 1;
  });

  plausibleMatches.forEach((match) => {
    const price = Number(match.groups?.price);
    entries.push({
      type: "period-fallback",
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      raw: compactWhitespace(match[0]),
      price,
      currency: normalizeCurrency(match.groups?.currency, match.groups?.currency2, match[0]),
      periodLabel: periodInfo.label,
      periodMonths: periodInfo.months
    });
  });

  return entries;
}

function extractBarePriceFallback(segment) {
  const numbers = [...segment.matchAll(GENERIC_PRICE_REGEX)].filter((match) => {
    const price = Number(match.groups?.price);
    return Number.isFinite(price) && price >= 10 && price <= 100000;
  });

  if (numbers.length !== 1) {
    return null;
  }

  const match = numbers[0];
  const surrounding = segment.slice(Math.max(0, (match.index ?? 0) - 10), Math.min(segment.length, (match.index ?? 0) + match[0].length + 10));
  if (!/(价格|售价|price|￥|¥|\$|元|块|美元|美金|刀)/i.test(surrounding) && !match.groups?.currency && !match.groups?.currency2) {
    return null;
  }

  return {
    type: "bare-price-fallback",
    start: match.index ?? 0,
    end: (match.index ?? 0) + match[0].length,
    raw: compactWhitespace(match[0]),
    price: Number(match.groups?.price),
    currency: normalizeCurrency(match.groups?.currency, match.groups?.currency2, match[0]),
    periodLabel: "",
    periodMonths: null
  };
}

function normalizePeriod(value) {
  if (!value) {
    return null;
  }

  return PERIOD_RULES.find((rule) => rule.regex.test(value)) || null;
}

function normalizeCurrency(primary, secondary, raw) {
  const source = `${primary || ""} ${secondary || ""} ${raw || ""}`.toLowerCase();
  if (/(us\$|usd|\$|美元|美金|刀)/i.test(source)) {
    return "USD";
  }
  if (/(cny|rmb|￥|¥|人民币|元|块)/i.test(source)) {
    return "CNY";
  }
  return "CNY";
}

function dedupePricingEntries(entries) {
  const map = new Map();

  entries.forEach((entry) => {
    const key = [entry.price, entry.currency, entry.periodLabel, entry.start].join("|");
    if (!map.has(key)) {
      map.set(key, entry);
    }
  });

  return [...map.values()].sort((left, right) => left.start - right.start);
}

function resolveSiteHint(siteHints, start, end) {
  const localSite = siteHints.find((hint) => hint.index >= start && hint.index < end && hint.display);
  if (localSite) {
    return localSite;
  }

  const previousSite = [...siteHints].reverse().find((hint) => hint.index <= start && hint.display);
  return previousSite || { display: "未识别站点", domain: "", url: "" };
}

function detectPlanLabel(serviceId, text) {
  const rules = PLAN_RULES[serviceId] || [];
  for (const rule of rules) {
    const match = text.match(rule.regex);
    if (match) {
      return typeof rule.label === "function" ? rule.label(match) : rule.label;
    }
  }
  return "";
}

function normalizeOffer(params) {
  const {
    blockIndex,
    mentionIndex,
    entryIndex,
    serviceId,
    serviceName,
    siteHint,
    planLabel,
    segment,
    entry
  } = params;

  const snippet = createSnippet(segment);

  return {
    id: `${serviceId}-${blockIndex}-${mentionIndex}-${entryIndex}-${entry.start}`,
    serviceId,
    serviceName,
    planLabel,
    productLabel: compactWhitespace(`${serviceName} ${planLabel}`.trim()),
    siteDisplay: siteHint.display || "未识别站点",
    siteDomain: siteHint.domain || "",
    siteUrl: siteHint.url || "",
    price: entry.price,
    currency: entry.currency,
    periodLabel: entry.periodLabel,
    periodMonths: entry.periodMonths,
    monthlyPrice: Number.isFinite(entry.periodMonths) && entry.periodMonths > 0 ? roundTo(entry.price / entry.periodMonths, 2) : null,
    rawMatch: entry.raw,
    snippet
  };
}

function dedupeOffers(offers) {
  const map = new Map();

  offers.forEach((offer) => {
    const key = [
      offer.serviceId,
      offer.planLabel,
      offer.siteDisplay,
      offer.price,
      offer.currency,
      offer.periodLabel,
      offer.snippet
    ].join("|");

    if (!map.has(key)) {
      map.set(key, offer);
    }
  });

  return [...map.values()];
}

function compareOffers(left, right) {
  const leftCurrency = CURRENCY_PRIORITY[left.currency] ?? CURRENCY_PRIORITY.UNKNOWN;
  const rightCurrency = CURRENCY_PRIORITY[right.currency] ?? CURRENCY_PRIORITY.UNKNOWN;

  if (leftCurrency !== rightCurrency) {
    return leftCurrency - rightCurrency;
  }

  const leftMonthly = Number.isFinite(left.monthlyPrice) ? left.monthlyPrice : Number.MAX_SAFE_INTEGER;
  const rightMonthly = Number.isFinite(right.monthlyPrice) ? right.monthlyPrice : Number.MAX_SAFE_INTEGER;

  if (leftMonthly !== rightMonthly) {
    return leftMonthly - rightMonthly;
  }

  const leftService = getServiceOrderIndex(left.serviceId);
  const rightService = getServiceOrderIndex(right.serviceId);
  if (leftService !== rightService) {
    return leftService - rightService;
  }

  return left.price - right.price;
}

function buildNotes(offers, unresolvedSegments) {
  if (!offers.length) {
    return [
      "没有识别到有效报价。尽量保留网址、产品名、价格和周期，比如“Claude Pro 138元 / 30天”。"
    ];
  }

  const notes = [];
  const unknownSiteCount = offers.filter((offer) => offer.siteDisplay === "未识别站点").length;
  const unknownPeriodCount = offers.filter((offer) => !Number.isFinite(offer.monthlyPrice)).length;
  const currencies = new Set(offers.map((offer) => offer.currency));

  notes.push(`本次共整理出 ${offers.length} 条有效报价。`);

  if (unresolvedSegments.length) {
    notes.push(`另外有 ${unresolvedSegments.length} 段文本识别到了平台名，但没有成功提取价格。`);
  }

  if (unknownSiteCount) {
    notes.push(`有 ${unknownSiteCount} 条结果没识别到站点，已标记为“未识别站点”。`);
  }

  if (unknownPeriodCount) {
    notes.push(`有 ${unknownPeriodCount} 条结果缺少明确周期，暂时无法折算月价。`);
  }

  if (currencies.size > 1) {
    notes.push("结果里包含多种币种，列表没有做汇率换算。");
  }

  return notes;
}

function countRecognizedSites(offers) {
  return new Set(offers.map((offer) => offer.siteDisplay).filter((item) => item && item !== "未识别站点")).size;
}

function createSnippet(text) {
  return compactWhitespace(text).slice(0, 140);
}

function compactWhitespace(text) {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function roundTo(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function escapeCsvCell(value) {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}
