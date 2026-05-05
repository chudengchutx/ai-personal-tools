const STORAGE_KEY = "jobRadarLibrary";

const JOB_STATUSES = [
  { id: "new", label: "待评估" },
  { id: "saved", label: "已收藏" },
  { id: "ready", label: "待投递" },
  { id: "applied", label: "已投递" },
  { id: "interview", label: "面试中" },
  { id: "closed", label: "已关闭" }
];

const JOB_STATUS_SET = new Set(JOB_STATUSES.map((item) => item.id));
const PLATFORM_PRIORITY = [
  "boss",
  "zhilian",
  "lagou",
  "liepin",
  "linkedin",
  "greenhouse",
  "lever",
  "ashby",
  "workday",
  "generic"
];

const jobUrlInput = document.getElementById("jobUrl");
const importBtn = document.getElementById("importBtn");
const importCurrentBtn = document.getElementById("importCurrentBtn");
const importCurrentPageListBtn = document.getElementById("importCurrentPageListBtn");
const favoriteCompanies = document.getElementById("favoriteCompanies");
const favoriteOnlyToggle = document.getElementById("favoriteOnlyToggle");
const keywordInput = document.getElementById("keywordInput");
const platformFilter = document.getElementById("platformFilter");
const statusFilter = document.getElementById("statusFilter");
const remoteOnlyToggle = document.getElementById("remoteOnlyToggle");
const selectVisibleBtn = document.getElementById("selectVisibleBtn");
const clearSelectionBtn = document.getElementById("clearSelectionBtn");
const companyList = document.getElementById("companyList");
const jobList = document.getElementById("jobList");
const emptyState = document.getElementById("emptyState");
const statusText = document.getElementById("statusText");
const favoriteCount = document.getElementById("favoriteCount");
const companyCount = document.getElementById("companyCount");
const jobCount = document.getElementById("jobCount");
const selectedCount = document.getElementById("selectedCount");
const feedTitle = document.getElementById("feedTitle");
const feedHint = document.getElementById("feedHint");
const openSelectedBtn = document.getElementById("openSelectedBtn");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const greetingText = document.getElementById("greetingText");
const welcomeSubtitle = document.getElementById("welcomeSubtitle");
const mirrorCardQuote = document.getElementById("mirrorCardQuote");
const mirrorCardMeta = document.getElementById("mirrorCardMeta");
const moodSpectrum = document.getElementById("moodSpectrum");
const patternList = document.getElementById("patternList");
const streakValue = document.getElementById("streakValue");
const clarityValue = document.getElementById("clarityValue");
const archiveValue = document.getElementById("archiveValue");
const selfProfile = document.getElementById("selfProfile");
const gentleReminder = document.getElementById("gentleReminder");
const insightTimeline = document.getElementById("insightTimeline");
const storyLine = document.getElementById("storyLine");
const storyMeta = document.getElementById("storyMeta");
const todayPrompt = document.getElementById("todayPrompt");
const reflectionPrompts = document.getElementById("reflectionPrompts");
const reflectionEditor = document.getElementById("reflectionEditor");
const growthTimeline = document.getElementById("growthTimeline");
const growthMeta = document.getElementById("growthMeta");
const reflectionTimerText = document.getElementById("reflectionTimerText");
const focusQuestionBtn = document.getElementById("focusQuestionBtn");
const generateInsightBtn = document.getElementById("generateInsightBtn");
const startTimerBtn = document.getElementById("startTimerBtn");
const mirrorRespondBtn = document.getElementById("mirrorRespondBtn");

let state = normalizeState();

bootstrap();

async function bootstrap() {
  const saved = await chrome.storage.local.get(STORAGE_KEY);
  state = normalizeState(saved[STORAGE_KEY]);
  syncControls();
render();
}

importBtn.addEventListener("click", async () => {
  const url = jobUrlInput.value.trim();
  if (!url) {
    setStatus("请输入职位详情链接", true);
    return;
  }

  setStatus("正在导入职位详情...");
  await importJob({ type: "import-job-detail", url });
});

importCurrentBtn.addEventListener("click", async () => {
  setStatus("正在读取当前职位页...");
  await importJob({ type: "import-current-job" });
});

importCurrentPageListBtn.addEventListener("click", async () => {
  setStatus("正在批量导入当前页面可见职位...");
  await importJobsFromCurrentPage();
});

favoriteOnlyToggle.addEventListener("change", async (event) => {
  state.showFavoritesOnly = event.target.checked;
  if (state.showFavoritesOnly && state.selectedCompanyId !== "all" && !isFavoriteCompany(state.selectedCompanyId)) {
    state.selectedCompanyId = "all";
  }
  await persist();
  render();
});

keywordInput.addEventListener("input", async (event) => {
  state.keyword = cleanText(event.target.value);
  await persist();
  render();
});

platformFilter.addEventListener("change", async (event) => {
  state.platformFilter = event.target.value;
  await persist();
  render();
});

statusFilter.addEventListener("change", async (event) => {
  state.statusFilter = event.target.value;
  await persist();
  render();
});

remoteOnlyToggle.addEventListener("change", async (event) => {
  state.remoteOnly = event.target.checked;
  await persist();
  render();
});

selectVisibleBtn.addEventListener("click", async () => {
  const visibleIds = getVisibleJobs().map((job) => job.id);
  if (!visibleIds.length) {
    setStatus("当前筛选下没有可勾选的职位", true);
    return;
  }

  state.selectedJobIds = [...new Set([...state.selectedJobIds, ...visibleIds])];
  await persist();
  render();
  setStatus(`已勾选当前筛选下的 ${visibleIds.length} 个职位`);
});

