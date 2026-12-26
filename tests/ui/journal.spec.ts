import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const cookie = {
  name: "authjs.session-token",
  value: "demo-writer",
  domain: "127.0.0.1",
  path: "/",
};
const output = process.env.SELFTALK_SCREENSHOTS;
test("real API journal flows and responsive screen matrix", async ({
  page,
  context,
  browser,
}) => {
  await context.addCookies([cookie]);
  const api = context.request;
  const preferences = await api.get("/api/preferences");
  expect(preferences.ok()).toBeTruthy();
  const state = await preferences.json();
  if (!state.onboarded) {
    const response = await api.post("/api/onboarding", {
      data: {
        sides: [
          { paletteKey: "Coral", name: "Critic" },
          { paletteKey: "Violet", name: "Dreamer" },
          { paletteKey: "Amber", name: "Planner" },
          { paletteKey: "Teal" },
          { paletteKey: "Blue" },
          { paletteKey: "Pink" },
        ],
      },
    });
    expect(response.ok()).toBeTruthy();
  }
  const sides = await (await api.get("/api/sides")).json();
  const conversations = await (await api.get("/api/conversations")).json();
  for (const c of conversations) await api.delete(`/api/conversations/${c.id}`);
  const c = await (
    await api.post("/api/conversations", {
      data: { title: "The Boston offer" },
    })
  ).json();
  for (const [name, body] of [
    ["Planner", "We said we’d decide by Friday."],
    [
      "Critic",
      "Rent there is almost half again what we pay now. That’s not nothing.",
    ],
    [
      "Dreamer",
      "I know. I just want one more day to sit with it. Walking by the river there felt like the version of me I keep putting off.",
    ],
    ["Planner", "Then let’s write down what would make it a yes."],
  ]) {
    expect(
      (
        await api.post("/api/messages", {
          data: {
            conversationId: c.id,
            authorSideId: sides.find((s: { name: string }) => s.name === name)
              .id,
            body,
          },
        })
      ).ok(),
    ).toBeTruthy();
  }
  const pinned = await (
    await api.post("/api/conversations", { data: { title: "Morning pages" } })
  ).json();
  await api.post(`/api/conversations/${pinned.id}/pin`);
  await api.post("/api/messages", {
    data: {
      conversationId: pinned.id,
      authorSideId: sides[0].id,
      body: "Slept badly but the light through the blinds was nice.",
    },
  });
  await page.goto("/");
  await expect(
    page
      .getByRole("button", { name: "The Boston offer", exact: false })
      .first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "The Boston offer", exact: false })
    .first()
    .click();
  await expect(page.getByRole("article")).toHaveCount(4);
  await page.getByRole("radio", { name: "Dreamer", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Writing as Dreamer" }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Message as Dreamer" })
    .fill("A small first step.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.getByRole("article")).toHaveCount(5);
  await page.getByRole("button", { name: /A small first step/ }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Message as Dreamer" })
    .fill("An edited first step.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /An edited first step/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /An edited first step/ }).click();
  await page.getByRole("button", { name: "Delete message" }).click();
  await expect(page.getByRole("article")).toHaveCount(4);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("article")).toHaveCount(5);
  const empty = await (
    await api.post("/api/conversations", {
      data: { title: "New conversation" },
    })
  ).json();
  for (const appearance of ["day", "night"])
    for (const width of [1440, 1024, 768, 390, 320]) {
      await api.patch("/api/preferences", { data: { appearance } });
      await page.setViewportSize({ width, height: 900 });
      async function check(screen: string) {
        await page.evaluate(() => document.fonts.ready);
      const perched=page.locator(".perched:not(.leaving)");if(await perched.count())await expect(perched).toHaveCSS("opacity","1");
        const overflow = await page.evaluate(() => ({
          viewport: innerWidth,
          document: document.documentElement.scrollWidth,
          offenders: [...document.querySelectorAll("main *")]
            .filter((e) => {
              const r = e.getBoundingClientRect();
              const style = getComputedStyle(e);
              return (
                style.position !== "absolute" &&
                r.width > 0 &&
                (r.left < -1 || r.right > innerWidth + 1) &&
                !e.closest(".side-rail")
              );
            })
            .map((e) => e.className)
            .slice(0, 10),
        }));
        expect(
          overflow.document,
          `${screen} ${appearance} ${width}: ${JSON.stringify(overflow)}`,
        ).toBeLessThanOrEqual(width);
        if (
          output &&
          (width === 390 || width === 1440) &&
          ["Chat", "Library", "Sides", "Empty", "Welcome", "Settings"].includes(
            screen,
          )
        ) {
          mkdirSync(output, { recursive: true });
          await page.screenshot({
            animations: "disabled",
            path: join(
              output,
              `${screen}-${appearance === "day" ? "Wall" : "Dusk"}-${width}.png`,
            ),
          });
        }
      }
      await page.goto("/");
      await expect(page.getByText("Pinned", { exact: true })).toBeVisible();
      await check("Library");
      await page
        .getByRole("button", { name: "Search everything", exact: false })
        .click();
      await page.getByRole("textbox", { name: "Search journal" }).fill("river");
      await expect(
        page.getByRole("status").filter({ hasText: "messages in" }),
      ).toContainText("1 messages");
      await check("Search");
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page
        .getByRole("button", { name: "The Boston offer", exact: false })
        .first()
        .click();
      await expect(page.getByRole("article")).toHaveCount(5);
      await check("Chat");
      await page.getByRole("button", { name: /We said we/ }).click();
      await expect(
        page.getByRole("group", { name: "Message actions" }),
      ).toBeVisible();
      await check("Actions");
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await page.getByRole("textbox", { name: /Message as/ }).focus();
      await check("Keyboard");
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page
        .getByRole("button", { name: width > 720 ? /Sides ·/ : /^Sides$/ })
        .click();
      await expect(
        page.getByRole("heading", { name: "Your sides" }),
      ).toBeVisible();
      await check("Sides");
      await page.getByRole("button", { name: "Close sides" }).click();
      if (width <= 720)
        await page
          .getByRole("button", { name: "Back to conversations" })
          .click();
      await page
        .getByRole("button", { name: "New conversation", exact: false })
        .first()
        .click();
      await expect(
        page.getByText("Nobody's said anything yet.", { exact: false }),
      ).toBeVisible();
      await check("Empty");
      await page.goto("/settings");
      await expect(
        page.getByRole("heading", { name: "Settings", exact: true }),
      ).toBeVisible();
      await check("Settings");
      const guestContext = await browser.newContext({
        viewport: { width, height: 900 },
      });
      const guest = await guestContext.newPage();
      await guest.goto("http://127.0.0.1:3187/");
      await expect(
        guest.getByRole("button", { name: "Continue with Google" }),
      ).toBeVisible();
      await guest.evaluate(
        (a) => document.documentElement.setAttribute("data-appearance", a),
        appearance,
      );
      expect(
        await guest.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (output && (width === 390 || width === 1440))
        await guest.screenshot({
          animations: "disabled",
          path: join(
            output,
            `Welcome-${appearance === "day" ? "Wall" : "Dusk"}-${width}.png`,
          ),
        });
      await guestContext.close();
    }
  await api.delete(`/api/conversations/${empty.id}`);
});
test("first run chooses two sides, saves names and supports keyboard reorder", async ({
  page,
  context,
}) => {
  await context.addCookies([{ ...cookie, value: "demo-new-writer" }]);
  await context.request.delete("/api/data");
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Which sides of you want to talk?" }),
  ).toBeVisible();
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(
    page.getByRole("button", { name: "Start writing" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Coral", exact: true }).click();
  await page.getByRole("textbox", { name: "Coral name" }).fill("Coach");
  await page.getByRole("button", { name: "Violet", exact: true }).click();
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(
    page.getByRole("button", { name: "Sides · 2 available" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sides · 2 available" }).click();
  await page.getByRole("button", { name: "Coach", exact: true }).click();
  await page.getByRole("textbox", { name: "Side name" }).fill("Kind coach");
  await page.getByRole("button", { name: "Move later", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Kind coach", exact: true }),
  ).toBeVisible();
  const sides = await (await context.request.get("/api/sides")).json();
  expect(sides.filter((s: { isEnabled: number }) => s.isEnabled)).toHaveLength(
    2,
  );
  expect(
    sides.some((s: { name: string }) => s.name === "Kind coach"),
  ).toBeTruthy();
  await page.getByRole("button", { name: "Close sides" }).click();
  await page.goto("/settings");
  await page
    .getByRole("combobox", { name: /Wall or Dusk/ })
    .selectOption("night");
  await expect(page.locator("html")).toHaveAttribute(
    "data-appearance",
    "night",
  );
  await page.getByRole("checkbox", { name: "Animate side switches" }).uncheck();
  await page.getByRole("checkbox", { name: "Hide previews" }).check();
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-animate", "false");
  await expect(page.locator("html")).toHaveAttribute(
    "data-appearance",
    "night",
  );
});

test("library pin, archive undo, preview preference, exports and import preview", async ({
  page,
  context,
}) => {
  await context.addCookies([cookie]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = page
    .locator(".library-entry")
    .filter({ has: page.getByRole("button", { name: /The Boston offer/ }) });
  await card.locator("summary").click();
  await card.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Unpin", exact: true }),
  ).toBeVisible();
  await card.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.locator(".archive-undo")).toContainText("Moved to Archive");
  await page
    .locator(".archive-undo")
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(
    page.getByRole("button", { name: /The Boston offer/ }),
  ).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("checkbox", { name: "Hide previews" }).check();
  await expect
    .poll(
      async () =>
        (await (await context.request.get("/api/preferences")).json())
          .hidePreviews,
    )
    .toBe(true);
  await page.goto("/");
  await expect(page.locator(".conversation-card small")).toHaveCount(0);
  await page.goto("/settings");
  await page.getByRole("checkbox", { name: "Hide previews" }).uncheck();
  await page
    .getByRole("combobox", { name: "Download format" })
    .selectOption("text");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export all data" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("selftalk-export.txt");
  const exported = await (await context.request.get("/api/export")).body();
  let previewSeen = false;
  page.on("dialog", async (dialog) => {
    previewSeen =
      dialog.message().includes("Import") &&
      dialog.message().includes("already here");
    await dialog.accept();
  });
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "made-up-journal.json",
      mimeType: "application/json",
      buffer: exported,
    });
  await expect(page.locator(".toast")).toContainText("messages imported");
  expect(previewSeen).toBe(true);
});
