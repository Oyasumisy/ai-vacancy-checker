import { expect, test } from "@playwright/test";

const SAMPLE_VACANCY =
  "Ищем Junior Manual QA в продуктовую финтех-команду. " +
  "Задачи: тестирование веб-интерфейсов и REST API (Postman), составление тест-кейсов и баг-репортов, проверка данных в SQL. " +
  "Условия: удалённый формат, гибкий график, неоплачиваемое тестовое задание на 3 дня.";

const MOCK_ANALYSIS = {
  roleTitle: "Junior Manual QA",
  companyName: "NovaPay",
  verdict: "apply",
  fitScore: 84,
  matchPercent: 84,
  summary: "Хорошее совпадение по стеку и формату работы, но уточни условия тестового задания.",
  strengths: ["Практика с Postman и DevTools", "Базовый SQL и учебные проекты"],
  gaps: ["Нет коммерческого опыта"],
  redFlags: ["Неоплачиваемое тестовое задание на 3 дня"],
  questionsForHr: [
    "Какой объём тестового задания и даётся ли по нему фидбек?",
    "Кто проводит онбординг и код/тест-ревью в первые недели?",
  ],
  coverLetter: "Здравствуйте! Интересна позиция Junior Manual QA в NovaPay.",
  meta: {
    model: "gemini-3.5-flash-lite",
    durationMs: 412,
    attempts: 1,
    fallbackUsed: false,
  },
};

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
  });
});

test("imports profile from resume text and preserves existing preferences", async ({
  page,
}) => {
  let sentBody: unknown = null;

  await page.route("**/api/profile/parse", async (route) => {
    sentBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        profile: {
          fullName: "Артем",
          skills: "Manual QA, Postman, SQL, DevTools",
          experience: "Студент 4 курса КН, учебные проекты",
          preferences: "гибрид или офис",
        },
        suggestedPresetName: "Manual QA",
        warnings: ["Не найден уровень английского"],
        meta: {
          model: "gemini-3.5-flash-lite",
          durationMs: 280,
          attempts: 1,
          fallbackUsed: false,
        },
      }),
    });
  });

  await page.goto("/check");
  await page
    .getByRole("button", { name: "Импортировать из резюме (PDF или текст)" })
    .click();
  await page.getByRole("button", { name: "Вставить текст" }).click();

  const resumeText =
    "Артем. Студент 4 курса КН. Навыки: Manual QA, Postman, SQL, DevTools. Ищу гибрид или офис.";
  await page
    .getByPlaceholder("Вставь скопированный текст своего резюме...")
    .fill(resumeText);

  await page.getByRole("button", { name: "Разобрать резюме" }).click();

  await expect(page.getByText("Предпросмотр перед подстановкой")).toBeVisible();
  await expect(page.getByText("Пресет: Manual QA")).toBeVisible();
  await expect(page.getByText("• Не найден уровень английского")).toBeVisible();

  const keepPrefsCheckbox = page.getByLabel(
    "Сохранить мои текущие фильтры и красные флаги"
  );
  await expect(keepPrefsCheckbox).toBeChecked();

  await page.getByRole("button", { name: "Применить в форму" }).click();

  expect(sentBody).toEqual({
    mode: "text",
    text: resumeText,
  });
  await expect(page.getByLabel("Имя для подписи в письме")).toHaveValue("Артем");
  await expect(page.getByLabel(/Навыки и стек/)).toHaveValue(
    "Manual QA, Postman, SQL, DevTools"
  );
  await expect(page.getByLabel("Опыт и уровень")).toHaveValue(
    "Студент 4 курса КН, учебные проекты"
  );
  await expect(page.getByLabel("Фильтры и красные флаги")).toHaveValue(
    "только удалёнка, минимум созвонов"
  );
  await expect(
    page.getByPlaceholder("Название пресета (напр. Manual QA)")
  ).toHaveValue("Manual QA");
});