clearSelectionBtn.addEventListener("click", async () => {
  state.selectedJobIds = [];
  await persist();
  render();
  setStatus("已清空勾选");
});

openSelectedBtn.addEventListener("click", async () => {
  const jobs = getSelectedJobs();
  if (!jobs.length) {
    setStatus("请先勾选你想投递的职位", true);
    return;
  }

  try {
    const response = await chrome.runtime.sendMessage({
      type: "open-job-links",
      urls: jobs.map((job) => job.applyUrl || job.url)
    });

    if (!response?.ok) {
      throw new Error(response?.error || "批量打开失败");
    }

    setStatus(`已打开 ${response.count} 个职位链接，方便你逐个确认后投递`);
  } catch (error) {
    setStatus(error.message || "批量打开失败", true);
  }
});

exportCsvBtn.addEventListener("click", () => {
  const selectedJobs = getSelectedJobs();
  const rows = selectedJobs.length ? selectedJobs : getVisibleJobs();
  if (!rows.length) {
    setStatus("当前没有可导出的职位", true);
    return;
  }

  const csv = buildCsv(rows);
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `job-radar-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);

  setStatus(
    selectedJobs.length
      ? `已导出 ${rows.length} 个已勾选职位`
      : `已导出当前筛选下的 ${rows.length} 个职位`
  );
});

focusQuestionBtn?.addEventListener("click", () => {
  const prompt = buildReflectionPrompts(state.jobs)[0] || "如果今天只能温柔地诚实一次，你最想对自己说什么？";
  if (reflectionEditor) {
    reflectionEditor.value = `${prompt}\n\n`;
    reflectionEditor.focus();
  }
  setStatus("镜子已经为你展开一个问题，去反思空间看看吧。");
});

generateInsightBtn?.addEventListener("click", () => {
  renderMirrorExperience();
  setStatus("新的镜像洞察已经重新聚焦在最近的记录上。");
});

startTimerBtn?.addEventListener("click", () => {
  reflectionTimerText.textContent = "10 分钟计时已开始";
  setStatus("已开始 10 分钟深度反思。你不需要一次写对，只需要先写下真实。");
});

mirrorRespondBtn?.addEventListener("click", () => {
  const content = cleanText(reflectionEditor?.value);
  if (!content) {
    setStatus("先写下一点点内容，镜子才有东西可回应。", true);
    return;
  }

  const response = buildReflectionResponse(content);
  setStatus(response);
});

favoriteCompanies.addEventListener("click", async (event) => {
  const trigger = event.target.closest("[data-select-company]");
  if (!trigger) {
    return;
  }

  state.selectedCompanyId = trigger.dataset.selectCompany;
  await persist();
  render();
});

companyList.addEventListener("click", async (event) => {
  const companyButton = event.target.closest("[data-select-company]");
  if (companyButton) {
    state.selectedCompanyId = companyButton.dataset.selectCompany;
    await persist();
    render();
    return;
  }

  const favoriteButton = event.target.closest("[data-toggle-favorite-company]");
  if (!favoriteButton) {
    return;
  }

  toggleFavoriteCompany(favoriteButton.dataset.toggleFavoriteCompany);
  await persist();
  render();
});

jobList.addEventListener("click", async (event) => {
  const companyButton = event.target.closest("[data-select-company]");
  if (companyButton) {
    state.selectedCompanyId = companyButton.dataset.selectCompany;
    await persist();
    render();
    return;
  }

  const favoriteButton = event.target.closest("[data-toggle-favorite-company]");
  if (!favoriteButton) {
    return;
  }

  toggleFavoriteCompany(favoriteButton.dataset.toggleFavoriteCompany);
  await persist();
  render();
});

jobList.addEventListener("change", async (event) => {
  const checkbox = event.target.closest("[data-toggle-job]");
  if (checkbox) {
    toggleJobSelection(checkbox.dataset.toggleJob, checkbox.checked);
    await persist();
    render();
    return;
  }

  const statusSelect = event.target.closest("[data-set-status]");
  if (!statusSelect) {
    return;
  }

  setJobStatus(statusSelect.dataset.setStatus, statusSelect.value);
  await persist();
  render();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes[STORAGE_KEY]) {
    return;
  }

  state = normalizeState(changes[STORAGE_KEY].newValue);
  syncControls();
  render();
});

async function importJob(message) {
  try {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) {
      throw new Error(response?.error || "导入失败");
    }

    const existed = hasJob(response.job);
    const job = upsertJob(response.job);
    state.selectedCompanyId = job.companyId;
    state.selectedJobIds = [job.id, ...state.selectedJobIds.filter((id) => id !== job.id)];

    await persist();
    render();

    jobUrlInput.value = "";
    setStatus(existed ? `已更新 ${job.companyName} · ${job.title}` : `已导入 ${job.companyName} · ${job.title}`);
  } catch (error) {
    setStatus(error.message || "导入失败", true);
  }
}

async function importJobsFromCurrentPage() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "import-current-page-jobs" });
    if (!response?.ok) {
      throw new Error(response?.error || "批量导入失败");
    }

    let addedCount = 0;
    let updatedCount = 0;

    for (const rawJob of response.jobs || []) {
      if (hasJob(rawJob)) {
        updatedCount += 1;
      } else {
        addedCount += 1;
      }
      upsertJob(rawJob);
    }

    await persist();
    render();
    setStatus(
      `批量导入完成：新增 ${addedCount} 个，更新 ${updatedCount} 个，跳过 ${response.summary?.skippedCount || 0} 个`
    );
  } catch (error) {
    setStatus(error.message || "批量导入失败", true);
  }
}

function hasJob(rawJob) {
  const key = getJobKey(rawJob);
  if (!key) {
    return false;
  }
  return state.jobs.some((item) => getJobKey(item) === key);
}

function upsertJob(rawJob) {
  const normalized = normalizeJob(rawJob);
  const key = getJobKey(normalized);
  const index = state.jobs.findIndex((item) => getJobKey(item) === key);

  if (index >= 0) {
    const existing = state.jobs[index];
    state.jobs[index] = normalizeJob({
      ...existing,
      ...normalized,
      status: existing.status || normalized.status,
      importedAt: Date.now()
    });
    return state.jobs[index];
  }

  state.jobs.unshift(normalized);
  return normalized;
}

function normalizeState(input) {
  const normalized = {
    jobs: Array.isArray(input?.jobs) ? input.jobs.map(normalizeJob).filter((job) => job.id) : [],
    favoriteCompanies: Array.isArray(input?.favoriteCompanies) ? input.favoriteCompanies.map(cleanText) : [],
    selectedCompanyId: cleanText(input?.selectedCompanyId) || "all",
    showFavoritesOnly: Boolean(input?.showFavoritesOnly),
    keyword: cleanText(input?.keyword),
    platformFilter: cleanText(input?.platformFilter) || "all",
    statusFilter: cleanText(input?.statusFilter) || "all",
    remoteOnly: Boolean(input?.remoteOnly),
    selectedJobIds: Array.isArray(input?.selectedJobIds) ? input.selectedJobIds.map(cleanText) : []
  };

  const companyIds = new Set(normalized.jobs.map((job) => job.companyId));
  const jobIds = new Set(normalized.jobs.map((job) => job.id));

  normalized.favoriteCompanies = normalized.favoriteCompanies.filter((id) => companyIds.has(id));
  normalized.selectedJobIds = normalized.selectedJobIds.filter((id) => jobIds.has(id));

  if (normalized.selectedCompanyId !== "all" && !companyIds.has(normalized.selectedCompanyId)) {
    normalized.selectedCompanyId = "all";
  }

  if (normalized.platformFilter !== "all") {
    const platformIds = new Set(normalized.jobs.map((job) => job.platformId));
    if (!platformIds.has(normalized.platformFilter)) {
      normalized.platformFilter = "all";
    }
  }

  if (normalized.statusFilter !== "all" && !JOB_STATUS_SET.has(normalized.statusFilter)) {
    normalized.statusFilter = "all";
  }

  return normalized;
}

function normalizeJob(job) {
  const url = canonicalizeUrl(job?.url || job?.applyUrl || "");
  const applyUrl = canonicalizeUrl(job?.applyUrl || url);
  const title = cleanText(job?.title) || "未命名职位";
  const companyName = cleanText(job?.companyName) || "未识别公司";
  const companyId = cleanText(job?.companyId) || slugify(companyName);
  const platformId = cleanText(job?.platformId) || inferPlatformId(url);
  const platformLabel = cleanText(job?.platformLabel) || getPlatformLabel(platformId, url);
  const location = cleanText(job?.location);
  const salary = cleanText(job?.salary);
  const employmentType = cleanText(job?.employmentType);
  const remotePolicy = cleanText(job?.remotePolicy);
  const summary = cleanText(job?.summary).slice(0, 240);
  const tags = Array.isArray(job?.tags)
    ? [...new Set(job.tags.map(cleanText).filter(Boolean))].slice(0, 8)
    : [];
  const publishedAt = Number.isFinite(Number(job?.publishedAt)) ? Number(job.publishedAt) : 0;
  const publishedLabel = cleanText(job?.publishedLabel) || (publishedAt ? formatDateTime(publishedAt) : "发布时间未标明");
  const status = JOB_STATUS_SET.has(job?.status) ? job.status : "new";
  const importedAt = Number.isFinite(Number(job?.importedAt)) ? Number(job.importedAt) : Date.now();
  const logo = cleanText(job?.logo);
  const idSource = url || `${companyName}-${title}-${platformId}-${location}`;
  const id = cleanText(job?.id) || slugify(idSource).slice(0, 140);

  return {
    id,
    url,
    applyUrl,
    title,
    companyId,
    companyName,
    platformId,
    platformLabel,
    location,
    salary,
    employmentType,
    remotePolicy,
    summary,
    tags,
    publishedAt,
    publishedLabel,
    status,
    importedAt,
    logo
  };
}

function syncControls() {
  favoriteOnlyToggle.checked = state.showFavoritesOnly;
  keywordInput.value = state.keyword;
  remoteOnlyToggle.checked = state.remoteOnly;
}

function render() {
  const companies = getCompanies();

  if (state.showFavoritesOnly && state.selectedCompanyId !== "all" && !isFavoriteCompany(state.selectedCompanyId)) {
    state.selectedCompanyId = "all";
  }

  renderPlatformFilter();
  renderStatusFilter();
  renderFavoriteCompanies(companies);
  renderCompanyList(companies);
  renderJobs(getVisibleJobs());
  renderMirrorExperience();
}

function renderMirrorExperience() {
  renderWelcome();
  renderMoodSpectrum();
  renderPatternList();
  renderSelfProfile();
  renderInsightTimeline();
  renderStoryLine();
  renderReflectionPrompts();
  renderGrowthTimeline();
}

function renderPlatformFilter() {
  const platforms = new Map();
  state.jobs.forEach((job) => {
    platforms.set(job.platformId, job.platformLabel);
  });

  const sorted = [...platforms.entries()].sort((left, right) => {
    const leftIndex = PLATFORM_PRIORITY.indexOf(left[0]);
    const rightIndex = PLATFORM_PRIORITY.indexOf(right[0]);

    if (leftIndex !== rightIndex) {
      return (leftIndex === -1 ? 999 : leftIndex) - (rightIndex === -1 ? 999 : rightIndex);
    }

    return left[1].localeCompare(right[1], "zh-CN");
  });

  platformFilter.innerHTML = [
    `<option value="all">全部平台</option>`,
    ...sorted.map(([id, label]) => `<option value="${escapeAttribute(id)}">${escapeHtml(label)}</option>`)
  ].join("");
  platformFilter.value = state.platformFilter;
}

function renderStatusFilter() {
  statusFilter.innerHTML = [
    `<option value="all">全部状态</option>`,
    ...JOB_STATUSES.map((item) => `<option value="${item.id}">${item.label}</option>`)
  ].join("");
  statusFilter.value = state.statusFilter;
}

function renderFavoriteCompanies(companies) {
  const favorites = companies.filter((company) => state.favoriteCompanies.includes(company.id));
  favoriteCount.textContent = `${favorites.length} 组`;

  if (!favorites.length) {
    favoriteCompanies.innerHTML = `
      <div class="placeholder-card">
        <strong>还没有核心主题</strong>
        <span>在下方主题聚类或记录卡片里点“收藏公司”，这里会先作为你的重点镜像入口。</span>
      </div>
    `;
    return;
  }

  favoriteCompanies.innerHTML = favorites
    .map((company) => {
      const active = state.selectedCompanyId === company.id;
      return `
        <button class="company-chip ${active ? "active" : ""}" data-select-company="${escapeAttribute(company.id)}">
          <span class="company-chip__name">${escapeHtml(company.name)}</span>
          <span class="company-chip__meta">${company.jobCount} 条记录</span>
        </button>
      `;
    })
    .join("");
}

function renderCompanyList(companies) {
  companyCount.textContent = String(companies.length);

  if (!companies.length) {
    companyList.innerHTML = "";
    return;
  }

  const favoriteIds = new Set(state.favoriteCompanies);
  companyList.innerHTML = companies
    .map((company) => {
      const active = state.selectedCompanyId === company.id;
      const favorite = favoriteIds.has(company.id);
      const dimmed = state.showFavoritesOnly && !favorite;

      return `
        <article class="company-row ${active ? "active" : ""} ${dimmed ? "dimmed" : ""}">
          <button class="company-main" data-select-company="${escapeAttribute(company.id)}">
            <strong>${escapeHtml(company.name)}</strong>
            <span>${company.jobCount} 条记录</span>
            <span>${escapeHtml(company.platformSummary)}</span>
            <span>${escapeHtml(company.latestLabel)}</span>
          </button>
          <button
            class="favorite-toggle ${favorite ? "active" : ""}"
            data-toggle-favorite-company="${escapeAttribute(company.id)}"
            title="${favorite ? "取消收藏公司" : "收藏公司"}"
          >
            ${favorite ? "已聚焦" : "聚焦"}
          </button>
        </article>
      `;
    })
    .join("");
}

function renderJobs(jobs) {
  const selectedJobs = getSelectedJobs();
  selectedCount.textContent = `已勾选 ${selectedJobs.length} 条`;
  jobCount.textContent = `${jobs.length} 条`;
  feedTitle.textContent = getFeedTitle();
  feedHint.textContent = jobs.length
    ? `当前展示 ${jobs.length} 条镜像记录；批量操作优先作用于已勾选项`
    : "会优先按发布时间排序，缺失时回退到导入时间";

  openSelectedBtn.disabled = !selectedJobs.length;
  exportCsvBtn.disabled = !selectedJobs.length && !jobs.length;

  if (!jobs.length) {
    emptyState.style.display = "grid";
    jobList.innerHTML = "";
    return;
  }

  emptyState.style.display = "none";
  jobList.innerHTML = jobs
    .map((job) => {
      const selected = state.selectedJobIds.includes(job.id);
      const favorite = isFavoriteCompany(job.companyId);
      const chips = buildChips(job);
      const primaryUrl = job.applyUrl || job.url;
      const hasSecondaryLink = Boolean(job.applyUrl && job.url && job.applyUrl !== job.url);

      return `
        <article class="job-card ${selected ? "selected" : ""}">
          <label class="job-card__select">
            <input
              type="checkbox"
              data-toggle-job="${escapeAttribute(job.id)}"
              ${selected ? "checked" : ""}
            />
          </label>

          <div class="job-card__main">
            <div class="job-card__meta">
              <button
                class="inline-company ${favorite ? "active" : ""}"
                data-select-company="${escapeAttribute(job.companyId)}"
              >
                ${escapeHtml(job.companyName)}
              </button>
              <span class="platform-badge">${escapeHtml(job.platformLabel)}</span>
              ${job.location ? `<span>${escapeHtml(job.location)}</span>` : ""}
              <span>${escapeHtml(job.publishedLabel)}</span>
            </div>

            <h4>${escapeHtml(job.title)}</h4>
            <p>${escapeHtml(job.summary || "已抓取原始内容。你可以继续打开页面，也可以把它当成一条待整理的镜像记录。")}</p>

            ${
              chips.length
                ? `<div class="job-chip-row">${chips
                    .map((chip) => `<span class="job-chip">${escapeHtml(chip)}</span>`)
                    .join("")}</div>`
                : ""
            }
          </div>

          ${job.logo ? `<img class="job-card__logo" src="${escapeAttribute(job.logo)}" alt="" />` : ""}

          <div class="job-card__actions">
            <label class="status-picker">
              <span>状态</span>
              <select data-set-status="${escapeAttribute(job.id)}">
                ${JOB_STATUSES.map(
                  (item) =>
                    `<option value="${item.id}" ${item.id === job.status ? "selected" : ""}>${item.label}</option>`
                ).join("")}
              </select>
            </label>

              <button
              class="favorite-toggle ${favorite ? "active" : ""}"
              data-toggle-favorite-company="${escapeAttribute(job.companyId)}"
            >
              ${favorite ? "已聚焦主题" : "聚焦主题"}
            </button>

            ${
              primaryUrl
                ? `<a href="${escapeAttribute(primaryUrl)}" target="_blank" rel="noreferrer">${
                    hasSecondaryLink ? "打开原始入口" : "打开记录页面"
                  }</a>`
                : ""
            }
            ${
              hasSecondaryLink
                ? `<a href="${escapeAttribute(job.url)}" target="_blank" rel="noreferrer">原始详情</a>`
                : ""
            }
          </div>
        </article>
      `;
    })
    .join("");
}

function getCompanies() {
  const map = new Map();

  state.jobs.forEach((job) => {
    const existing = map.get(job.companyId) || {
      id: job.companyId,
      name: job.companyName,
      jobCount: 0,
      latestAt: 0,
      platforms: new Set()
    };

    existing.jobCount += 1;
    existing.latestAt = Math.max(existing.latestAt, job.publishedAt || job.importedAt || 0);
    if (job.platformLabel) {
      existing.platforms.add(job.platformLabel);
    }
    map.set(job.companyId, existing);
  });

  return [...map.values()]
    .map((item) => ({
      ...item,
      platformSummary: [...item.platforms].slice(0, 3).join(" / ") || "平台未识别",
      latestLabel: item.latestAt ? `最近更新 ${formatDateTime(item.latestAt)}` : "时间未标明"
    }))
    .sort((left, right) => {
      if (isFavoriteCompany(left.id) !== isFavoriteCompany(right.id)) {
        return isFavoriteCompany(left.id) ? -1 : 1;
      }
      return right.latestAt - left.latestAt;
    });
}

function getVisibleJobs() {
  const keyword = state.keyword.toLowerCase();

  return [...state.jobs]
    .filter((job) => {
      if (state.showFavoritesOnly && !isFavoriteCompany(job.companyId)) {
        return false;
      }

      if (state.selectedCompanyId !== "all" && job.companyId !== state.selectedCompanyId) {
        return false;
      }

      if (state.platformFilter !== "all" && job.platformId !== state.platformFilter) {
        return false;
      }

      if (state.statusFilter !== "all" && job.status !== state.statusFilter) {
        return false;
      }

      if (state.remoteOnly && !isRemoteFriendly(job)) {
        return false;
      }

      if (!keyword) {
        return true;
      }

      const haystack = [
        job.title,
        job.companyName,
        job.location,
        job.platformLabel,
        job.summary,
        job.salary,
        job.employmentType,
        job.remotePolicy,
        ...(job.tags || [])
      ]
        .join(" ")
        .toLowerCase();

      return haystack.includes(keyword);
    })
    .sort((left, right) => {
      const leftTime = left.publishedAt || left.importedAt || 0;
      const rightTime = right.publishedAt || right.importedAt || 0;
      return rightTime - leftTime;
    });
}

function getSelectedJobs() {
  const selectedIds = new Set(state.selectedJobIds);
  return state.jobs.filter((job) => selectedIds.has(job.id));
}

function buildChips(job) {
  return [job.salary, job.employmentType, job.remotePolicy, ...(job.tags || [])]
    .map(cleanText)
    .filter(Boolean)
    .slice(0, 6);
}

function isRemoteFriendly(job) {
  const text = [job.remotePolicy, job.location, job.summary, ...(job.tags || [])].join(" ").toLowerCase();
  return /remote|hybrid|distributed|work from home|远程|混合|居家|在家/.test(text);
}

function toggleFavoriteCompany(companyId) {
  if (state.favoriteCompanies.includes(companyId)) {
    state.favoriteCompanies = state.favoriteCompanies.filter((id) => id !== companyId);
    if (state.showFavoritesOnly && state.selectedCompanyId === companyId) {
      state.selectedCompanyId = "all";
    }
    return;
  }

  state.favoriteCompanies = [...state.favoriteCompanies, companyId];
}

function toggleJobSelection(jobId, checked) {
  if (checked) {
    state.selectedJobIds = [...new Set([...state.selectedJobIds, jobId])];
    return;
  }
  state.selectedJobIds = state.selectedJobIds.filter((id) => id !== jobId);
}

function setJobStatus(jobId, nextStatus) {
  if (!JOB_STATUS_SET.has(nextStatus)) {
    return;
  }

  state.jobs = state.jobs.map((job) => (job.id === jobId ? { ...job, status: nextStatus } : job));
}

function getFeedTitle() {
  if (state.selectedCompanyId !== "all") {
    const company = getCompanies().find((item) => item.id === state.selectedCompanyId);
    return company ? `${company.name} 的镜像记录` : "主题记录";
  }

  if (state.showFavoritesOnly) {
    return "核心主题记录";
  }

  if (state.keyword || state.platformFilter !== "all" || state.statusFilter !== "all" || state.remoteOnly) {
    return "筛选后的记录";
  }

  return "全部镜像记录";
}

function isFavoriteCompany(companyId) {
  return state.favoriteCompanies.includes(companyId);
}

async function persist() {
  await chrome.storage.local.set({
    [STORAGE_KEY]: {
      jobs: state.jobs,
      favoriteCompanies: state.favoriteCompanies,
      selectedCompanyId: state.selectedCompanyId,
      showFavoritesOnly: state.showFavoritesOnly,
      keyword: state.keyword,
      platformFilter: state.platformFilter,
      statusFilter: state.statusFilter,
      remoteOnly: state.remoteOnly,
      selectedJobIds: state.selectedJobIds
    }
  });
}

function buildCsv(rows) {
  const headers = [
    "公司",
    "职位",
    "平台",
    "状态",
    "地点",
    "薪资",
    "类型",
    "远程政策",
    "发布时间",
    "详情链接",
    "投递链接",
    "摘要"
  ];

  const values = rows.map((job) => [
    job.companyName,
    job.title,
    job.platformLabel,
    getStatusLabel(job.status),
    job.location,
    job.salary,
    job.employmentType,
    job.remotePolicy,
    job.publishedLabel,
    job.url,
    job.applyUrl,
    job.summary
  ]);

  return [headers, ...values]
    .map((row) =>
      row
        .map((cell) => `"${String(cell || "").replaceAll('"', '""')}"`)
        .join(",")
    )
    .join("\n");
}

