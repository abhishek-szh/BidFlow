import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
const p = await browser.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(8000);
const btn = (name, scope = p) =>
  scope.getByRole("button", { name, exact: true });
const fill = (k, v) => p.locator("[name=" + k + "]").fill(v);
const form = p.getByRole("dialog");
const save = async (name) => {
  await btn(name, form).click();
  await form.waitFor({ state: "hidden" });
};
async function quote(name, price) {
  await btn("Submit quote").click();
  await fill("carrier", name);
  await fill("freight", price);
  await fill("origin", "50");
  await fill("destination", "20");
  await fill("transit", "3");
}
try {
  await p.goto("http://127.0.0.1:" + process.argv[2]);
  await btn("Create RFQ").click();
  await p.keyboard.press("Escape");
  await form.waitFor({ state: "hidden" });
  await btn("Create RFQ").click();
  await fill("name", "Ocean route");
  await fill("reference", "TEST-123");
  await fill("forced", await p.locator("[name=initial_close]").inputValue());
  await btn("Create RFQ", form).click();
  await p.getByRole("alert").waitFor();
  const local = new Date(Date.now() + 3600000);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  await fill("forced", local.toISOString().slice(0, 16));
  await fill("window_minutes", "45");
  await save("Create RFQ");
  await btn("Submit quote").waitFor();
  const observer = await browser.newPage();
  await observer.goto(p.url());
  await observer.getByText("No quotes submitted yet.").waitFor();
  await quote("Atlas", "100");
  await save("Submit quote");
  await observer
    .getByRole("cell", { name: "Atlas" })
    .waitFor({ timeout: 8000 });
  await p.getByText("Extension", { exact: true }).last().waitFor();
  await quote("Atlas", "101");
  await btn("Submit quote", form).click();
  await p.getByRole("alert").waitFor();
  await fill("freight", "80");
  await save("Submit quote");
  await quote("Blue", "60");
  await save("Submit quote");
  await p.reload();
  const first = p.locator("tbody tr").first();
  await first.waitFor();
  assert.match(await first.innerText(), /L1.*Blue.*130.00/);
  await p.getByRole("button", { name: /All bids/ }).click();
  assert.equal(await p.locator("tbody tr").count(), 3);
  assert.equal(
    await p.locator("article").filter({ hasText: "Any bid within" }).count(),
    3,
  );
  await p.getByRole("link", { name: "All auctions" }).click();
  await p.getByRole("searchbox").fill("test-123");
  await p.getByRole("button", { name: /Active/ }).click();
  await p.getByText("Ocean route").waitFor();
  await p.setViewportSize({ width: 375, height: 812 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.getByText("Ocean route").click();
  await btn("Submit quote").waitFor();
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.deepEqual(errors, []);
  console.log("Edge workflow passed");
} catch (e) {
  console.log(await p.locator("body").innerText());
  throw e;
} finally {
  await browser.close();
}
