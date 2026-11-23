import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "playwright";

test(
  "Season recap rank uses archived standings and marks players outside the top 10 unranked",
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
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const pathname = url.pathname;
      if (pathname === "/api/seasons") {
        const id = url.searchParams.get("id");
        return route.fulfill({
          json: id
            ? {
                season: {
                  id,
                  ended_at: "2026-09-28T12:00:00Z",
                  final_top_10: Array.from({ length: 200 }, (_, index) => ({
                    tag: index === 174 ? "#TEST" : `#P${index + 1}`,
                    rank: index + 1,
                  })),
                },
              }
            : {
                seasons: [
                  {
                    id: "2026-09",
                    ended_at: "2026-09-28T12:00:00Z",
                  },
                ],
              },
        });
      }
      if (
        pathname.startsWith("/api/v1/players/") &&
        pathname.endsWith("/battlelog")
      ) {
        return route.fulfill({ json: { items: [] } });
      }
      if (pathname.startsWith("/api/v1/players/")) {
        const tag = pathname.endsWith("%23TEST") ? "#TEST" : "#OTHER";
        return route.fulfill({
          json: { tag, name: "Test Player", lastSeasonRank: 2 },
        });
      }
      if (url.origin !== origin) return route.abort();
      return route.continue();
    });

    await page.goto(`${origin}/season.html?tag=%23TEST`);
    await page.waitForFunction(
      () =>
        document.getElementById("loading-state").classList.contains("hidden"),
      null,
      { timeout: 10000 },
    );
    assert.equal(
      await page.locator("#error-state").evaluate((el) =>
        el.classList.contains("hidden"),
      ),
      true,
      pageErrors.join("\n"),
    );
    assert.equal(await page.locator("#stat-rank").textContent(), "#175");

    await page.goto(`${origin}/season.html?tag=%23OTHER`);
    await page.waitForFunction(
      () =>
        document.getElementById("loading-state").classList.contains("hidden"),
    );
    assert.equal(
      await page.locator("#error-state").evaluate((el) =>
        el.classList.contains("hidden"),
      ),
      true,
      pageErrors.join("\n"),
    );
    assert.equal(await page.locator("#stat-rank").textContent(), "Unranked");
    assert.deepEqual(pageErrors, []);
  },
);