function getStatusLabel(statusId) {
  return JOB_STATUSES.find((item) => item.id === statusId)?.label || "待评估";
}

function getJobKey(job) {
  return canonicalizeUrl(job?.url || job?.applyUrl || "");
}

function canonicalizeUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (!/^https?:$/i.test(url.protocol)) {
      return "";
    }
    url.hash = "";
    if (url.hostname.includes("linkedin.com")) {
      url.searchParams.delete("trackingId");
      url.searchParams.delete("refId");
    }
    return url.toString();
  } catch (_error) {
    return "";
  }
}

function inferPlatformId(url) {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    if (hostname.includes("zhipin.com")) {
      return "boss";
    }
    if (hostname.includes("zhaopin.com")) {
      return "zhilian";
    }
    if (hostname.includes("lagou.com")) {
      return "lagou";
    }
    if (hostname.includes("liepin.com")) {
      return "liepin";
    }
    if (hostname.includes("linkedin.com")) {
      return "linkedin";
    }
    if (hostname.includes("greenhouse.io")) {
      return "greenhouse";
    }
    if (hostname.includes("lever.co")) {
      return "lever";
    }
    if (hostname.includes("ashbyhq.com")) {
      return "ashby";
    }
    if (hostname.includes("myworkdayjobs.com")) {
      return "workday";
    }
  } catch (_error) {
    return "generic";
  }

  return "generic";
}

