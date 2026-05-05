const PLATFORM_RULES = [
  {
    id: "boss",
    label: "BOSS 直聘",
    hosts: ["zhipin.com"],
    detailUrlPatterns: [/\/job_detail\//i, /\/web\/geek\/job\?/i]
  },
  {
    id: "zhilian",
    label: "智联招聘",
    hosts: ["zhaopin.com"],
    detailUrlPatterns: [/\/jobdetail\//i, /\/zhaopin\/[^/?#]+/i]
  },
  {
    id: "lagou",
    label: "拉勾",
    hosts: ["lagou.com"],
    detailUrlPatterns: [/\/jobs\/\d+\.html/i, /\/wn\/jobs\/\d+/i]
  },
  {
    id: "liepin",
    label: "猎聘",
    hosts: ["liepin.com"],
    detailUrlPatterns: [/\/job\//i, /\/job-detail/i]
  },
  {
    id: "linkedin",
    label: "LinkedIn",
    hosts: ["linkedin.com"],
    detailUrlPatterns: [/\/jobs\/view\//i]
  },
  {
    id: "greenhouse",
    label: "Greenhouse",
    hosts: ["boards.greenhouse.io", "job-boards.greenhouse.io"],
    detailUrlPatterns: [/\/jobs\/\d+/i, /job_app\?token=/i]
  },
  {
    id: "lever",
    label: "Lever",
    hosts: ["jobs.lever.co", "jobs.eu.lever.co"],
    detailUrlPatterns: [/\/[0-9a-f]{8}-[0-9a-f-]{27,}/i]
  },
  {
    id: "ashby",
    label: "Ashby",
    hosts: ["jobs.ashbyhq.com"],
    detailUrlPatterns: [/\/job\//i]
  },
  {
    id: "workday",
    label: "Workday",
    hosts: ["myworkdayjobs.com"],
    detailUrlPatterns: [/\/job\//i]
  }
];

chrome.action.onClicked.addListener(async () => {
  const appUrl = chrome.runtime.getURL("app.html");
  await chrome.tabs.create({ url: appUrl });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "import-job-detail") {
    importJobDetailByUrl(message.url)
      .then((job) => sendResponse({ ok: true, job }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "import-current-job") {
    importCurrentJobFromCurrentTab()
      .then((job) => sendResponse({ ok: true, job }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "import-current-page-jobs") {
    importCurrentPageJobs()
      .then(({ jobs, summary }) => sendResponse({ ok: true, jobs, summary }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "open-job-links") {
    openJobLinks(message.urls || [])
      .then((count) => sendResponse({ ok: true, count }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  return false;
});

async function importJobDetailByUrl(url) {
  const normalizedUrl = normalizeHttpUrl(url);
  const tab = await chrome.tabs.create({ url: normalizedUrl, active: false });

  try {
    await waitForTabComplete(tab.id);
    await delay(900);
    return await extractJobFromTab(tab.id);
  } finally {
    if (tab?.id) {
      await chrome.tabs.remove(tab.id).catch(() => undefined);
    }
  }
}

async function importCurrentJobFromCurrentTab() {
  const tab = (await findActiveReadableTab()) || (await findMostRecentReadableTab({ preferJobLike: true }));
  if (!tab?.id || !tab.url) {
    throw new Error("没找到可导入的职位页，请先打开一个职位详情页");
  }

  await waitForTabComplete(tab.id);
  return extractJobFromTab(tab.id);
}

async function importCurrentPageJobs() {
  const sourceTab = (await findActiveReadableTab()) || (await findMostRecentReadableTab({ preferJobLike: true }));
  if (!sourceTab?.id) {
    throw new Error("没找到可读取的页面，请先打开招聘列表页或公司职位页");
  }

  const links = await collectJobLinksFromTab(sourceTab.id);
  if (!links.length) {
    throw new Error("当前页面没有发现可导入的职位链接");
  }

  const uniqueLinks = [...new Set(links.map(normalizeHttpUrlSafe).filter(Boolean))].slice(0, 24);
  const jobs = [];
  let skippedCount = Math.max(0, links.length - uniqueLinks.length);

  for (const url of uniqueLinks) {
    try {
      const job = await importJobDetailByUrl(url);
      jobs.push(job);
    } catch (_error) {
      skippedCount += 1;
    }
  }

  if (!jobs.length) {
    throw new Error("识别到了职位链接，但没有成功抽取详情，可能需要先登录平台或切到公开页面");
  }

  return {
    jobs,
    summary: {
      skippedCount
    }
  };
}

async function openJobLinks(urls) {
  const uniqueUrls = [...new Set(urls.map(normalizeHttpUrlSafe).filter(Boolean))];
  if (!uniqueUrls.length) {
    throw new Error("没有可打开的职位链接");
  }

  for (let index = 0; index < uniqueUrls.length; index += 1) {
    await chrome.tabs.create({
      url: uniqueUrls[index],
      active: index === 0
    });
  }

  return uniqueUrls.length;
}

async function collectJobLinksFromTab(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: collectJobLinksInPage
  });

  return Array.isArray(result) ? result : [];
}

async function extractJobFromTab(tabId) {
  let lastError = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractJobInPage
      });

      if (result?.ok && result.job) {
        return result.job;
      }

      lastError = result?.error || "页面还没有加载出可识别的职位信息";
    } catch (error) {
      lastError = error?.message || "职位识别失败";
    }

    await delay(1200);
  }

  throw new Error(lastError || "职位识别失败，请确认页面是公开可访问的职位详情页");
}

async function findMostRecentReadableTab(options = {}) {
  const { preferJobLike = false } = options;
  const tabs = await chrome.tabs.query({ currentWindow: true });

  const candidates = tabs.filter((item) => {
    if (!item.id || !item.url) {
      return false;
    }

    if (item.url.startsWith("chrome://") || item.url.startsWith("chrome-extension://")) {
      return false;
    }

    return /^https?:\/\//i.test(item.url);
  });

  const sorted = [...candidates].sort((left, right) => {
    const leftScore = scoreTab(left, preferJobLike);
    const rightScore = scoreTab(right, preferJobLike);

    if (leftScore !== rightScore) {
      return rightScore - leftScore;
    }

    return (right.lastAccessed || 0) - (left.lastAccessed || 0);
  });

  return sorted[0];
}

async function findActiveReadableTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    return null;
  }
  if (tab.url.startsWith("chrome://") || tab.url.startsWith("chrome-extension://")) {
    return null;
  }
  if (!/^https?:\/\//i.test(tab.url)) {
    return null;
  }
  return tab;
}

function scoreTab(tab, preferJobLike) {
  let score = tab.active ? 4 : 0;
  if (preferJobLike && looksLikeJobPage(tab.url)) {
    score += 5;
  }
  if (looksLikeCareerPage(tab.url)) {
    score += 2;
  }
  return score;
}

function looksLikeJobPage(url) {
  try {
    const parsed = new URL(url);
    return PLATFORM_RULES.some(
      (rule) =>
        matchesRuleHost(parsed.hostname, rule.hosts) &&
        rule.detailUrlPatterns.some((pattern) => pattern.test(parsed.pathname + parsed.search))
    );
  } catch (_error) {
    return false;
  }
}

function looksLikeCareerPage(url) {
  return /jobs?|career|position|opening|vacancy|zhaopin|recruit/i.test(String(url || ""));
}

function matchesRuleHost(hostname, ruleHosts) {
  return ruleHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

function normalizeHttpUrl(url) {
  const value = String(url || "").trim();
  if (!/^https?:\/\//i.test(value)) {
    throw new Error("链接格式错误，需要以 http:// 或 https:// 开头");
  }

  const parsed = new URL(value);
  parsed.hash = "";
  return parsed.toString();
}

function normalizeHttpUrlSafe(url) {
  try {
    return normalizeHttpUrl(url);
  } catch (_error) {
    return "";
  }
}

function waitForTabComplete(tabId) {
  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (error) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(listener);

      if (error) {
        reject(new Error(error));
      } else {
        resolve();
      }
    };

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        finish(chrome.runtime.lastError.message);
        return;
      }

      if (tab?.status === "complete") {
        finish();
      }
    });

    const timeout = setTimeout(() => {
      finish("页面加载超时，请稍后重试");
    }, 25000);

    const listener = (updatedTabId, info) => {
      if (updatedTabId !== tabId || settled) {
        return;
      }

      if (info.status === "complete") {
        finish();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function collectJobLinksInPage() {
  const rules = [
    {
      hosts: ["zhipin.com"],
      detail: [/\/job_detail\//i, /\/web\/geek\/job\?/i]
    },
    {
      hosts: ["zhaopin.com"],
      detail: [/\/jobdetail\//i, /\/zhaopin\/[^/?#]+/i]
    },
    {
      hosts: ["lagou.com"],
      detail: [/\/jobs\/\d+\.html/i, /\/wn\/jobs\/\d+/i]
    },
    {
      hosts: ["liepin.com"],
      detail: [/\/job\//i, /\/job-detail/i]
    },
    {
      hosts: ["linkedin.com"],
      detail: [/\/jobs\/view\//i]
    },
    {
      hosts: ["greenhouse.io"],
      detail: [/\/jobs\/\d+/i, /job_app\?token=/i]
    },
    {
      hosts: ["lever.co"],
      detail: [/\/[0-9a-f]{8}-[0-9a-f-]{27,}/i]
    },
    {
      hosts: ["ashbyhq.com"],
      detail: [/\/job\//i]
    },
    {
      hosts: ["myworkdayjobs.com"],
      detail: [/\/job\//i]
    }
  ];

  const genericPositive = [
    /\/job[s]?\/[^/?#]+/i,
    /\/career[s]?\/[^/?#]+/i,
    /\/position[s]?\/[^/?#]+/i,
    /\/opening[s]?\/[^/?#]+/i,
    /\/vacanc(y|ies)\//i
  ];
  const genericNegative = /search|company|about|privacy|terms|benefit|culture|login|signup|register|help/i;
  const keywordPattern = /(engineer|developer|manager|designer|analyst|intern|research|data|product|算法|开发|工程师|产品|设计|运营|测试|实习|后端|前端|客户端|销售|市场)/i;

  const links = Array.from(document.querySelectorAll("a[href]"))
    .map((node) => ({
      href: node.getAttribute("href") || "",
      text: cleanText(node.textContent || node.getAttribute("aria-label") || "")
    }))
    .map((item) => {
      try {
        const url = new URL(item.href, location.href);
        if (!/^https?:$/i.test(url.protocol)) {
          return null;
        }
        url.hash = "";
        return {
          url: url.toString(),
          text: item.text
        };
      } catch (_error) {
        return null;
      }
    })
    .filter(Boolean);

  const picked = [];
  const seen = new Set();

  links.forEach((item) => {
    const url = new URL(item.url);
    const target = `${url.pathname}${url.search}`;
    let score = 0;

    if (rules.some((rule) => rule.hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)) && rule.detail.some((pattern) => pattern.test(target)))) {
      score += 5;
    }

    if (genericPositive.some((pattern) => pattern.test(target))) {
      score += 2;
    }

    if (keywordPattern.test(item.text)) {
      score += 1;
    }

    if (url.searchParams.has("jobId") || url.searchParams.has("jk") || url.searchParams.has("gh_jid")) {
      score += 2;
    }

    if (genericNegative.test(target)) {
      score -= 4;
    }

    if (score < 3) {
      return;
    }

    if (seen.has(item.url)) {
      return;
    }

    seen.add(item.url);
    picked.push(item.url);
  });

  return picked;

  function cleanText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }
}

function extractJobInPage() {
  const PLATFORM_SELECTORS = {
    boss: {
      title: [".job-name", ".name", ".job-title", "h1"],
      company: [".company-name", ".company-info .name", ".brand-name", ".boss-name"],
      location: [".job-area", ".location-address", ".text-location"],
      salary: [".salary", ".job-salary"],
      description: [".job-sec-text", ".detail-content", ".job-detail-section"],
      published: [".job-detail-date", ".sider-company .gray"],
      tags: [".job-labels span", ".job-card-tag"]
    },
    zhilian: {
      title: [".job-header .job-name", ".jobdetail-name", "h1"],
      company: [".company-name", ".companyinfo-title a", ".companyinfo-name"],
      location: [".job-location", ".job-address", ".summary-plane__area"],
      salary: [".salary", ".jobdetail-box .salary"],
      description: [".describtion__detail-content", ".jobdetail-box", ".job-description"],
      published: [".jobdetail-time", ".jobinfo-time"],
      tags: [".summary-plane__icon-text", ".job-tags span"]
    },
    lagou: {
      title: [".job-name .name", ".position-head-wrap h1", "h1"],
      company: [".company", ".position-content-l .company", ".job_company_content .company"],
      location: [".work_addr", ".position-head-wrap .job-request span"],
      salary: [".salary", ".job_request .salary"],
      description: [".job-detail", ".job_bt", ".content"],
      published: [".publish_time", ".create_time"],
      tags: [".position-label li", ".job-detail span"]
    },
    liepin: {
      title: [".job-title-box h1", ".job-title", "h1"],
      company: [".company-name", ".company-title", ".name-box .name"],
      location: [".job-detail-box .basic-infor span", ".job-address", ".tag-box span"],
      salary: [".job-salary", ".salary", ".job-item-title"],
      description: [".job-content", ".content-word", ".job-detail-content"],
      published: [".job-apply-time", ".job-other-info"],
      tags: [".tag-box span", ".job-tags span"]
    },
    linkedin: {
      title: [".top-card-layout__title", ".job-details-jobs-unified-top-card__job-title", "h1"],
      company: [".topcard__org-name-link", ".topcard__flavor-row a", ".sub-nav-cta__optional-url"],
      location: [".topcard__flavor--bullet", ".job-details-jobs-unified-top-card__primary-description-container span"],
      description: [".show-more-less-html__markup", ".jobs-description__content"],
      published: [".posted-time-ago__text", ".job-details-jobs-unified-top-card__tertiary-description-container"],
      tags: [".job-details-preferences-and-skills__pill", ".job-criteria__item"]
    },
    greenhouse: {
      title: ["#header h1", "h1"],
      company: [".company-name", ".header .company", ".app-title"],
      location: ["#header .location", ".location", ".opening td"],
      description: ["#content", ".content", "main"],
      tags: [".content ul li", ".opening td"]
    },
    lever: {
      title: [".posting-headline h2", ".posting-headline", "h1", "h2"],
      company: [".main-header-logo img", ".posting-categories + *", ".content .headline"],
      location: [".posting-categories .sort-by-location", ".location", ".posting-categories span"],
      employmentType: [".posting-categories .sort-by-commitment"],
      description: [".posting-description", ".section-wrapper", "main"],
      tags: [".posting-categories span", ".section-wrapper li"]
    },
    ashby: {
      title: ["h1", "[data-testid='job-title']"],
      company: ["[data-testid='company-name']", ".company-name"],
      location: ["[data-testid='job-location']", ".job-location"],
      description: ["main", "article"],
      tags: ["[data-testid='job-tag']", ".job-tag"]
    },
    workday: {
      title: ["[data-automation-id='jobPostingHeader'] h1", "h1"],
      company: ["[data-automation-id='companyName']", "[data-automation-id='header'] h2"],
      location: ["[data-automation-id='locations']", "[data-automation-id='location']"],
      salary: ["[data-automation-id='compensation']"],
      employmentType: ["[data-automation-id='jobType']"],
      description: ["[data-automation-id='jobDescriptionText']", "main"],
      published: ["[data-automation-id='postedDate']"],
      tags: ["[data-automation-id='locations']", "[data-automation-id='jobType']"]
    },
    generic: {}
  };

  const COMMON_SELECTORS = {
    title: ["h1", "[data-job-title]", "[class*='job-title']", "[class*='position-title']"],
    company: [
      "[data-company-name]",
      "[class*='company-name']",
      "[class*='companyName']",
      "[class*='employer']",
      "a[href*='company']"
    ],
    location: ["[class*='location']", "[class*='address']", "[data-location]"],
    salary: ["[class*='salary']", "[class*='compensation']"],
    employmentType: ["[class*='employment']", "[class*='job-type']", "[data-job-type]"],
    remotePolicy: ["[class*='remote']", "[class*='workplace']"],
    description: [
      "[data-job-description]",
      "[class*='job-description']",
      "[class*='description']",
      "[class*='detail-content']",
      "main",
      "article"
    ],
    published: ["[class*='posted']", "[class*='publish']", "[class*='update-time']", "time"],
    apply: ["a[href*='apply']", "a[href*='application']", "a[href*='job_app']", "a[href*='easyApply']"],
    logo: ["img[alt*='logo']", "[class*='logo'] img"],
    tags: [".tag", "[class*='tag']", "[class*='label']"]
  };

  try {
    const platform = detectPlatform(location.href);
    const selectors = mergeSelectors(COMMON_SELECTORS, PLATFORM_SELECTORS[platform.id] || {});
    const meta = readMeta();
    const jsonLdNodes = collectJsonLdNodes();
    const jobPosting = findJobPosting(jsonLdNodes);
    const bodyText = cleanText(document.body?.innerText || "");
    const canonicalUrl = meta.canonical || location.href;

    const title = normalizeTitle(
      firstTruthy(
        extractTitleFromJobPosting(jobPosting),
        pickText(selectors.title),
        meta.ogTitle,
        document.title
      )
    );
    const companyName = firstTruthy(
      cleanText(jobPosting?.hiringOrganization?.name),
      pickText(selectors.company),
      guessCompanyName(meta, platform),
      extractCompanyFromTitle(document.title)
    );
    const companyId = slugify(companyName || platform.id || location.hostname);
    const locationText = firstTruthy(
      locationFromJobPosting(jobPosting),
      pickText(selectors.location),
      extractLocationFromBody(bodyText)
    );
    const salary = firstTruthy(
      salaryFromJobPosting(jobPosting),
      pickText(selectors.salary),
      extractSalaryFromText(bodyText)
    );
    const employmentType = firstTruthy(
      employmentTypeFromJobPosting(jobPosting),
      pickText(selectors.employmentType),
      extractEmploymentType(bodyText)
    );
    const remotePolicy = firstTruthy(
      remotePolicyFromJobPosting(jobPosting),
      pickText(selectors.remotePolicy),
      extractRemotePolicy(bodyText, locationText)
    );
    const descriptionText = cleanText(
      stripHtml(jobPosting?.description) || pickText(selectors.description, 2400) || bodyText
    );
    const summary = descriptionText.slice(0, 240);
    const publishedSource = firstTruthy(
      cleanText(jobPosting?.datePosted),
      cleanText(jobPosting?.datePublished),
      meta.articlePublishedTime,
      pickText(selectors.published),
      extractDateSnippet(bodyText)
    );
    const publishedAt = parseDateValue(publishedSource);
    const publishedLabel = publishedAt
      ? formatDateTime(publishedAt)
      : firstTruthy(cleanText(publishedSource), "发布时间未标明");
    const applyUrl = firstTruthy(
      pickApplyUrl(selectors.apply),
      canonicalizeUrl(meta.applyUrl),
      canonicalizeUrl(location.href)
    );
    const logo = firstTruthy(
      cleanText(jobPosting?.hiringOrganization?.logo),
      meta.ogImage,
      pickAttr(selectors.logo, "src")
    );
    const tags = [
      employmentType,
      remotePolicy,
      ...collectTexts(selectors.tags).slice(0, 6)
    ]
      .map(cleanText)
      .filter(Boolean)
      .filter((value, index, array) => array.indexOf(value) === index)
      .slice(0, 6);

    let confidence = 0;
    if (jobPosting) {
      confidence += 3;
    }
    if (title && title.length >= 2) {
      confidence += 1;
    }
    if (companyName) {
      confidence += 1;
    }
    if (summary.length >= 60) {
      confidence += 1;
    }
    if (looksLikeDetailUrl(location.href, platform)) {
      confidence += 1;
    }
    if (applyUrl) {
      confidence += 1;
    }

    if (!title || confidence < 4) {
      return {
        ok: false,
        error: "未能识别为职位详情页，请切到公开职位详情页后再试"
      };
    }

    return {
      ok: true,
      job: {
        id: slugify(canonicalUrl),
        url: canonicalizeUrl(canonicalUrl),
        applyUrl: canonicalizeUrl(applyUrl) || canonicalizeUrl(canonicalUrl),
        title,
        companyId,
        companyName: companyName || "未识别公司",
        platformId: platform.id,
        platformLabel: platform.label,
        location: locationText,
        salary,
        employmentType,
        remotePolicy,
        summary,
        tags,
        publishedAt,
        publishedLabel,
        importedAt: Date.now(),
        logo
      }
    };
  } catch (error) {
    return {
      ok: false,
      error: error?.message || "职位识别失败"
    };
  }

  function detectPlatform(url) {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();

    if (hostname.includes("zhipin.com")) {
      return { id: "boss", label: "BOSS 直聘" };
    }
    if (hostname.includes("zhaopin.com")) {
      return { id: "zhilian", label: "智联招聘" };
    }
    if (hostname.includes("lagou.com")) {
      return { id: "lagou", label: "拉勾" };
    }
    if (hostname.includes("liepin.com")) {
      return { id: "liepin", label: "猎聘" };
    }
    if (hostname.includes("linkedin.com")) {
      return { id: "linkedin", label: "LinkedIn" };
    }
    if (hostname.includes("greenhouse.io")) {
      return { id: "greenhouse", label: "Greenhouse" };
    }
    if (hostname.includes("lever.co")) {
      return { id: "lever", label: "Lever" };
    }
    if (hostname.includes("ashbyhq.com")) {
      return { id: "ashby", label: "Ashby" };
    }
    if (hostname.includes("myworkdayjobs.com")) {
      return { id: "workday", label: "Workday" };
    }
    return { id: "generic", label: hostname.replace(/^www\./, "") };
  }

  function mergeSelectors(common, override) {
    const result = {};
    const keys = new Set([...Object.keys(common), ...Object.keys(override)]);

    keys.forEach((key) => {
      result[key] = [...(override[key] || []), ...(common[key] || [])];
    });

    return result;
  }

  function readMeta() {
    const pick = (selector) => document.querySelector(selector)?.content?.trim() || "";
    const applyAnchor = Array.from(document.querySelectorAll("a[href]")).find((node) =>
      /(apply|申请|投递|立即申请)/i.test(cleanText(node.textContent || node.getAttribute("aria-label") || ""))
    );

    return {
      ogTitle: pick('meta[property="og:title"]') || pick('meta[name="twitter:title"]'),
      ogImage: pick('meta[property="og:image"]') || pick('meta[name="twitter:image"]'),
      canonical: pick('link[rel="canonical"]'),
      articlePublishedTime: pick('meta[property="article:published_time"]'),
      siteName: pick('meta[property="og:site_name"]'),
      applyUrl: applyAnchor ? canonicalizeUrl(applyAnchor.href) : ""
    };
  }

  function collectJsonLdNodes() {
    return Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
      .map((node) => {
        try {
          return JSON.parse(node.textContent || "{}");
        } catch (_error) {
          return null;
        }
      })
      .filter(Boolean);
  }

  function findJobPosting(nodes) {
    for (const node of nodes) {
      const found = deepFindJobPosting(node);
      if (found) {
        return found;
      }
    }
    return null;
  }

  function deepFindJobPosting(node) {
    if (!node) {
      return null;
    }

    if (Array.isArray(node)) {
      for (const item of node) {
        const found = deepFindJobPosting(item);
        if (found) {
          return found;
        }
      }
      return null;
    }

    if (typeof node !== "object") {
      return null;
    }

    const typeValue = node["@type"];
    if (
      typeValue === "JobPosting" ||
      (Array.isArray(typeValue) && typeValue.includes("JobPosting"))
    ) {
      return node;
    }

    if (node["@graph"]) {
      return deepFindJobPosting(node["@graph"]);
    }

    for (const value of Object.values(node)) {
      const found = deepFindJobPosting(value);
      if (found) {
        return found;
      }
    }

    return null;
  }

  function extractTitleFromJobPosting(jobPosting) {
    if (!jobPosting) {
      return "";
    }
    return cleanText(jobPosting.title || jobPosting.name || "");
  }

  function pickText(selectors, maxLength = 600) {
    for (const selector of selectors || []) {
      const node = document.querySelector(selector);
      const text = cleanText(node?.innerText || node?.textContent || "");
      if (text) {
        return text.slice(0, maxLength);
      }
    }
    return "";
  }

  function pickAttr(selectors, attribute) {
    for (const selector of selectors || []) {
      const node = document.querySelector(selector);
      const value = cleanText(node?.getAttribute?.(attribute) || "");
      if (value) {
        try {
          return new URL(value, location.href).toString();
        } catch (_error) {
          return value;
        }
      }
    }
    return "";
  }

  function collectTexts(selectors) {
    const values = [];
    for (const selector of selectors || []) {
      document.querySelectorAll(selector).forEach((node) => {
        const text = cleanText(node.innerText || node.textContent || "");
        if (text) {
          values.push(text);
        }
      });
      if (values.length) {
        return values;
      }
    }
    return values;
  }

  function pickApplyUrl(selectors) {
    for (const selector of selectors || []) {
      const node = document.querySelector(selector);
      const href = node?.getAttribute?.("href");
      if (href) {
        try {
          return new URL(href, location.href).toString();
        } catch (_error) {
          return "";
        }
      }
    }

    const actionNode = Array.from(document.querySelectorAll("a[href]")).find((node) =>
      /(apply|application|申请|投递)/i.test(cleanText(node.textContent || node.getAttribute("aria-label") || ""))
    );

    return actionNode?.href || "";
  }

  function locationFromJobPosting(jobPosting) {
    if (!jobPosting?.jobLocation) {
      return "";
    }

    const locations = Array.isArray(jobPosting.jobLocation)
      ? jobPosting.jobLocation
      : [jobPosting.jobLocation];

    const formatted = locations
      .map((item) => {
        const address = item?.address || item;
        return cleanText(
          [
            address?.addressLocality,
            address?.addressRegion,
            address?.streetAddress,
            address?.addressCountry
          ]
            .filter(Boolean)
            .join(" ")
        );
      })
      .filter(Boolean);

    return formatted.join(" / ");
  }

  function salaryFromJobPosting(jobPosting) {
    const baseSalary = jobPosting?.baseSalary;
    if (!baseSalary) {
      return "";
    }

    if (typeof baseSalary === "string") {
      return cleanText(baseSalary);
    }

    const value = baseSalary.value || baseSalary;
    const currency = cleanText(baseSalary.currency || value.currency);
    const min = value.minValue ?? value.minvalue ?? "";
    const max = value.maxValue ?? value.maxvalue ?? "";
    const exact = value.value ?? "";

    if (min || max) {
      return `${currency ? `${currency} ` : ""}${min || "?"} - ${max || "?"}`.trim();
    }

    if (exact) {
      return `${currency ? `${currency} ` : ""}${exact}`.trim();
    }

    return "";
  }

  function employmentTypeFromJobPosting(jobPosting) {
    const value = jobPosting?.employmentType;
    if (Array.isArray(value)) {
      return cleanText(value.join(" / "));
    }
    return cleanText(value || "");
  }

  function remotePolicyFromJobPosting(jobPosting) {
    const locationType = cleanText(jobPosting?.jobLocationType || "");
    if (/TELECOMMUTE|REMOTE/i.test(locationType)) {
      return "远程";
    }
    return "";
  }

  function extractSalaryFromText(text) {
    const patterns = [
      /\$\s?\d[\d,]*(?:\s*-\s*\$\s?\d[\d,]*)?(?:\s*(?:USD|CNY|RMB|per year|\/year|\/yr))?/i,
      /\b\d{1,3}\s*[kK]\s*-\s*\d{1,3}\s*[kK]\b/,
      /\d{1,3}\s*-\s*\d{1,3}\s*万(?:\/年|\/月)?/,
      /\d{1,3}\s*[kK](?:\/月|\/年)?/
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match?.[0]) {
        return cleanText(match[0]);
      }
    }

    return "";
  }

  function extractEmploymentType(text) {
    const match = text.match(
      /(full[\s-]?time|part[\s-]?time|contract|temporary|intern(ship)?|全职|兼职|合同工|实习)/i
    );
    return cleanText(match?.[0] || "");
  }

  function extractRemotePolicy(text, locationText) {
    const source = `${text} ${locationText}`.toLowerCase();
    if (/hybrid|混合/.test(source)) {
      return "混合办公";
    }
    if (/remote|distributed|work from home|远程|居家|在家/.test(source)) {
      return "远程";
    }
    return "";
  }

  function extractLocationFromBody(text) {
    const match = text.match(
      /(北京市|上海市|深圳市|广州市|杭州市|成都市|苏州市|武汉市|南京市|西安市|Hong Kong|Singapore|Tokyo|New York|San Francisco|Seattle|London)/i
    );
    return cleanText(match?.[0] || "");
  }

  function extractDateSnippet(text) {
    const patterns = [
      /\b\d{4}[./-]\d{1,2}[./-]\d{1,2}(?:\s+\d{1,2}:\d{2})?\b/,
      /\d{4}年\d{1,2}月\d{1,2}日/,
      /\b\d+\s+(?:day|days|hour|hours|week|weeks)\s+ago\b/i,
      /\d+\s*(?:天|小时|周)前/,
      /\b(?:today|yesterday)\b/i,
      /(?:今天|昨天)/
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match?.[0]) {
        return cleanText(match[0]);
      }
    }

    return "";
  }

  function parseDateValue(value) {
    const input = cleanText(value);
    if (!input) {
      return 0;
    }

    if (/^\d{10,13}$/.test(input)) {
      const numeric = Number(input);
      return input.length === 13 ? numeric : numeric * 1000;
    }

    const relative = input.match(/(\d+)\s*(day|days|hour|hours|week|weeks|天|小时|周)前?/i);
    if (relative) {
      const amount = Number(relative[1]);
      const unit = relative[2].toLowerCase();
      const now = Date.now();
      if (/hour|小时/.test(unit)) {
        return now - amount * 60 * 60 * 1000;
      }
      if (/week|周/.test(unit)) {
        return now - amount * 7 * 24 * 60 * 60 * 1000;
      }
      return now - amount * 24 * 60 * 60 * 1000;
    }

    if (/today|今天/i.test(input)) {
      return Date.now();
    }

    if (/yesterday|昨天/i.test(input)) {
      return Date.now() - 24 * 60 * 60 * 1000;
    }

    const normalized = input
      .replace(/年|[./]/g, "/")
      .replace(/月/g, "/")
      .replace(/日/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const timestamp = Date.parse(normalized);
    return Number.isNaN(timestamp) ? 0 : timestamp;
  }

  function guessCompanyName(meta, platform) {
    if (meta.siteName && !/linkedin|greenhouse|lever|workday|ashby|boss|直聘|智联|拉勾|猎聘/i.test(meta.siteName)) {
      return meta.siteName;
    }

    const url = new URL(location.href);
    const parts = url.pathname.split("/").filter(Boolean);

    if (platform.id === "lever" && parts[0]) {
      return humanizeSlug(parts[0]);
    }
    if (platform.id === "greenhouse") {
      if (url.searchParams.get("for")) {
        return humanizeSlug(url.searchParams.get("for"));
      }
      if (parts[0]) {
        return humanizeSlug(parts[0]);
      }
    }
    if (platform.id === "ashby" && parts[0]) {
      return humanizeSlug(parts[0]);
    }
    if (platform.id === "workday" && parts[1]) {
      return humanizeSlug(parts[1]);
    }

    return "";
  }

  function extractCompanyFromTitle(title) {
    const value = cleanText(title);
    const match = value.match(/\bat\s+(.+)$/i);
    return cleanText(match?.[1] || "");
  }

  function normalizeTitle(title) {
    const value = cleanText(title);
    if (!value) {
      return "";
    }

    const jobApplicationMatch = value.match(/Job Application for (.+?) at /i);
    if (jobApplicationMatch?.[1]) {
      return cleanText(jobApplicationMatch[1]);
    }

    const stripped = value
      .replace(/\s+\|\s+(LinkedIn|Lever|Greenhouse|Ashby|Workday).*$/i, "")
      .replace(/\s+-\s+(LinkedIn|Lever|Greenhouse|Ashby|Workday).*$/i, "")
      .replace(/_BOSS直聘.*$/i, "")
      .replace(/_智联招聘.*$/i, "")
      .trim();

    const pipeParts = stripped.split("|").map(cleanText).filter(Boolean);
    if (pipeParts.length > 1) {
      return pipeParts[0];
    }

    return stripped;
  }

  function looksLikeDetailUrl(url, platform) {
    try {
      const parsed = new URL(url);
      const target = `${parsed.pathname}${parsed.search}`;
      if (platform.id === "boss") {
        return /\/job_detail\//i.test(target) || /\/web\/geek\/job\?/i.test(target);
      }
      if (platform.id === "zhilian") {
        return /\/jobdetail\//i.test(target) || /\/zhaopin\/[^/?#]+/i.test(target);
      }
      if (platform.id === "lagou") {
        return /\/jobs\/\d+\.html/i.test(target) || /\/wn\/jobs\/\d+/i.test(target);
      }
      if (platform.id === "liepin") {
        return /\/job\//i.test(target);
      }
      if (platform.id === "linkedin") {
        return /\/jobs\/view\//i.test(target);
      }
      if (platform.id === "greenhouse") {
        return /\/jobs\/\d+/i.test(target) || /job_app\?token=/i.test(target);
      }
      if (platform.id === "lever") {
        return /\/[0-9a-f]{8}-[0-9a-f-]{27,}/i.test(target);
      }
      if (platform.id === "ashby" || platform.id === "workday") {
        return /\/job\//i.test(target);
      }
      return /job|career|position|opening|vacancy/i.test(target);
    } catch (_error) {
      return false;
    }
  }

  function canonicalizeUrl(value) {
    try {
      const url = new URL(String(value || "").trim(), location.href);
      if (!/^https?:$/i.test(url.protocol)) {
        return "";
      }
      url.hash = "";
      return url.toString();
    } catch (_error) {
      return "";
    }
  }

  function stripHtml(value) {
    return cleanText(String(value || "").replace(/<[^>]+>/g, " "));
  }

  function firstTruthy(...values) {
    return values.find((value) => cleanText(value)) || "";
  }

  function cleanText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function slugify(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "");
  }

  function humanizeSlug(value) {
    return String(value || "")
      .replace(/[-_]+/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase())
      .trim();
  }

  function formatDateTime(timestamp) {
    return new Date(timestamp).toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }
}
