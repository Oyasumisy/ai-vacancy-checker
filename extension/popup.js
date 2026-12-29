const PROD_API_URL = "https://ai-vacancy-checker.vercel.app";
const LOCAL_API_URL = "http://localhost:3000";
const MAX_VACANCY_CHARS = 16000;
const MAX_BODY_BYTES = 58000;
const MIN_RESUME_CHARS = 30;
const MAX_RESUME_CHARS = 40000;

const VERDICT_META = {
  apply: { label: "Откликаться", cls: "badge-apply" },
  maybe: { label: "Под вопросом", cls: "badge-maybe" },
  risk: { label: "Есть риски", cls: "badge-risk" },
  skip: { label: "Пропустить", cls: "badge-skip" },
};

const STORAGE_KEYS = {
  profile: "avc_profile",
  apiBaseUrl: "avc_api_base_url",
  letterSettings: "avc_letter_settings",
};

const el = (id) => document.getElementById(id);

const state = {
  apiBaseUrl: PROD_API_URL,
  profile: {
    fullName: "",
    skills: "",
    experience: "",
    preferences: "",
  },
  parsedResume: null,
};

function normalizeBaseUrl(raw) {
  const cleaned = String(raw || "").trim().replace(/\/+$/, "");
  if (cleaned === LOCAL_API_URL || cleaned === PROD_API_URL) {
    return cleaned;
  }
  return cleaned || PROD_API_URL;
}

function getValidatedApiBaseUrl(statusTargetId) {
  const apiBaseUrl = normalizeBaseUrl(el("apiBaseUrl").value || state.apiBaseUrl);
  if (apiBaseUrl !== PROD_API_URL && apiBaseUrl !== LOCAL_API_URL) {
    setStatus(
      statusTargetId,
      `Используй ${PROD_API_URL} или ${LOCAL_API_URL} (иначе нужно добавить домен в host_permissions).`,
      "error"
    );
    return null;
  }
  return apiBaseUrl;
}

function sanitizeSourceUrl(rawUrl) {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    return `${parsed.origin}${parsed.pathname}`.slice(0, 500);
  } catch {
    return undefined;
  }
}

function setStatus(targetId, text, type = "info") {
  const box = el(targetId);
  if (!text) {
    box.classList.add("hidden");
    box.textContent = "";
    box.classList.remove("error", "ok");
    return;
  }
  box.textContent = text;
  box.classList.remove("hidden", "error", "ok");
  if (type === "error") box.classList.add("error");
  if (type === "ok") box.classList.add("ok");
}

function updateCharCount() {
  const len = el("vacancyText").value.length;
  el("charCount").textContent = `${len} / ${MAX_VACANCY_CHARS}`;
}

function updateResumeCharCount() {
  const len = el("resumeTextInput").value.trim().length;
  el("resumeCharCount").textContent = `${len} / ${MAX_RESUME_CHARS}`;
}

function switchTab(tab) {
  const isCheck = tab === "check";
  el("checkView").classList.toggle("hidden", !isCheck);
  el("profileView").classList.toggle("hidden", isCheck);
  el("tabCheckBtn").classList.toggle("active", isCheck);
  el("tabProfileBtn").classList.toggle("active", !isCheck);
  el("tabCheckBtn").setAttribute("aria-selected", String(isCheck));
  el("tabProfileBtn").setAttribute("aria-selected", String(!isCheck));
}

function toggleImportSection(forceOpen) {
  const body = el("importBody");
  const nextOpen =
    typeof forceOpen === "boolean"
      ? forceOpen
      : body.classList.contains("hidden");
  body.classList.toggle("hidden", !nextOpen);
  el("toggleImportBtn").setAttribute("aria-expanded", String(nextOpen));
  el("importChevron").textContent = nextOpen ? "▴" : "▾";
  if (!nextOpen) {
    setStatus("resumeParseStatus", "");
  }
}

function switchImportTab(tab) {
  const isPage = tab === "page";
  el("importPagePanel").classList.toggle("hidden", !isPage);
  el("importTextPanel").classList.toggle("hidden", isPage);
  el("importTabPageBtn").classList.toggle("active", isPage);
  el("importTabTextBtn").classList.toggle("active", !isPage);
  setStatus("resumeParseStatus", "");
  clearResumePreview();
}

