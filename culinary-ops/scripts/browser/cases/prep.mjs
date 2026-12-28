import { launchBrowser, browserBaseUrl } from "../harness.mjs";
// Run against scripts/test-prep-postgres.sh with PREP_BROWSER_SMOKE=1.
// PREP_PLAYWRIGHT_MODULE may point to a bundled Playwright index.mjs.
import assert from "node:assert/strict";

const base = browserBaseUrl();
const browser = await launchBrowser();
const contexts = [];
async function login(role) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
  });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto(`${base}/login`);
  await page.getByLabel("Email").fill(`${role}@local.test`);
  await page.getByLabel("Password").fill("local-smoke-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(`${base}/`);
  return page;
}
try {
  const staff = await login("staff");
  await staff.goto(`${base}/prep-orders?date=2026-12-01`);
  assert.equal(
    await staff
      .getByRole("link", { name: "Closeout", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await staff.getByText("Borracho Beans", { exact: true }).count(),
    1,
  );
  await staff.goto(`${base}/prep-orders/requests?date=2026-12-02`);
  assert.equal(
    await staff.locator("select[name=destinationVenueId] option").count(),
    1,
  );
  await staff.getByRole("button", { name: "Start order" }).click();
  await staff.waitForURL(/prep-orders\/[a-z0-9]+$/);
  await staff.getByPlaceholder("Search recipes…").fill("Borracho");
  await staff.getByRole("button").filter({ hasText: "Borracho Beans" }).click();
  await staff.locator("input[name=requestedQty]").fill("2");
  await staff.locator("select[name=requestedUnit]").selectOption("qt");
  await staff.getByRole("button", { name: "Add", exact: true }).click();
  await staff.getByRole("button", { name: "Edit", exact: true }).waitFor();
  await staff.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = staff
    .locator("form")
    .filter({ has: staff.getByRole("button", { name: "Save", exact: true }) });
  await edit.locator("input[name=requestedQty]").fill("3");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await staff.getByText("Butcher, 3 qt", { exact: false }).waitFor();
  console.log("Chef ordering, editing and assigned venue checks passed.");
  const manager = await login("manager");
  for (const page of [staff, manager]) {
    for (const path of [
      "/prep-orders/closeout",
      "/prep-orders/report",
      "/prep-orders/transfers/missing",
    ]) {
      await page.goto(base + path);
      // Without the role, people land on Today (Daily prep is hidden since 2026-11-29).
      await page.waitForURL(`${base}/`);
    }
    for (const extension of ["export", "export-xlsx"]) {
      const response = await page.request.get(
        `${base}/prep-orders/report/${extension}?from=2026-12-01&to=2026-12-01`,
      );
      assert.equal(response.status(), 403);
    }
  }
  await manager.goto(`${base}/prep-orders?date=2026-12-01`);
  await manager
    .getByRole("button", { name: "Print prep sheet", exact: true })
    .click();
  await manager.waitForURL(/\/packet$/);
  await staff.goto(manager.url());
  assert.equal(await staff.getByText("Packet unavailable").count(), 0);
  console.log(
    "Manager packet generation, chef reprint and admin-only route/export checks passed.",
  );
  const admin = await login("admin");
  await admin.goto(`${base}/prep-orders/closeout?date=2026-12-01`);
  await admin.waitForLoadState("networkidle");
  const beans = admin
    .locator("form[data-worksheet-row]")
    .filter({
      has: admin.getByRole("heading", { name: "Borracho Beans", exact: true }),
    });
  const sauce = admin
    .locator("form[data-worksheet-row]")
    .filter({
      has: admin.getByRole("heading", { name: "Sauce", exact: true }),
    });
  assert.equal(
    await beans.getByLabel("Made (qt)", { exact: true }).inputValue(),
    "",
  );
  const madeBeans = beans.getByLabel("Made (qt)", { exact: true });
  const madeSauce = sauce.getByLabel("Made (qt)", { exact: true });
  await madeBeans.focus(); await madeBeans.press("Escape");
  assert.doesNotMatch(await admin.locator("[data-worksheet-grid]").innerText(), /Unsaved changes/);
  await madeBeans.fill("999"); await madeBeans.press("Escape");
  assert.equal(await madeBeans.inputValue(), "");
  await madeBeans.press("Enter");
  assert.equal(await madeSauce.evaluate(el => el === document.activeElement), true);
  await madeSauce.press("Shift+Enter");
  assert.equal(await madeBeans.evaluate(el => el === document.activeElement), true);
  await madeBeans.press("ArrowRight");
  assert.equal(await beans.getByLabel("Cook", { exact: true }).evaluate(el => el === document.activeElement), true);
  await admin.keyboard.press("ArrowDown");
  assert.equal(await sauce.getByLabel("Cook", { exact: true }).evaluate(el => el === document.activeElement), true);
  await admin.keyboard.press("Enter");
  assert.equal(await sauce.getByLabel("Cook", { exact: true }).evaluate(el => el === document.activeElement), true, "Bottom-row Enter must not submit accounting");
  assert.equal(await admin.getByRole("button", { name: "Save item results", exact: true }).count(), 0);
  await sauce.getByLabel("Made (qt)", { exact: true }).fill("9");
  await sauce.getByLabel("Cook", { exact: true }).fill("Keep my edit");
  await sauce.getByText("Notes & production details", { exact: false }).click();
  await sauce.getByLabel("Production notes").fill("Do not lose this note");
  await beans.getByRole("button", { name: "Use ordered quantities" }).click();
  await beans.getByLabel("Cook", { exact: true }).fill("Jeff");
  await beans.getByText("Notes & production details", { exact: false }).click();
  await beans
    .getByLabel("Production notes")
    .fill("Brewpub supplied the bacon.");
  const destination = beans
    .locator("[data-closeout-destination]")
    .filter({
      has: admin.getByRole("heading", { name: "Foxtown Brewing", exact: true }),
    });
  await destination.locator("summary").click();
  await destination
    .getByRole("button", { name: "Add supplied ingredient", exact: true })
    .click();
  await destination
    .getByLabel("Supplied ingredient", { exact: true })
    .selectOption({ label: "Bacon" });
  await destination.getByLabel("Supplied quantity", { exact: true }).fill("1");
  await destination
    .getByLabel("Supply note", { exact: true })
    .fill("Brewpub supplied the bacon.");
  await beans.locator("summary").filter({ hasText: "Labor" }).first().click();
  await beans.getByLabel("Dishwasher minutes", { exact: true }).fill("20");
  const actionRequest = admin.waitForRequest(
    (r) => r.method() === "POST" && r.headers()["next-action"],
  );
  await beans.getByRole("button", { name: "Preview charges" }).click();
  const captured = await actionRequest;
  await beans.getByRole("heading", { name: "Charges for this item" }).waitFor();
  const replay = await manager.request.post(captured.url(), {
    headers: {
      "next-action": captured.headers()["next-action"],
      "content-type": captured.headers()["content-type"],
    },
    data: captured.postData(),
    maxRedirects: 0,
  });
  assert.ok(
    // Refused: the action redirects to Today (Daily prep is hidden since 2026-11-29).
    /^\/(;|$)/.test(replay.headers()["x-action-redirect"] || ""),
    "manager must not invoke admin preview",
  );
  admin.once("dialog", (d) => d.dismiss());
  await admin
    .getByRole("link", { name: "View prep list", exact: true })
    .click();
  assert.ok(admin.url().includes("/closeout"));
  await beans.getByRole("button", { name: "Save item results" }).click();
  await admin.getByText("Made 8 qt", { exact: false }).waitFor();
  assert.equal(
    await sauce.getByLabel("Made (qt)", { exact: true }).inputValue(),
    "9",
  );
  assert.equal(
    await sauce.getByLabel("Cook", { exact: true }).inputValue(),
    "Keep my edit",
  );
  assert.equal(
    await sauce.getByLabel("Production notes").inputValue(),
    "Do not lose this note",
  );
  console.log(
    "Cost preview, forbidden action replay, unsaved warning and preservation across row saves passed.",
  );
  await sauce.getByRole("button", { name: "Use ordered quantities" }).click();
  await sauce.locator("summary").filter({ hasText: "Labor" }).first().click();
  await sauce.getByLabel("Dishwasher minutes", { exact: true }).fill("0");
  await sauce.getByRole("button", { name: "Preview charges" }).click();
  await sauce.getByRole("button", { name: "Save item results" }).click();
  await admin
    .getByText("All ordered items have results", { exact: false })
    .waitFor();
  await admin.getByRole("button", { name: "Finish day", exact: true }).click();
  await admin.getByText("Day finished", { exact: true }).waitFor();
  await admin.getByRole("link", { name: "Review & export accounting" }).click();
  await admin.waitForURL(/\/report\?from=2026-12-01&to=2026-12-01/);
  for (const extension of ["export", "export-xlsx"]) {
    const response = await admin.request.get(
      `${base}/prep-orders/report/${extension}?from=2026-12-01&to=2026-12-01`,
    );
    assert.equal(response.status(), 200);
    const bytes = await response.body();
    if (extension === "export")
      assert.ok(bytes.toString().includes("Brewpub supplied the bacon."));
    else assert.equal(bytes.subarray(0, 2).toString(), "PK");
  }
  console.log("Daily finish and accounting CSV/Excel downloads passed.");
} finally {
  for (const context of contexts) await context.close();
  await browser.close();
}
