import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
  });
});

test("landing page navigates to analyzer page", async ({ page }) => {
  await expect(
    page.getByRole("heading", {
      name: "Не трать часы на отклики в пустоту — проверяй вакансии за 2 секунды",
    })
  ).toBeVisible();

  await expect(
    page.getByRole("heading", { name: "Честный скоринг и красные флаги" })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Fallback и observability" })
  ).toBeVisible();

  await page.getByRole("link", { name: "Открыть анализатор" }).click();
  await expect(page).toHaveURL(/\/check$/);
  await expect(
    page.getByRole("heading", { name: "Анализатор вакансий" })
  ).toBeVisible();
  await expect(page.getByText("Здесь появится разбор вакансии")).toBeVisible();
});

test("tracker loads demo data, toggles telemetry, filters, and persists notes", async ({
  page,
}) => {
  await page.goto("/tracker");
  await expect(
    page.getByRole("heading", { name: "Трекер откликов" })
  ).toBeVisible();
  await expect(page.getByText("локально (гость)")).toBeVisible();
  await expect(page.getByText("В трекере пока пусто")).toBeVisible();

  await page.getByRole("button", { name: "Демо-данные" }).click();
  await expect(page.getByText(/Загружено демо-вакансий: \d+/)).toBeVisible();
  await expect(page.getByText("Всего проверено")).toBeVisible();
  await expect(page.getByText("Среднее совпадение")).toBeVisible();

  const telemetryToggle = page.getByRole("button", { name: /Телеметрия ИИ/ });
  await expect(telemetryToggle).toBeVisible();
  await telemetryToggle.click();
  await expect(page.getByText("Скрыть")).toBeVisible();

  const searchInput = page.getByPlaceholder(
    "Поиск по роли, компании или заметкам..."
  );
  await searchInput.fill("zzznonexistentquery123");
  await expect(
    page.getByText("По текущим фильтрам ничего не найдено.")
  ).toBeVisible();
  await page.getByRole("button", { name: "Сбросить фильтры" }).click();

  const noteInput = page
    .getByPlaceholder("Заметка: контакт рекрутера, дата созвона...")
    .first();
  await noteInput.fill("Созвон с HR во вторник в 15:00");

  await page.reload();
  await expect(
    page.getByPlaceholder("Заметка: контакт рекрутера, дата созвона...").first()
  ).toHaveValue("Созвон с HR во вторник в 15:00");

  await page.getByRole("link", { name: "Сравнить" }).click();
  await expect(page).toHaveURL(/\/compare$/);
  await expect(
    page.getByRole("heading", { name: "Сравнение вакансий" })
  ).toBeVisible();
  await expect(page.getByText("Выбери вакансии для сравнения")).toBeVisible();
  await expect(page.getByText("Лучшее совпадение")).toBeVisible();
  await expect(page.getByText("Меньше красных флагов")).toBeVisible();
  await expect(page.getByText("Общие пробелы (приоритет)")).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "Критерий" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Копировать Markdown" })
  ).toBeVisible();
});

test("compare page empty state loads demo set", async ({ page }) => {
  await page.goto("/compare");
  await expect(
    page.getByText("Для сравнения нужно минимум 2 сохранённые вакансии")
  ).toBeVisible();

  await page.getByRole("button", { name: "Загрузить демо-данные" }).click();
  await expect(page.getByText(/Выбрано:\s*\d+\/3/)).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "Критерий" })
  ).toBeVisible();
});