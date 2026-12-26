import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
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
  const records: unknown[] = [];
  const api = context.request;
  await api.patch("/api/preferences", {
    data: { hidePreviews: false, mirrorFlip: true, appearance: "day" },
  });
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
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("radio", { name: "Dreamer", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".perched:not(.leaving)")).toHaveCSS(
    "animation-name",
    "none",
  );
  await page.getByRole("radio", { name: "Dreamer", exact: true }).click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect
    .poll(
      async () =>
        (await (await api.get(`/api/conversations/${c.id}`)).json()).lastSideId,
    )
    .toBe(sides.find((s: { name: string }) => s.name === "Dreamer").id);
  const empty = await (
    await api.post("/api/conversations", {
      data: { title: "New conversation" },
    })
  ).json();
  for (const appearance of ["day", "night"])
    for (const width of [1440, 1024, 768, 390, 320]) {
      const height = width <= 720 ? 844 : 900;
      await api.patch("/api/preferences", { data: { appearance } });
      await page.setViewportSize({ width, height });
      async function check(screen: string) {
        await page.evaluate(() => document.fonts.ready);
        await expect(page.locator("html")).toHaveAttribute(
          "data-appearance",
          appearance,
        );
        const perched = page.locator(".perched:not(.leaving)");
        if (await perched.isVisible())
          await expect(perched).toHaveCSS("opacity", "1");
        const overflow = await page.evaluate(() => ({
          regions: [
            ...document.querySelectorAll<HTMLElement>(
              "main,.library,.chat,.side-modal,.settings-card,.messages",
            ),
          ]
            .filter((e) => e.getBoundingClientRect().width > 0)
            .map((e) => ({
              name: e.className,
              overflow: e.scrollWidth - e.clientWidth,
            })),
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
        expect(
          overflow.regions.filter((r) => r.overflow > 1),
          `${screen} ${appearance} ${width}: scrolling regions`,
        ).toEqual([]);
        records.push({ screen, appearance, width, ...overflow });
        if (
          output &&
          (width === 390 || width === 1440) &&
          [
            "Chat",
            "Library",
            "Sides",
            "Empty",
            "Welcome",
            "Settings",
            "Actions",
            "Keyboard",
            "Search",
          ].includes(screen)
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
      await expect(
        page.getByRole("button", { name: /The Boston offer/ }).first(),
      ).toBeVisible();
      await expect(page.locator(".side-manager")).toContainText("6 available");
      await check("Library");
      await page
        .getByRole("button", { name: "Search everything", exact: false })
        .click();
      await page.getByRole("textbox", { name: "Search journal" }).fill("river");
      await expect(
        page.getByRole("status").filter({ hasText: /messages? in/ }),
      ).toContainText("1 message");
      if (width === 1440 && appearance === "day") {
        await page
          .locator(".global-search select")
          .selectOption(
            sides.find((s: { name: string }) => s.name === "Critic").id,
          );
        await expect(
          page.getByRole("status").filter({ hasText: /messages? in/ }),
        ).toContainText("0 messages");
        await page.locator(".global-search select").selectOption("");
        await page.locator(".date-filter summary").click();
        await page.getByLabel("From date").fill("2099-01-01");
        await expect(
          page.getByRole("status").filter({ hasText: /messages? in/ }),
        ).toContainText("0 messages");
        await page.getByLabel("From date").fill("");
        await expect(
          page.getByRole("status").filter({ hasText: /messages? in/ }),
        ).toContainText("1 message");
      }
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
      await page.setViewportSize({ width, height: 560 });
      await check("Keyboard");
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await page.setViewportSize({ width, height });
      await page.getByRole("button", { name: /^Sides$/ }).click();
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
        viewport: { width, height },
      });
      const guest = await guestContext.newPage();
      await guest.goto("http://127.0.0.1:3187/");
      await expect(
        guest.getByRole("button", { name: "Continue with Google" }),
      ).toBeVisible();
      await guest.evaluate(() => document.fonts.ready);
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
      records.push({
        screen: "Welcome",
        appearance,
        width,
        document: await guest.evaluate(
          () => document.documentElement.scrollWidth,
        ),
      });
      await guestContext.close();
    }
  if (output)
    writeFileSync(
      join(output, "overflow.json"),
      JSON.stringify(records, null, 2),
    );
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
  const onboardingRecords: unknown[] = [];
  for (const appearance of ["day", "night"])
    for (const width of [1440, 1024, 768, 390, 320]) {
      await context.request.patch("/api/preferences", { data: { appearance } });
      await page.setViewportSize({ width, height: width <= 720 ? 844 : 900 });
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Which sides of you want to talk?" }),
      ).toBeVisible();
      const measured = await page.evaluate(() => ({
        document: document.documentElement.scrollWidth,
        card:
          document.querySelector(".settings-card")!.scrollWidth -
          document.querySelector(".settings-card")!.clientWidth,
      }));
      expect(measured.document).toBeLessThanOrEqual(width);
      expect(measured.card).toBeLessThanOrEqual(1);
      if (output && (width === 390 || width === 1440)) {
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({
          animations: "disabled",
          path: join(
            output,
            `FirstRun-${appearance === "day" ? "Wall" : "Dusk"}-${width}.png`,
          ),
        });
      }
      onboardingRecords.push({ appearance, width, ...measured });
    }
  if (output)
    writeFileSync(
      join(output, "first-run-overflow.json"),
      JSON.stringify(onboardingRecords, null, 2),
    );
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(
    page.getByRole("button", { name: "Start writing" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Coral", exact: true }).click();
  await page.getByRole("textbox", { name: "Coral name" }).fill("Coach");
  await page.getByRole("button", { name: "Violet", exact: true }).click();
  await page.getByRole("button", { name: "Start writing" }).click();
  await expect(
    page.getByRole("button", { name: "Sides", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sides", exact: true }).click();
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
  await page.getByRole("radio", { name: "Dusk", exact: true }).click();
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
  await context.request.patch("/api/preferences", {
    data: { hidePreviews: false },
  });
  const existing = await (
    await context.request.get("/api/conversations")
  ).json();
  let target = existing.find(
    (c: { title: string }) => c.title === "The Boston offer",
  );
  if (!target)
    target = await (
      await context.request.post("/api/conversations", {
        data: { title: "The Boston offer" },
      })
    ).json();
  await context.request.post(`/api/conversations/${target.id}/unpin`);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const card = page
    .locator(".library-entry")
    .filter({ has: page.getByRole("button", { name: /The Boston offer/ }) });
  await card.locator("summary").click();
  await card.getByRole("button", { name: "Pin", exact: true }).click();
  await expect(
    card.getByRole("button", {
      name: "Unpin",
      exact: true,
      includeHidden: true,
    }),
  ).toBeAttached();
  if (
    !(await card.locator("details").getAttribute("open")) &&
    !(await card
      .getByRole("button", { name: "Unpin", exact: true })
      .isVisible())
  )
    await card.locator("summary").click();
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
  await expect(
    page.getByRole("checkbox", { name: "Hide previews" }),
  ).toBeEnabled();
  await page.getByRole("checkbox", { name: "Hide previews" }).uncheck();
  await page
    .getByRole("combobox", { name: "Download format" })
    .selectOption("text");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export all data" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("selftalk-export.txt");
  const exported = await (await context.request.get("/api/export")).body();
  await page.locator("input[type=file]").setInputFiles({
    name: "made-up-journal.json",
    mimeType: "application/json",
    buffer: exported,
  });
  await expect(
    page.getByRole("dialog", { name: "Bring in a copy" }),
  ).toContainText("already here");
  await page.getByRole("button", { name: "Import this copy" }).click();
  await expect(page.locator(".toast")).toContainText("messages imported");
});