function getPlatformLabel(platformId, url) {
  const labels = {
    boss: "BOSS 直聘",
    zhilian: "智联招聘",
    lagou: "拉勾",
    liepin: "猎聘",
    linkedin: "LinkedIn",
    greenhouse: "Greenhouse",
    lever: "Lever",
    ashby: "Ashby",
    workday: "Workday",
    generic: "网页职位"
  };

  if (labels[platformId]) {
    return labels[platformId];
  }

  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch (_error) {
    return "网页职位";
  }
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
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

function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function setStatus(message, isError = false) {
  statusText.textContent = message;
  statusText.dataset.error = isError ? "true" : "false";
}

function renderWelcome() {
  const total = state.jobs.length;
  const now = new Date();
  const hour = now.getHours();
  const greeting =
    hour < 11 ? "早上好，小灯。" : hour < 18 ? "下午好，小灯。" : "晚上好，小灯。";
  const latest = [...state.jobs].sort((a, b) => (b.publishedAt || b.importedAt || 0) - (a.publishedAt || a.importedAt || 0))[0];
  const latestLabel = latest ? `${latest.companyName} · ${latest.title}` : "还没有新的镜像来源";

  greetingText.textContent = `${greeting} 今天的光，照见了什么？`;
  welcomeSubtitle.textContent = total
    ? `你已经累积了 ${total} 条记录。最近一次照见来自 ${latestLabel}。`
    : "先导入一条聊天、网页或线索，Light Mirror 就会开始形成你的第一层数字镜像。";

  mirrorCardQuote.textContent = buildMirrorQuote(state.jobs);
  mirrorCardMeta.textContent = total
    ? `基于 ${Math.min(total, 7)} 条近期记录自动生成`
    : "导入内容后，这里会出现属于你的每日一句镜像";
  streakValue.textContent = `${computeStreak(state.jobs)} 天`;
  clarityValue.textContent = `${computeClarityDelta(state.jobs)}%`;
  archiveValue.textContent = `${total} 条`;
  todayPrompt.textContent = buildReflectionPrompts(state.jobs)[0] || "如果今天只能留下一句最真实的话，你会写什么？";
}

function renderMoodSpectrum() {
  const moods = deriveMoodSeries(state.jobs);
  moodSpectrum.innerHTML = moods
    .map(
      (item) => `
        <div class="spectrum-bar">
          <div class="spectrum-bar__track">
            <div class="spectrum-bar__fill" style="height:${item.value}%"></div>
          </div>
          <span class="spectrum-bar__label">${escapeHtml(item.label)}</span>
        </div>
      `
    )
    .join("");
}

function renderPatternList() {
  const insights = buildPatternInsights(state.jobs);
  patternList.innerHTML = insights
    .map(
      (item) => `
        <article class="insight-item">
          <div class="insight-item__title">${escapeHtml(item.title)}</div>
          <p class="insight-item__body">${escapeHtml(item.body)}</p>
        </article>
      `
    )
    .join("");
}

function renderSelfProfile() {
  const profile = buildSelfProfile(state.jobs);
  selfProfile.innerHTML = profile
    .map(
      (item) => `
        <article class="tag-chip">
          <strong>${escapeHtml(item.label)}</strong>
          <span>${escapeHtml(item.value)}</span>
        </article>
      `
    )
    .join("");
  gentleReminder.textContent = buildGentleReminder(state.jobs);
}

function renderInsightTimeline() {
  const items = buildInsightTimeline(state.jobs);
  insightTimeline.innerHTML = items
    .map(
      (item) => `
        <article class="timeline-card">
          <div class="timeline-card__meta">${escapeHtml(item.meta)}</div>
          <div class="insight-item__title">${escapeHtml(item.title)}</div>
          <p class="timeline-card__body">${escapeHtml(item.body)}</p>
        </article>
      `
    )
    .join("");
}

function renderStoryLine() {
  const items = buildStoryLine(state.jobs);
  storyMeta.textContent = state.jobs.length ? `共串联 ${items.length} 个节点` : "等待第一段故事";
  storyLine.innerHTML = items
    .map(
      (item) => `
        <article class="story-card">
          <strong>${escapeHtml(item.title)}</strong>
          <p>${escapeHtml(item.body)}</p>
        </article>
      `
    )
    .join("");
}

function renderReflectionPrompts() {
  const prompts = buildReflectionPrompts(state.jobs);
  reflectionPrompts.innerHTML = prompts
    .map(
      (item, index) => `
        <article class="prompt-card">
          <div class="prompt-card__title">Prompt ${index + 1}</div>
          <p>${escapeHtml(item)}</p>
        </article>
      `
    )
    .join("");
}

function renderGrowthTimeline() {
  const items = buildGrowthTimeline(state.jobs);
  growthMeta.textContent = state.jobs.length ? `累计 ${state.jobs.length} 条记录` : "从第一条记录开始";
  growthTimeline.innerHTML = items
    .map(
      (item) => `
        <article class="growth-node">
          <div class="growth-node__title">${escapeHtml(item.title)}</div>
          <p>${escapeHtml(item.body)}</p>
        </article>
      `
    )
    .join("");
}

function buildMirrorQuote(jobs) {
  if (!jobs.length) {
    return "镜子还很安静，但它已经准备好温柔地接住你的第一段真实。";
  }

  const remoteCount = jobs.filter(isRemoteFriendly).length;
  const favoriteCountValue = state.favoriteCompanies.length;
  const uncertainKeywords = jobs.filter((job) =>
    /不确定|迷茫|方向|选择|压力|焦虑|future|uncertain/i.test([job.title, job.summary, ...(job.tags || [])].join(" "))
  ).length;

  if (uncertainKeywords >= 3) {
    return "你最近反复触碰不确定感，也许不是在退步，而是在靠近真正重要的选择。";
  }

  if (favoriteCountValue >= 3) {
    return "你已经开始主动聚焦真正重要的主题，这说明你的内在判断正在变清晰。";
  }

  if (remoteCount >= Math.ceil(jobs.length / 2)) {
    return "你似乎更珍惜那些能让自己保有空间与节奏的选择，这是很珍贵的自我保护。";
  }

  return "你最近持续把注意力带回内在，这本身就是一种发光。";
}

function computeStreak(jobs) {
  if (!jobs.length) {
    return 0;
  }

  const uniqueDays = new Set(
    jobs.map((job) => {
      const ts = job.publishedAt || job.importedAt || Date.now();
      return new Date(ts).toISOString().slice(0, 10);
    })
  );
  return Math.min(uniqueDays.size, 14);
}

function computeClarityDelta(jobs) {
  if (!jobs.length) {
    return 0;
  }

  const completeCount = jobs.filter((job) => job.summary || (job.tags || []).length || job.status !== "new").length;
  return Math.max(4, Math.min(97, Math.round((completeCount / jobs.length) * 100) - 38));
}

function deriveMoodSeries(jobs) {
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return labels.map((label, index) => {
    const base = 36 + ((jobs[index]?.title?.length || 0) % 32);
    const bonus = jobs[index] ? Math.min(26, (jobs[index].summary?.length || 0) / 10) : 0;
    return { label, value: Math.round(base + bonus) };
  });
}

function buildPatternInsights(jobs) {
  if (!jobs.length) {
    return [
      { title: "等待第一束光", body: "导入几条记录后，这里会自动提炼你最近反复出现的主题、情绪和选择模式。" },
      { title: "轻盈开始", body: "你不需要一次整理所有内容，只要先放进来一条真实的记录就够了。" }
    ];
  }

  const companies = getCompanies();
  const topCompany = companies[0];
  const latest = jobs[0];

  return [
    {
      title: "关注重心正在形成",
      body: topCompany
        ? `最近最密集的主题集中在“${topCompany.name}”，它像一个窗口，映照出你当前最在意的方向。`
        : "你开始形成更清晰的关注重心，镜子已经能看见一些稳定重复的主题。"
    },
    {
      title: "你倾向于先观察再行动",
      body: `当前共保存 ${jobs.length} 条记录，说明你习惯先收集线索、感受和选项，再慢慢确认自己的节奏。`
    },
    {
      title: "最近一次触发",
      body: latest
        ? `最近的记录来自 ${latest.companyName} · ${latest.title}。它可能是你此刻正在认真对待的一束光。`
        : "最近还没有新的触发事件。"
    }
  ];
}

function buildSelfProfile(jobs) {
  const companies = getCompanies();
  const platformMap = new Map();
  jobs.forEach((job) => {
    platformMap.set(job.platformId, (platformMap.get(job.platformId) || 0) + 1);
  });
  const dominantPlatform =
    [...platformMap.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "generic";

  return [
    { label: "价值取向", value: jobs.length > 4 ? "成长、清晰、真实连接" : "正在生成中" },
    { label: "思维习惯", value: state.keyword ? "带着问题深度反思型" : "先观察后判断型" },
    { label: "当前盲点", value: jobs.length > 6 ? "可能在过度收集之后推迟决定" : "样本还不够，但已能看见谨慎与敏感" },
    { label: "主要来源", value: getPlatformLabel(dominantPlatform, "") }
  ];
}

function buildGentleReminder(jobs) {
  if (!jobs.length) {
    return "当你愿意放下表现，只留下真实，镜子才会真正开始回应你。";
  }

  if (state.showFavoritesOnly) {
    return "你正在主动缩小噪音、保留核心主题，这是一种很成熟的自我照顾。";
  }

  if (jobs.some((job) => job.status === "applied" || job.status === "interview")) {
    return "镜子观察到，你已经不只是理解自己，也开始把理解转化成行动。";
  }

  return "镜子观察到，你很认真地对待每一条线索。温柔一点，也许答案会更快浮现。";
}

function buildInsightTimeline(jobs) {
  if (!jobs.length) {
    return [
      { meta: "开始之前", title: "你的镜像时间线会在这里出现", body: "导入内容后，Light Mirror 会把离散记录整理成可追踪的模式演化。" }
    ];
  }

  return jobs.slice(0, 4).map((job, index) => ({
    meta: index === 0 ? "最新触发" : `回看节点 ${index}`,
    title: `${job.companyName} · ${job.title}`,
    body:
      job.summary ||
      `这条记录来自 ${job.platformLabel}，可能触发了你对 ${job.location || "下一步方向"} 的进一步思考。`
  }));
}

function buildStoryLine(jobs) {
  if (!jobs.length) {
    return [{ title: "你的故事尚未展开", body: "当第一条记录进入档案，这里会开始串起你的变化、犹豫和发光时刻。" }];
  }

  const companies = getCompanies();
  const anchor = companies[0]?.name || "最近的主题";

  return [
    { title: "第一幕：开始聚焦", body: `你先是把注意力放在 ${anchor} 附近，像在测试什么值得继续靠近。` },
    { title: "第二幕：反复确认", body: "记录逐渐增多以后，你会对同类问题反复回看，这说明你并不是摇摆，而是在寻找真正匹配的方向。" },
    { title: "第三幕：准备行动", body: "当一些记录被标注、筛选或重新打开时，镜子会把这些动作理解为你正在从思考过渡到选择。" }
  ];
}

function buildReflectionPrompts(jobs) {
  const latest = jobs[0];
  const subject = latest ? `${latest.companyName} · ${latest.title}` : "今天最在意的那件事";

  return [
    `根据你最近关注的 ${subject}，你真正想靠近的不是结果，而是哪一种感受？`,
    "如果把所有外界评价先放下，你会如何描述自己此刻最真实的需要？",
    "当你说“我还不确定”的时候，背后更像是在保护什么，还是在等待什么？"
  ];
}

function buildGrowthTimeline(jobs) {
  if (!jobs.length) {
    return [
      { title: "Version 0.1", body: "你的成长轨迹会从第一条记录开始。每一次导入，都是在给未来的自己留下坐标。" }
    ];
  }

  const selectedCountValue = getSelectedJobs().length;

  return [
    { title: "Version 0.1 观察期", body: `已保存 ${jobs.length} 条记录，你开始把零散线索收束成可回看的档案。` },
    { title: "Version 0.2 聚焦期", body: `当前聚焦了 ${state.favoriteCompanies.length} 个核心主题，说明你已经在主动区分重要与噪音。` },
    { title: "Version 0.3 行动期", body: selectedCountValue ? `你勾选了 ${selectedCountValue} 条准备进一步处理的记录，行动已经开始形成。` : "当你开始勾选、标注和导出记录时，这里会点亮新的节点。" }
  ];
}

function buildReflectionResponse(content) {
  const length = content.length;
  if (length < 30) {
    return "镜子的回应：你已经开始了。先别急着把它写得完整，继续顺着这句话多写一点。";
  }

  if (/害怕|焦虑|担心|不安/.test(content)) {
    return "镜子的回应：我看到你在努力承接不安。也许此刻最重要的，不是马上解决，而是先确认这种感受为什么值得被理解。";
  }

  if (/想要|希望|期待/.test(content)) {
    return "镜子的回应：你的愿望已经变得更具体了。接下来可以问自己，哪个最小动作能让它从想法走向现实。";
  }

  return "镜子的回应：你写下的内容已经很有方向感。试着再补一句，“如果我足够相信自己，我下一步会怎么做？”";
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}
