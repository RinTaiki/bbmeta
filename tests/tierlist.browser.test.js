import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";
import { CLONE_META } from "../js/clone-meta.js";

test(
  "tier list reuses clones, supports moves, and caches community results",
  { timeout: 60000 },
  async (t) => {
    const child = spawn(process.execPath, ["dev-server.js"], {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, PORT: "0" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    t.after(async () => {
      if (child.exitCode === null) {
        const exited = once(child, "exit");
        child.kill();
        await exited;
      }
    });
    const origin = await new Promise((resolve, reject) => {
      let output = "";
      let errors = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
        const match = output.match(
          /BBmeta dev server: (http:\/\/127\.0\.0\.1:\d+)/,
        );
        if (match) resolve(match[1]);
      });
      child.stderr.on("data", (chunk) => {
        errors += chunk;
      });
      child.once("error", reject);
      child.once("exit", (code) =>
        reject(new Error(`Server exited ${code}: ${errors}`)),
      );
    });
    const browser = await chromium.launch({
      executablePath:
        process.env.BBMETA_BROWSER_PATH ||
        (process.platform === "win32"
          ? "C:/Program Files/Google/Chrome/Application/chrome.exe"
          : undefined),
      headless: true,
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let communityRequests = 0;
    let submittedVotes = null;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/tierlist") {
        if (route.request().method() === "POST") {
          submittedVotes = route.request().postDataJSON().votes;
          return route.fulfill({ json: { ok: true } });
        }
        communityRequests++;
        return route.fulfill({ json: { 1: "S", 2: "A" } });
      }
      if (url.pathname.startsWith("/_vercel/")) {
        return route.fulfill({
          body: "",
          contentType: "application/javascript",
        });
      }
      if (url.origin !== origin) return route.abort();
      return route.continue();
    });

    await page.goto(`${origin}/tierlist.html`);
    const cloneCount = Object.keys(CLONE_META).length;
    await page.waitForFunction(
      (count) => document.querySelectorAll(".clone-item").length === count,
      cloneCount,
    );
    assert.equal(
      await page.locator(".clone-item img[loading='lazy']").count(),
      cloneCount,
    );

    const firstClone = page.locator("#clonePool .clone-item").first();
    const firstId = await firstClone.getAttribute("data-clone-id");
    await firstClone.evaluate((el) => {
      el.dataset.reuseMarker = "same-node";
    });
    await firstClone.click();
    assert.equal(
      await firstClone.evaluate((el) => el.classList.contains("selected")),
      true,
    );
    await page.locator('.tier-dropzone[data-tier="S"]').click({
      position: { x: 120, y: 30 },
    });
    const movedClone = page.locator(
      `.tier-dropzone[data-tier="S"] .clone-item[data-clone-id="${firstId}"]`,
    );
    await movedClone.waitFor();
    assert.equal(
      await movedClone.getAttribute("data-reuse-marker"),
      "same-node",
    );
    assert.equal(
      await page.evaluate(
        (id) => JSON.parse(localStorage.getItem("bbmeta_tierlist"))[id],
        firstId,
      ),
      "S",
    );

    await page.evaluate(() => {
      const originalSetDragImage = DataTransfer.prototype.setDragImage;
      window.dragImageInfo = null;
      DataTransfer.prototype.setDragImage = function (element, x, y) {
        window.dragImageInfo = {
          className: element.className,
          width: element.offsetWidth,
          height: element.offsetHeight,
          x,
          y,
        };
        originalSetDragImage.call(this, element, x, y);
      };
    });
    await movedClone.dragTo(page.locator('.tier-dropzone[data-tier="A"]'));
    const dragImageInfo = await page.evaluate(() => window.dragImageInfo);
    assert.equal(dragImageInfo.className, "clone-item dragging");
    assert.ok(dragImageInfo.width > 0 && dragImageInfo.width < 100);
    assert.ok(dragImageInfo.height > 0 && dragImageInfo.height < 100);
    assert.equal(dragImageInfo.x, Math.round(dragImageInfo.width / 2));
    assert.equal(dragImageInfo.y, Math.round(dragImageInfo.height / 2));
    await page
      .locator(
        `.tier-dropzone[data-tier="A"] .clone-item[data-clone-id="${firstId}"]`,
      )
      .waitFor();
    assert.equal(
      await page.evaluate(
        (id) => JSON.parse(localStorage.getItem("bbmeta_tierlist"))[id],
        firstId,
      ),
      "A",
    );

    await page.locator("#resetBtn").click();
    assert.equal(await page.locator("#clonePool .clone-item").count(), cloneCount);
    await page.locator('.tier-tab[data-tab="community"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.tier-dropzone[data-tier="S"] .clone-item[data-clone-id="1"]',
        ) !== null,
    );
    assert.equal(communityRequests, 1);
    await page.locator('.tier-tab[data-tab="my"]').click();
    await page.locator('.tier-tab[data-tab="community"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector(
          '.tier-dropzone[data-tier="A"] .clone-item[data-clone-id="2"]',
        ) !== null,
    );
    assert.equal(communityRequests, 1);

    await page.locator('.tier-tab[data-tab="my"]').click();
    const submitClone = page.locator("#clonePool .clone-item").first();
    await submitClone.click();
    await page.locator('.tier-dropzone[data-tier="B"]').click({
      position: { x: 120, y: 30 },
    });
    await page.locator("#submitBtn").click();
    await page.waitForFunction(
      () => document.querySelector("#submitBtn").disabled === false,
    );
    assert.equal(submittedVotes.length, 1);
    assert.deepEqual(errors, []);
  },
);