test("analyzes vacancy, regenerates cover letter, and persists to tracker", async ({
  page,
}) => {
  let analyzeRequestBody: unknown = null;
  let letterRequestBody: unknown = null;

  await page.route("**/api/analyze", async (route) => {
    analyzeRequestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_ANALYSIS),
    });
  });

  await page.route("**/api/letter", async (route) => {
    letterRequestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        coverLetter: "Вітаю! Коротке супровідне повідомлення для NovaPay.",
        meta: {
          model: "gemini-3.8-flash",
          durationMs: 355,
          attempts: 1,
          fallbackUsed: false,
        },
      }),
    });
  });

  await page.goto("/check");
  await page.getByRole("button", { name: "QA", exact: true }).click();
  await page.getByLabel("Имя для подписи в письме").fill("Артем");
  await page
    .getByPlaceholder(
      "Вставь сюда описание вакансии целиком (требования, обязанности, условия)..."
    )
    .fill(SAMPLE_VACANCY);
  await page.locator("#letter-lang").selectOption("ru");
  await page.locator("#letter-format").selectOption("short");

  await page.getByRole("button", { name: "Проверить вакансию" }).click();

  const card = page.locator("article");
  await expect(
    card.getByRole("heading", { name: "Junior Manual QA" })
  ).toBeVisible();
  await expect(card.getByText("NovaPay", { exact: true })).toBeVisible();
  await expect(card.getByText("Откликаться")).toBeVisible();
  await expect(card.getByText("84%")).toBeVisible();
  await expect(card.getByText("Красные флаги вакансии")).toBeVisible();
  await expect(
    card.getByText("Неоплачиваемое тестовое задание на 3 дня")
  ).toBeVisible();
  await expect(card.getByText("Вопросы для HR / интервью")).toBeVisible();
  await expect(card.getByText(MOCK_ANALYSIS.coverLetter)).toBeVisible();
  await expect(card.getByText(/gemini-3\.5-flash-lite/)).toBeVisible();
  await expect(
    card.getByRole("link", { name: "Тренировать собеседование" })
  ).toHaveAttribute("href", /^\/interview\/.+/);

  expect(analyzeRequestBody).toMatchObject({
    vacancyText: SAMPLE_VACANCY,
    letterSettings: {
      language: "ru",
      format: "short",
    },
    profile: {
      fullName: "Артем",
    },
  });

  // Пересборка письма в ResultCard
  await card.getByRole("button", { name: "Пересобрать" }).click();
  const controls = card.locator("select");
  await controls.nth(0).selectOption("uk");
  await controls.nth(1).selectOption("short");
  await controls.nth(2).selectOption("friendly");
  await card.getByRole("button", { name: "Обновить письмо" }).click();

  await expect(
    card.getByText("Вітаю! Коротке супровідне повідомлення для NovaPay.")
  ).toBeVisible();
  expect(letterRequestBody).toMatchObject({
    roleTitle: "Junior Manual QA",
    companyName: "NovaPay",
    letterSettings: {
      language: "uk",
      format: "short",
    },
    tone: "friendly",
  });

  // Переход в трекер и проверка сохранения после reload
  await card.getByRole("link", { name: "Открыть трекер" }).click();
  await expect(page).toHaveURL(/\/tracker$/);
  await page.reload();

  const trackerCard = page.locator("article");
  await expect(
    trackerCard.getByRole("heading", { name: "Junior Manual QA" })
  ).toBeVisible();
  await expect(
    trackerCard.getByText("Вітаю! Коротке супровідне повідомлення для NovaPay.")
  ).toBeVisible();
});

test("validates inputs and surfaces 503 API errors cleanly", async ({
  page,
}) => {
  await page.route("**/api/analyze", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        error: "Модели Gemini сейчас перегружены (503). Попробуй позже.",
      }),
    });
  });

  await page.goto("/check");

  // Пустые навыки
  await page.getByRole("button", { name: "Проверить вакансию" }).click();
  await expect(
    page.getByText("Укажи хотя бы пару навыков в профиле.")
  ).toBeVisible();

  // Короткий текст вакансии
  await page.getByRole("button", { name: "QA", exact: true }).click();
  await page
    .getByPlaceholder(
      "Вставь сюда описание вакансии целиком (требования, обязанности, условия)..."
    )
    .fill("Короткий текст");
  await page.getByRole("button", { name: "Проверить вакансию" }).click();
  await expect(
    page.getByText("Вставь полный текст вакансии (минимум 20 символов).")
  ).toBeVisible();

  // Ошибка 503 от API
  await page
    .getByPlaceholder(
      "Вставь сюда описание вакансии целиком (требования, обязанности, условия)..."
    )
    .fill(SAMPLE_VACANCY);
  await page.getByRole("button", { name: "Проверить вакансию" }).click();
  await expect(
    page.getByText("Модели Gemini сейчас перегружены (503). Попробуй позже.")
  ).toBeVisible();
  await expect(page.getByText("Здесь появится разбор вакансии")).toBeVisible();
});