function openAppPath(path) {
  const base = normalizeBaseUrl(state.apiBaseUrl);
  chrome.tabs.create({ url: `${base}${path}` });
}

function extractPageText(maxChars) {
  const selected = String(window.getSelection() || "").trim();
  let source = "page";
  let raw = "";

  if (selected.length >= 40) {
    raw = selected;
    source = "selection";
  } else {
    const candidates = Array.from(
      document.querySelectorAll("main, article, [role='main']")
    );
    let bestText = "";
    for (const node of candidates) {
      const text = String(node.innerText || "").trim();
      if (text.length > bestText.length) {
        bestText = text;
      }
    }

    if (bestText.length >= 200) {
      raw = bestText;
      source = "article";
    } else {
      raw = String(document.body?.innerText || "").trim();
      source = "body";
    }
  }

  const normalized = raw
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const truncated = normalized.length > maxChars;
  return {
    text: truncated ? normalized.slice(0, maxChars) : normalized,
    source,
    truncated,
    pageTitle: document.title || "",
  };
}

async function grabActiveTabText(silentOnRestricted = false) {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
      el("pageSourceInfo").textContent = "Системная страница — вставь текст вручную";
      if (!silentOnRestricted) {
        setStatus(
          "statusBox",
          "Нельзя прочитать эту вкладку (поддерживаются только http/https-страницы).",
          "error"
        );
      }
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageText,
      args: [MAX_VACANCY_CHARS],
    });

    const data = results?.[0]?.result;
    if (!data?.text) {
      el("pageSourceInfo").textContent = "Текст не найден — выдели описание вручную";
      if (!silentOnRestricted) {
        setStatus("statusBox", "На странице не найден подходящий текст.", "error");
      }
      return;
    }

    el("vacancyText").value = data.text;
    updateCharCount();

    const sourceLabel =
      data.source === "selection"
        ? "Выделенный фрагмент"
        : data.source === "article"
          ? "Основной блок страницы"
          : "Вся страница";
    const cutLabel = data.truncated ? " (обрезано)" : "";
    const titlePart = data.pageTitle ? ` · ${data.pageTitle}` : "";
    el("pageSourceInfo").textContent = `${sourceLabel}${cutLabel}${titlePart}`;

    if (!silentOnRestricted) {
      setStatus("statusBox", "Текст вакансии подхвачен с вкладки.", "ok");
    }
  } catch (err) {
    el("pageSourceInfo").textContent = "Нет доступа к странице";
    if (!silentOnRestricted) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus("statusBox", `Не удалось прочитать вкладку: ${msg}`, "error");
    }
  }
}

function getScore(data) {
  const raw =
    data.fitScore !== undefined && data.fitScore !== null
      ? data.fitScore
      : data.matchPercent;
  const parsed = Number(String(raw ?? 0).replace(/[^\d.]/g, ""));
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

function createListSection(title, items, extraClass, ordered = false) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const block = document.createElement("div");
  block.className = `res-block ${extraClass}`;

  const heading = document.createElement("h3");
  heading.textContent = title;
  block.appendChild(heading);

  const list = document.createElement(ordered ? "ol" : "ul");
  for (const item of items) {
    const li = document.createElement("li");
    li.textContent = String(item);
    list.appendChild(li);
  }
  block.appendChild(list);
  return block;
}

