import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
  });
  page.on("pageerror", (e) => console.log(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 90));
  });
  await page.goto("http://127.0.0.1:8000");
  await page.waitForSelector(".pin", { timeout: 7000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "dashboard.png" });
  await page.locator(".card").first().click();
  await page.getByLabel("Weather layer").selectOption("1");
  await page.getByTitle("Play", { exact: true }).click();
  await page.waitForTimeout(900);
  await page.getByTitle("Pause").click();
  assert.ok(+(await page.getByLabel("Forecast hour").inputValue()) > 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: "mobile.png", fullPage: true });
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  await page.getByText("Calculate routes").click();
  await page.waitForSelector(".primary:not(:disabled)", { timeout: 60000 });
  console.log((await page.locator("aside").innerText()).slice(-550));
} finally {
  await browser.close();
}
