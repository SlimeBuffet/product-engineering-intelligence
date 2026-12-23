import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { chromium } from "@playwright/test";

import { createGitHubClient } from "../dist/github.js";
import { startWorkspace } from "../dist/server.js";
import { example, fakeGitHub } from "../test/helpers.mjs";

const STAGES = [
  ["prd", "PRD"],
  ["ux", "UI/UX"],
  ["architecture", "Arsitektur"],
  ["tasks", "Rencana task"],
];

test("a person can take an idea to an accepted task in the browser", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "pei-e2e-"));
  const { commitSha } = await example("evidence-TASK-001");
  const gitHub = fakeGitHub();
  gitHub.commits.add(commitSha);
  gitHub.checkRuns = [{ status: "completed", conclusion: "success" }];
  const discovery = await example("discovery");
  const workspace = await startWorkspace({
    directory,
    port: 0,
    environment: {},
    github: createGitHubClient({ token: "t", fetcher: gitHub.fetcher }),
    generator: {
      generate: async () => ({
        content: discovery,
        producedBy: { kind: "model", name: "fake" },
      }),
    },
  });
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {},
  );
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (entry) => {
      if (entry.type() === "error") errors.push(entry.text());
    });
    page.on("dialog", (dialog) => dialog.accept());
    const button = (name) => page.getByRole("button", { name, exact: true });
    const approve = async (label) => {
      await page.getByLabel("Nama Anda").fill("Pemilik");
      await button("Setujui").click();
      await page.getByText(`${label} disetujui.`).waitFor();
    };

    await page.goto(workspace.url);
    await page.getByText("Produk baru").waitFor();
    assert.ok(!(await page.locator("body").innerText()).includes("false"));
    await page.getByLabel("Ide produk").fill("Aplikasi keuangan keluarga");
    await page.getByLabel("Nama folder").fill("Kas Keluarga");
    await button("Mulai").click();
    await button("Buat dengan AI").click();
    await approve("Discovery");

    for (const [stage, label] of STAGES) {
      await page
        .getByRole("navigation", { name: "Tahap" })
        .getByRole("button", { name: label })
        .click();
      await page.getByText("Pakai AI lain tanpa API key").click();
      await page
        .getByLabel("Balasan AI")
        .fill(JSON.stringify(await example(stage)));
      await button("Periksa dan simpan").click();
      await approve(label);
    }

    await button("Pengerjaan").click();
    await page.getByLabel("Repository").fill("owner/app");
    await button("Hubungkan").click();
    await button("Sinkronkan issue").click();
    await page.getByText("7 issue dibuat").waitFor();

    const task = page.locator("#TASK-001");
    await task.locator(":scope > summary").click();
    await task.getByText("Laporkan hasil pekerjaan").click();
    await task.getByLabel("Dikerjakan oleh").fill("agent");
    await task.locator("[name=commitSha]").fill(commitSha);
    await task.getByLabel("Ringkasan").fill("Selesai");
    const criteria = await task.locator("fieldset").all();
    assert.equal(criteria.length, 2);
    for (const criterion of criteria) {
      await criterion.getByLabel("Hasil").selectOption("passed");
      await criterion.getByLabel("Perintah tes").fill("npm test");
      await criterion.getByLabel("Exit code").fill("0");
    }
    await button("Kirim untuk direview").click();
    await button("Cek di GitHub").click();
    await page.getByText("CI lulus").waitFor();
    await task.getByLabel("Catatan review").fill("Sudah diperiksa");
    await button("Simpan review").click();
    await page.getByText("1 dari 7 task diterima.").waitFor();

    await button("Keterlacakan").click();
    const row = page.getByRole("row", { name: /REQ-001/ });
    assert.match(await row.innerText(), /TASK-001 \(Diterima\)/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await workspace.close();
    await rm(directory, { recursive: true, force: true });
  }
});