function renderResult(data) {
  const card = el("resultCard");
  card.textContent = "";

  const verdictKey = VERDICT_META[data.verdict] ? data.verdict : "maybe";
  const verdictInfo = VERDICT_META[verdictKey];
  const score = getScore(data);

  const head = document.createElement("div");
  head.className = "res-head";

  const titleWrap = document.createElement("div");
  const role = document.createElement("h2");
  role.className = "res-role";
  role.textContent = data.roleTitle || "Роль не указана";
  const company = document.createElement("p");
  company.className = "res-company";
  company.textContent = data.companyName || "Компания не указана";
  titleWrap.appendChild(role);
  titleWrap.appendChild(company);

  const badge = document.createElement("span");
  badge.className = `badge ${verdictInfo.cls}`;
  badge.textContent = verdictInfo.label;

  head.appendChild(titleWrap);
  head.appendChild(badge);
  card.appendChild(head);

  const scoreWrap = document.createElement("div");
  const scoreRow = document.createElement("div");
  scoreRow.className = "score-row";
  const scoreLabel = document.createElement("span");
  scoreLabel.textContent = "Совпадение с профилем";
  const scoreVal = document.createElement("strong");
  scoreVal.textContent = `${score}%`;
  scoreRow.appendChild(scoreLabel);
  scoreRow.appendChild(scoreVal);

  const progress = document.createElement("div");
  progress.className = "progress";
  const fill = document.createElement("div");
  fill.className = "progress-fill";
  fill.style.width = `${score}%`;
  progress.appendChild(fill);

  scoreWrap.appendChild(scoreRow);
  scoreWrap.appendChild(progress);
  card.appendChild(scoreWrap);

  if (data.summary) {
    const summary = document.createElement("p");
    summary.className = "res-summary";
    summary.textContent = data.summary;
    card.appendChild(summary);
  }

  const sections = [
    createListSection("Красные флаги", data.redFlags, "flags"),
    createListSection("Сильные стороны", data.strengths, "strengths"),
    createListSection("Пробелы", data.gaps, "gaps"),
    createListSection("Вопросы для HR", data.questionsForHr, "questions", true),
  ];
  for (const section of sections) {
    if (section) card.appendChild(section);
  }

  if (data.coverLetter) {
    const letterBlock = document.createElement("div");
    letterBlock.className = "res-block";

    const letterHead = document.createElement("div");
    letterHead.className = "res-block-head";
    const heading = document.createElement("h3");
    heading.style.margin = "0";
    heading.textContent = "Сопроводительное письмо";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn-secondary btn-sm";
    copyBtn.textContent = "Копировать";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(data.coverLetter);
        copyBtn.textContent = "Скопировано";
        setTimeout(() => {
          copyBtn.textContent = "Копировать";
        }, 1600);
      } catch {
        setStatus("statusBox", "Не удалось скопировать в буфер обмена.", "error");
      }
    });

    letterHead.appendChild(heading);
    letterHead.appendChild(copyBtn);

    const letterText = document.createElement("p");
    letterText.className = "letter-box";
    letterText.textContent = data.coverLetter;

    letterBlock.appendChild(letterHead);
    letterBlock.appendChild(letterText);
    card.appendChild(letterBlock);
  }

  if (data.meta?.model) {
    const meta = document.createElement("div");
    meta.className = "res-meta";

    const modelSpan = document.createElement("span");
    const fallbackNote = data.meta.fallbackUsed ? " (фолбэк)" : "";
    modelSpan.textContent = `${data.meta.model}${fallbackNote}`;

    const timeSpan = document.createElement("span");
    timeSpan.textContent = `${data.meta.durationMs ?? 0} мс`;

    meta.appendChild(modelSpan);
    meta.appendChild(timeSpan);
    card.appendChild(meta);
  }

  card.classList.remove("hidden");
}

function clearResumePreview() {
  state.parsedResume = null;
  el("resumePreview").classList.add("hidden");
  el("resumeMeta").textContent = "";
  el("resumeWarnings").textContent = "";
  el("resumeWarnings").classList.add("hidden");
  el("keepPrefsLabel").classList.add("hidden");
  el("resumeRoleBadge").classList.add("hidden");
}

function setPreviewField(elementId, value, fallbackText) {
  const node = el(elementId);
  if (value) {
    node.textContent = value;
    node.classList.remove("muted");
  } else {
    node.textContent = fallbackText;
    node.classList.add("muted");
  }
}

function renderResumePreview(parsed) {
  state.parsedResume = parsed;

  const badge = el("resumeRoleBadge");
  if (parsed.suggestedPresetName) {
    badge.textContent = parsed.suggestedPresetName;
    badge.classList.remove("hidden");
  } else {
    badge.textContent = "";
    badge.classList.add("hidden");
  }

  setPreviewField(
    "previewFullName",
    parsed.profile.fullName,
    "не найдено — сохранится текущее"
  );
  setPreviewField(
    "previewSkills",
    parsed.profile.skills,
    "не найдено — сохранятся текущие"
  );
  setPreviewField(
    "previewExperience",
    parsed.profile.experience,
    "не найден — сохранится текущий"
  );
  setPreviewField(
    "previewPreferences",
    parsed.profile.preferences,
    "не указаны — сохранятся текущие"
  );

  const hasCurrentPrefs = el("profilePreferences").value.trim().length > 0;
  const showKeepPrefs = hasCurrentPrefs && Boolean(parsed.profile.preferences);
  el("keepPrefsLabel").classList.toggle("hidden", !showKeepPrefs);
  el("keepCurrentPrefs").checked = showKeepPrefs;

  const warningsList = el("resumeWarnings");
  warningsList.textContent = "";
  if (parsed.warnings.length > 0) {
    for (const warning of parsed.warnings) {
      const li = document.createElement("li");
      li.textContent = warning;
      warningsList.appendChild(li);
    }
    warningsList.classList.remove("hidden");
  } else {
    warningsList.classList.add("hidden");
  }

  el("resumeMeta").textContent = parsed.meta?.model
    ? `${parsed.meta.model} · ${parsed.meta.durationMs ?? 0} мс`
    : "";

  const preview = el("resumePreview");
  preview.classList.remove("hidden");
  preview.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function sendResumeParseRequest({ text, sourceUrl, busyButton, idleLabel }) {
  const apiBaseUrl = getValidatedApiBaseUrl("resumeParseStatus");
  if (!apiBaseUrl) return;

  const cleanText = String(text || "").trim();
  if (cleanText.length < MIN_RESUME_CHARS) {
    setStatus(
      "resumeParseStatus",
      `Текст резюме слишком короткий (минимум ${MIN_RESUME_CHARS} символов).`,
      "error"
    );
    return;
  }
  if (cleanText.length > MAX_RESUME_CHARS) {
    setStatus(
      "resumeParseStatus",
      `Текст длиннее ${MAX_RESUME_CHARS} символов — сократи его.`,
      "error"
    );
    return;
  }

  clearResumePreview();
  busyButton.disabled = true;
  busyButton.textContent = "Разбираем резюме...";
  setStatus("resumeParseStatus", "Отправляем резюме в Gemini через твой сервер...");

  try {
    const payload = { mode: "text", text: cleanText };
    if (sourceUrl) payload.sourceUrl = sourceUrl;

    const response = await fetch(`${apiBaseUrl}/api/profile/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const raw = await response.text();
    let data = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = null;
    }

    if (!response.ok) {
      if (response.status === 403) {
        setStatus(
          "resumeParseStatus",
          "Сервер отклонил Origin (403). Проверь ALLOWED_EXTENSION_IDS на Vercel.",
          "error"
        );
      } else {
        const msg =
          data && typeof data === "object" && typeof data.error === "string"
            ? data.error
            : `Ошибка сервера (${response.status}).`;
        setStatus("resumeParseStatus", msg, "error");
      }
      return;
    }

    if (!data || typeof data !== "object" || !data.profile) {
      setStatus(
        "resumeParseStatus",
        "Сервер вернул неожиданный формат ответа.",
        "error"
      );
      return;
    }

    const normalized = {
      profile: {
        fullName:
          typeof data.profile.fullName === "string" ? data.profile.fullName : "",
        skills:
          typeof data.profile.skills === "string" ? data.profile.skills : "",
        experience:
          typeof data.profile.experience === "string"
            ? data.profile.experience
            : "",
        preferences:
          typeof data.profile.preferences === "string"
            ? data.profile.preferences
            : "",
      },
      suggestedPresetName:
        typeof data.suggestedPresetName === "string"
          ? data.suggestedPresetName
          : "",
      warnings: Array.isArray(data.warnings)
        ? data.warnings.filter((item) => typeof item === "string")
        : [],
      meta: data.meta && typeof data.meta === "object" ? data.meta : undefined,
    };

    setStatus("resumeParseStatus", "");
    renderResumePreview(normalized);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus("resumeParseStatus", `Ошибка сети: ${msg}`, "error");
  } finally {
    busyButton.disabled = false;
    busyButton.textContent = idleLabel;
  }
}

async function importResumeFromActiveTab() {
  const btn = el("importFromTabBtn");
  const sourceInfo = el("resumeSourceInfo");
  clearResumePreview();
  sourceInfo.textContent = "";

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
      setStatus(
        "resumeParseStatus",
        "Нельзя прочитать эту вкладку (поддерживаются только http/https-страницы). Вставь текст вручную.",
        "error"
      );
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageText,
      args: [MAX_RESUME_CHARS],
    });

    const data = results?.[0]?.result;
    if (!data?.text) {
      setStatus(
        "resumeParseStatus",
        "Не удалось найти текст резюме на странице — выдели его вручную или вставь на вкладке «Вставить текст».",
        "error"
      );
      return;
    }

    const sourceLabel =
      data.source === "selection"
        ? "Выделенный фрагмент"
        : data.source === "article"
          ? "Основной блок страницы"
          : "Вся страница";
    const cutLabel = data.truncated ? " (обрезано)" : "";
    const titlePart = data.pageTitle ? ` · ${data.pageTitle}` : "";
    sourceInfo.textContent = `${sourceLabel}${cutLabel}${titlePart}`;

    await sendResumeParseRequest({
      text: data.text,
      sourceUrl: sanitizeSourceUrl(tab.url),
      busyButton: btn,
      idleLabel: "Забрать и разобрать резюме",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus(
      "resumeParseStatus",
      `Не удалось прочитать вкладку: ${msg}`,
      "error"
    );
  }
}

async function importResumeFromText() {
  await sendResumeParseRequest({
    text: el("resumeTextInput").value,
    sourceUrl: undefined,
    busyButton: el("parseResumeTextBtn"),
    idleLabel: "Разобрать текст",
  });
}

async function applyParsedResume() {
  if (!state.parsedResume) return;

  const extracted = state.parsedResume.profile;
  const currentFullName = el("profileFullName").value.trim();
  const currentSkills = el("profileSkills").value.trim();
  const currentExperience = el("profileExperience").value.trim();
  const currentPreferences = el("profilePreferences").value.trim();
  const keepPrefs = el("keepCurrentPrefs").checked;

  const nextProfile = {
    fullName: extracted.fullName || currentFullName,
    skills: extracted.skills || currentSkills,
    experience: extracted.experience || currentExperience,
    preferences:
      keepPrefs && currentPreferences
        ? currentPreferences
        : extracted.preferences || currentPreferences,
  };

  el("profileFullName").value = nextProfile.fullName;
  el("profileSkills").value = nextProfile.skills;
  el("profileExperience").value = nextProfile.experience;
  el("profilePreferences").value = nextProfile.preferences;

  state.profile = nextProfile;
  await chrome.storage.local.set({ [STORAGE_KEYS.profile]: nextProfile });

  const roleHint = state.parsedResume.suggestedPresetName;
  clearResumePreview();
  el("resumeTextInput").value = "";
  updateResumeCharCount();
  el("resumeSourceInfo").textContent = "";
  setStatus("resumeParseStatus", "");
  toggleImportSection(false);

  setStatus(
    "profileStatus",
    roleHint
      ? `Профиль обновлён из резюме (${roleHint}) и сохранён.`
      : "Профиль обновлён из резюме и сохранён.",
    "ok"
  );
}

async function loadSettings() {
  const saved = await chrome.storage.local.get([
    STORAGE_KEYS.profile,
    STORAGE_KEYS.apiBaseUrl,
    STORAGE_KEYS.letterSettings,
  ]);

  if (saved[STORAGE_KEYS.profile]) {
    state.profile = {
      ...state.profile,
      ...saved[STORAGE_KEYS.profile],
    };
  }
  state.apiBaseUrl = normalizeBaseUrl(saved[STORAGE_KEYS.apiBaseUrl] || PROD_API_URL);

  el("profileFullName").value = state.profile.fullName || "";
  el("profileSkills").value = state.profile.skills || "";
  el("profileExperience").value = state.profile.experience || "";
  el("profilePreferences").value = state.profile.preferences || "";
  el("apiBaseUrl").value = state.apiBaseUrl;

  const letter = saved[STORAGE_KEYS.letterSettings];
  if (letter?.language) el("letterLang").value = letter.language;
  if (letter?.format) el("letterFormat").value = letter.format;
}

async function saveSettings() {
  const profile = {
    fullName: el("profileFullName").value.trim(),
    skills: el("profileSkills").value.trim(),
    experience: el("profileExperience").value.trim(),
    preferences: el("profilePreferences").value.trim(),
  };
  const apiBaseUrl = getValidatedApiBaseUrl("profileStatus");
  if (!apiBaseUrl) return;

  state.profile = profile;
  state.apiBaseUrl = apiBaseUrl;

  await chrome.storage.local.set({
    [STORAGE_KEYS.profile]: profile,
    [STORAGE_KEYS.apiBaseUrl]: apiBaseUrl,
  });

  setStatus("profileStatus", "Профиль и адрес API сохранены.", "ok");
}

async function saveLetterPrefs() {
  await chrome.storage.local.set({
    [STORAGE_KEYS.letterSettings]: {
      language: el("letterLang").value,
      format: el("letterFormat").value,
    },
  });
}

async function analyzeVacancy() {
  const vacancyText = el("vacancyText").value.trim();
  if (!vacancyText) {
    setStatus("statusBox", "Сначала забери текст вакансии со страницы или вставь его вручную.", "error");
    return;
  }

  if (!state.profile.skills.trim()) {
    switchTab("profile");
    setStatus("profileStatus", "Укажи хотя бы навыки и нажми «Сохранить профиль».", "error");
    return;
  }

  const payload = {
    profile: state.profile,
    vacancyText,
    letterSettings: {
      language: el("letterLang").value,
      format: el("letterFormat").value,
    },
  };

  const bodyJson = JSON.stringify(payload);
  const byteSize = new TextEncoder().encode(bodyJson).length;
  if (byteSize > MAX_BODY_BYTES) {
    setStatus(
      "statusBox",
      "Слишком длинный текст для лимита API (60 КБ). Выдели только описание вакансии и повтори.",
      "error"
    );
    return;
  }

  const btn = el("analyzeBtn");
  btn.disabled = true;
  btn.textContent = "Анализируем...";
  el("resultCard").classList.add("hidden");
  setStatus("statusBox", "Отправляем запрос в Gemini через твой сервер...");

  try {
    const endpoint = `${normalizeBaseUrl(state.apiBaseUrl)}/api/analyze`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: bodyJson,
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    if (!response.ok) {
      if (response.status === 403) {
        setStatus(
          "statusBox",
          "Сервер отклонил Origin (403). Проверь ALLOWED_EXTENSION_IDS на Vercel.",
          "error"
        );
      } else {
        setStatus(
          "statusBox",
          data.error || `Ошибка сервера (${response.status}).`,
          "error"
        );
      }
      return;
    }

    setStatus("statusBox", "");
    renderResult(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStatus("statusBox", `Ошибка сети: ${msg}`, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Проанализировать";
  }
}

async function init() {
  await loadSettings();
  await grabActiveTabText(true);
  updateCharCount();
  updateResumeCharCount();

  el("tabCheckBtn").addEventListener("click", () => switchTab("check"));
  el("tabProfileBtn").addEventListener("click", () => switchTab("profile"));

  el("grabPageBtn").addEventListener("click", () => grabActiveTabText(false));
  el("vacancyText").addEventListener("input", updateCharCount);

  el("letterLang").addEventListener("change", saveLetterPrefs);
  el("letterFormat").addEventListener("change", saveLetterPrefs);

  el("analyzeBtn").addEventListener("click", analyzeVacancy);
  el("saveProfileBtn").addEventListener("click", saveSettings);

  el("toggleImportBtn").addEventListener("click", () => toggleImportSection());
  el("importTabPageBtn").addEventListener("click", () => switchImportTab("page"));
  el("importTabTextBtn").addEventListener("click", () => switchImportTab("text"));
  el("importFromTabBtn").addEventListener("click", importResumeFromActiveTab);
  el("parseResumeTextBtn").addEventListener("click", importResumeFromText);
  el("resumeTextInput").addEventListener("input", () => {
    updateResumeCharCount();
    setStatus("resumeParseStatus", "");
  });
  el("applyResumeBtn").addEventListener("click", applyParsedResume);
  el("cancelResumeBtn").addEventListener("click", () => {
    clearResumePreview();
    setStatus("resumeParseStatus", "");
  });
  el("openPdfOnSiteBtn").addEventListener("click", () => openAppPath("/check"));

  el("useProdUrlBtn").addEventListener("click", () => {
    el("apiBaseUrl").value = PROD_API_URL;
  });
  el("useLocalUrlBtn").addEventListener("click", () => {
    el("apiBaseUrl").value = LOCAL_API_URL;
  });

  el("openSiteBtn").addEventListener("click", () => openAppPath("/check"));
  el("openTrackerBtn").addEventListener("click", () => openAppPath("/tracker"));
  el("openCompareBtn").addEventListener("click", () => openAppPath("/compare"));
}

init();