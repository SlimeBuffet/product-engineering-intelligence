import { element as h, renderMarkdown } from "./markdown.js";
import { renderDesign } from "./preview.js";

const STAGES = {
  discovery: { label: "Discovery", file: "1-discovery.md" },
  prd: { label: "PRD", file: "2-prd.md" },
  ux: { label: "UI/UX", file: "3-ux.md" },
  architecture: { label: "Arsitektur", file: "4-architecture.md" },
  tasks: { label: "Rencana task" },
};
const STATUS = {
  missing: "Belum dibuat",
  awaiting_approval: "Menunggu persetujuan",
  approved: "Disetujui",
  out_of_date: "Perlu diperbarui",
  blocked: "Menunggu task lain",
  ready: "Siap dikerjakan",
  in_review: "Menunggu review",
  accepted: "Diterima",
  rejected: "Perlu diperbaiki",
  unplanned: "Belum direncanakan",
  planned: "Direncanakan",
  in_progress: "Berjalan",
  verified: "Terverifikasi",
};
const CI = {
  success: "CI lulus",
  failure: "CI gagal",
  pending: "CI masih berjalan",
  none: "Commit ini tidak punya hasil CI",
};
const FINDINGS = {
  assumptions_missing: () => "Belum ada asumsi yang dicatat.",
  questions_missing: () => "Belum ada pertanyaan terbuka untuk Anda.",
  keywords_missing: () =>
    "Belum ada kata kunci desain, jadi referensi desain kurang tepat.",
  criterion_vague: ({ subject, detail }) =>
    `${subject} memakai kata "${detail}" tanpa ukuran, jadi tidak bisa diuji.`,
  criterion_single: ({ subject }) =>
    `${subject} wajib, tetapi hanya punya satu kriteria.`,
  metric_unmeasurable: ({ subject }) =>
    `Target untuk "${subject}" tidak berupa angka.`,
  priorities_flat: () =>
    "Semua requirement dianggap wajib, jadi tidak ada prioritas.",
  security_missing: () => "Belum ada requirement keamanan.",
  contrast_undeclared: () => "Pasangan warna belum dicek keterbacaannya.",
  text_too_small: ({ subject, detail }) =>
    `Teks "${subject}" terlalu kecil (${detail}).`,
  design_incomplete: ({ subject }) =>
    `Sistem desain belum mengatur: ${PARTS[subject]}.`,
  states_missing: ({ subject }) =>
    `${subject} belum menjelaskan keadaan kosong, memuat, atau gagal.`,
  screen_crowded: ({ subject, detail }) =>
    `${subject} terlalu padat (${detail} bagian).`,
  security_uncovered: ({ subject }) =>
    `${subject} belum punya kontrol keamanan.`,
  write_access_unclear: ({ subject, detail }) =>
    `${subject} (${detail}) bisa mengubah data tanpa batasan akses.`,
  task_too_large: ({ subject }) =>
    `${subject} terlalu besar, sebaiknya dipecah.`,
  tests_thin: ({ subject }) =>
    `${subject} berisiko tinggi, tetapi rencana tesnya tipis.`,
  plan_sequential: () =>
    "Semua task harus antre, tidak ada yang bisa dikerjakan bersamaan.",
};
const PARTS = {
  direction: "arah visual",
  shape: "bentuk",
  elevation: "kedalaman",
  motion: "gerakan",
  responsive: "tampilan di berbagai ukuran layar",
  avoid: "hal yang harus dihindari",
};
const DIMENSIONS = {
  problem_clarity: "Kejelasan masalah",
  user_evidence: "Pemahaman pengguna",
  assumption_visibility: "Asumsi terbuka",
  testability: "Bisa diuji",
  scope_control: "Batas ruang lingkup",
  completeness: "Kelengkapan",
  task_focus: "Fokus tugas pengguna",
  visual_direction: "Arah visual",
  states_and_errors: "Keadaan dan galat",
  accessibility: "Aksesibilitas",
  simplicity: "Kesederhanaan",
  security: "Keamanan",
  requirement_fit: "Sesuai requirement",
  independence: "Task mandiri",
  clarity: "Kejelasan",
  test_strength: "Kekuatan tes",
};
const PRIORITY = { must: "Wajib", should: "Penting", could: "Opsional" };

const main = document.querySelector("#main");
const sidebar = document.querySelector("#products");
const notice = document.querySelector("#notice");
let product;
let view = "discovery";
let poll;
let noticeTimer;

const storage = {
  get name() {
    try {
      return localStorage.getItem("pei-name") ?? "";
    } catch {
      return "";
    }
  },
  set name(value) {
    try {
      localStorage.setItem("pei-name", value);
    } catch {
      // The name is only a convenience.
    }
  },
};

function announce(message, failed = false) {
  clearTimeout(noticeTimer);
  notice.className = failed ? "failed" : "";
  notice.replaceChildren(
    h("p", {}, message),
    h(
      "button",
      { type: "button", class: "quiet", onclick: () => (notice.hidden = true) },
      "Tutup",
    ),
  );
  notice.hidden = false;
  if (!failed) noticeTimer = setTimeout(() => (notice.hidden = true), 6000);
}

async function request(path, body) {
  let response;
  try {
    response = await fetch(
      `/api/products${path}`,
      body && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
  } catch {
    throw new Error(
      "Server lokal tidak merespons. Pastikan perintah serve masih berjalan.",
    );
  }
  const value = await response.json();
  if (!response.ok) throw new Error(value.error);
  return value;
}

const badge = (status) =>
  h("span", { class: `badge ${status}` }, STATUS[status]);

async function busy(button, operation) {
  if (button) button.disabled = true;
  try {
    return await operation();
  } catch (error) {
    announce(error.message, true);
    return undefined;
  } finally {
    if (button) button.disabled = false;
  }
}

/** Runs a product action and shows the refreshed product. */
function act(button, action, body, message) {
  return busy(button, async () => {
    const reply = await request(`/${product.slug}/${action}`, body);
    product = reply.product;
    render();
    void renderSidebar();
    if (message) announce(message);
    return reply;
  });
}

const action = (label, onclick, variant = "") =>
  h(
    "button",
    {
      type: "button",
      class: variant,
      onclick: (event) => onclick(event.currentTarget),
    },
    label,
  );

function form(fields, submitLabel, onsubmit) {
  return h(
    "form",
    {
      onsubmit: (event) => {
        event.preventDefault();
        onsubmit(
          Object.fromEntries(new FormData(event.currentTarget)),
          event.submitter,
        );
      },
    },
    fields,
    h("button", { type: "submit" }, submitLabel),
  );
}

const input = (label, name, attributes = {}, hint) =>
  h(
    "label",
    {},
    label,
    hint && h("small", {}, hint),
    h(attributes.rows ? "textarea" : "input", {
      name,
      required: true,
      ...attributes,
    }),
  );

const nameField = (label = "Nama Anda") =>
  input(label, "by", {
    value: storage.name,
    maxlength: "128",
    autocomplete: "name",
  });

async function copy(button, text, message) {
  await busy(button, async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      throw new Error("Browser menolak menyalin ke clipboard.");
    }
    announce(message);
  });
}

async function renderSidebar() {
  let products;
  try {
    ({ products } = await request(""));
  } catch (error) {
    announce(error.message, true);
    return;
  }
  sidebar.replaceChildren(
    h("strong", { class: "brand" }, "PEI"),
    h("a", { href: "#", class: "new" }, "Produk baru"),
    h(
      "ul",
      { hidden: products.length === 0 },
      products.map((entry) =>
        h(
          "li",
          {},
          entry.error
            ? h("span", { class: "broken", title: entry.error }, entry.name)
            : h(
                "a",
                {
                  href: `#${entry.slug}`,
                  "aria-current": entry.slug === product?.slug && "page",
                },
                entry.name,
              ),
        ),
      ),
    ),
  );
}

function renderNew() {
  main.replaceChildren(
    h(
      "section",
      { class: "start" },
      h("h1", {}, "Mau membuat produk apa?"),
      h(
        "p",
        {},
        "Tulis idenya dengan bahasa sehari-hari. Hasilnya disusun bertahap, dan Anda menyetujui tiap tahap sebelum lanjut.",
      ),
      form(
        [
          input("Ide produk", "idea", {
            rows: "6",
            maxlength: "10000",
            placeholder:
              "Saya ingin membuat aplikasi manajemen keuangan keluarga.",
          }),
          input("Nama folder", "name", {
            maxlength: "60",
            placeholder: "keuangan-keluarga",
          }),
        ],
        "Mulai",
        (values, button) =>
          busy(button, async () => {
            const { slug } = await request("", values);
            location.hash = slug;
          }),
      ),
    ),
  );
}

function pasteReply(label, onsubmit) {
  const reply = h("textarea", {
    rows: "5",
    "aria-label": label,
    placeholder: "Tempel balasan JSON di sini",
  });
  return [
    reply,
    action(
      "Periksa dan simpan",
      (button) => onsubmit(button, reply.value),
      "secondary",
    ),
  ];
}

function renderQuality(stage, info) {
  if (!info.revision) return null;
  const messages = info.findings.map((finding) =>
    FINDINGS[finding.code](finding),
  );
  const major = info.findings.filter(
    (item) => item.severity === "major",
  ).length;
  const review = info.review;
  const requestFixes = [
    ...messages,
    ...(review?.result.dimensions ?? [])
      .filter((entry) => entry.score < 4)
      .map((entry) => entry.suggestion),
  ];
  return h(
    "section",
    { class: "panel quality" },
    h("h2", {}, "Pemeriksaan mutu"),
    messages.length === 0
      ? h(
          "p",
          { class: "good" },
          "Pemeriksaan otomatis tidak menemukan masalah.",
        )
      : [
          h(
            "p",
            {},
            `${messages.length} catatan, ${major} di antaranya penting. Catatan ini tidak menghalangi persetujuan.`,
          ),
          h(
            "ul",
            {},
            info.findings.map((finding, index) =>
              h(
                "li",
                {},
                finding.severity === "major" && h("strong", {}, "Penting: "),
                messages[index],
              ),
            ),
          ),
        ],
    review && [
      h("h3", {}, "Penilaian AI"),
      h(
        "p",
        { class: "muted" },
        `Oleh ${review.reviewedBy}. Pendapat kedua, bukan keputusan.`,
      ),
      h(
        "dl",
        { class: "scores" },
        review.result.dimensions.map((entry) =>
          h(
            "div",
            {},
            h(
              "dt",
              {},
              `${DIMENSIONS[entry.dimension]}: ${entry.score} dari 5`,
            ),
            h("dd", {}, entry.evidence),
            h("dd", {}, h("strong", {}, "Saran: "), entry.suggestion),
          ),
        ),
      ),
    ],
    requestFixes.length > 0 &&
      action(
        "Masukkan ke permintaan perubahan",
        () => {
          const field = main.querySelector("#feedback");
          if (!field) return;
          field.value = requestFixes.map((entry) => `- ${entry}`).join("\n");
          field.focus();
        },
        "secondary",
      ),
    product.canGenerate &&
      action(
        review ? "Nilai ulang dengan AI" : "Minta penilaian AI",
        (button) => act(button, "critique", { stage }),
        "secondary",
      ),
    h(
      "details",
      {},
      h("summary", {}, "Minta penilaian dari AI lain"),
      action(
        "Salin prompt penilaian",
        (button) =>
          busy(button, async () => {
            const { result } = await request(
              `/${product.slug}/critique-prompt`,
              {
                stage,
              },
            );
            await copy(null, result.prompt, "Prompt penilaian disalin.");
          }),
        "secondary",
      ),
      pasteReply("Balasan penilaian", (button, reply) =>
        act(
          button,
          "critique-import",
          { stage, reply },
          "Penilaian tersimpan.",
        ),
      ),
    ),
  );
}

function renderGenerate(stage, info) {
  const pending = info.status !== "missing";
  if (product.job && !product.job.error) return null;
  const feedback = h("textarea", {
    id: "feedback",
    rows: "4",
    "aria-label": "Perubahan yang diminta",
    placeholder: "Contoh: tambahkan tabungan bersama",
  });
  const body = () => ({ stage, feedback: feedback.value });
  return h(
    "section",
    { class: "panel" },
    h("h2", {}, pending ? "Ubah tahap ini" : `Buat ${STAGES[stage].label}`),
    pending && h("label", {}, "Perubahan yang diminta", feedback),
    product.canGenerate &&
      action(pending ? "Buat ulang dengan AI" : "Buat dengan AI", (button) =>
        act(button, "generate", body()),
      ),
    info.status === "out_of_date" &&
      info.hasApproved &&
      h(
        "div",
        {},
        h(
          "p",
          {},
          "Kalau isi yang sudah disetujui masih cocok, pertahankan tanpa membuat ulang.",
        ),
        action(
          "Pertahankan isi",
          (button) =>
            act(
              button,
              "rebase",
              { stage },
              "Isi dipertahankan. Setujui lagi.",
            ),
          "secondary",
        ),
      ),
    h(
      "details",
      { open: !product.canGenerate },
      h("summary", {}, "Pakai AI lain tanpa API key"),
      h(
        "ol",
        { class: "steps" },
        h(
          "li",
          {},
          "Salin prompt, lalu kirim ke chat AI pilihan Anda.",
          action(
            "Salin prompt",
            (button) =>
              busy(button, async () => {
                const { result } = await request(
                  `/${product.slug}/prompt`,
                  body(),
                );
                await copy(null, result.prompt, "Prompt disalin.");
              }),
            "secondary",
          ),
        ),
        h(
          "li",
          {},
          "Tempel balasannya. Isinya diperiksa dulu sebelum disimpan.",
          pasteReply("Balasan AI", (button, reply) =>
            act(
              button,
              "import",
              { stage, reply },
              "Tersimpan. Baca lalu setujui.",
            ),
          ),
        ),
      ),
      !product.canGenerate &&
        h(
          "p",
          { class: "muted" },
          "Untuk membuat langsung dari sini, isi pengaturan AI di file .env lalu jalankan ulang server.",
        ),
    ),
  );
}

function renderStage(stage) {
  const info = product.stages.find((entry) => entry.stage === stage);
  const proposal = product.documents[`proposals/${stage}.md`];
  const approved =
    product.documents[STAGES[stage].file] ??
    (stage === "tasks" && info.hasApproved
      ? product.tasks
          .map(({ task }) => product.documents[`tasks/${task.id}.md`])
          .join("\n")
      : undefined);
  const impact = product.impact.find((entry) => entry.stage === stage);
  const source = proposal ?? approved;
  return [
    h(
      "header",
      { class: "title" },
      h("h1", {}, STAGES[stage].label),
      badge(info.status),
    ),
    renderQuality(stage, info),
    impact &&
      h(
        "p",
        { class: "callout" },
        `Berubah di tahap sebelumnya: ${impact.changes.join(", ")}. Bagian yang terdampak di sini: ${impact.affected.join(", ") || "tidak ada"}.`,
      ),
    info.status === "awaiting_approval" &&
      h(
        "section",
        { class: "panel approve" },
        h("h2", {}, "Baca, lalu putuskan"),
        h(
          "p",
          {},
          `Revisi ${info.revision}, dibuat oleh ${info.producedBy}. Tahap berikutnya memakai isi ini setelah Anda setujui.`,
        ),
        form([nameField()], "Setujui", (values, button) => {
          storage.name = values.by;
          return act(
            button,
            "approve",
            { stage, by: values.by, revision: info.revision },
            `${STAGES[stage].label} disetujui.`,
          );
        }),
      ),
    stage === "ux" &&
      product.design &&
      renderDesign(product.design, {
        canDesign: product.canDesign,
        imageUrl: (screenId, version) =>
          `/api/products/${product.slug}/screens/${screenId}?v=${encodeURIComponent(version)}`,
        onGenerate: (button, screen) => {
          if (
            confirm(
              `Kirim spesifikasi layar ${screen.name} ke Google Stitch? Ini memakai kuota akun Stitch Anda.`,
            )
          ) {
            void act(button, "screen", { screenId: screen.id });
          }
        },
      }),
    source && renderMarkdown(source),
    stage === "ux" &&
      info.hasApproved &&
      h(
        "p",
        {},
        action(
          "Salin prompt untuk Google Stitch",
          (button) =>
            copy(
              button,
              product.documents["3-ui-builder-prompt.md"],
              "Prompt UI disalin.",
            ),
          "secondary",
        ),
      ),
    renderGenerate(stage, info),
  ];
}

function renderEvidenceForm(task) {
  return h(
    "details",
    {},
    h("summary", {}, "Laporkan hasil pekerjaan"),
    form(
      [
        input("Dikerjakan oleh", "submittedBy", { maxlength: "128" }),
        input(
          "Commit",
          "commitSha",
          { pattern: "[0-9a-f]{40}", maxlength: "40", spellcheck: "false" },
          "40 karakter, dari git rev-parse HEAD",
        ),
        input("Pull request (opsional)", "pullRequestUrl", {
          type: "url",
          required: false,
        }),
        input("Ringkasan", "summary", { rows: "3", maxlength: "4000" }),
        task.acceptanceCriterionIds.map((id) => {
          const criterion = product.criteria[id];
          const automated = criterion.verification === "automated";
          return h(
            "fieldset",
            {},
            h("legend", {}, `${id}: ${criterion.statement}`),
            h(
              "label",
              {},
              "Hasil",
              h(
                "select",
                { name: `${id}:outcome` },
                h("option", { value: "" }, "Belum diuji"),
                h("option", { value: "passed" }, "Lulus"),
                h("option", { value: "failed" }, "Gagal"),
              ),
            ),
            automated
              ? [
                  input("Perintah tes", `${id}:command`, { required: false }),
                  input("Exit code", `${id}:exitCode`, {
                    type: "number",
                    required: false,
                  }),
                ]
              : input("Tautan atau catatan bukti", `${id}:reference`, {
                  required: false,
                }),
          );
        }),
      ],
      "Kirim untuk direview",
      (values, button) => {
        const results = task.acceptanceCriterionIds.flatMap((id) => {
          const value = (name) => values[`${id}:${name}`]?.trim();
          if (!value("outcome")) return [];
          return [
            {
              criterionId: id,
              outcome: value("outcome"),
              ...(value("command") ? { command: value("command") } : {}),
              ...(value("exitCode")
                ? { exitCode: Number(value("exitCode")) }
                : {}),
              ...(value("reference") ? { reference: value("reference") } : {}),
            },
          ];
        });
        if (results.length === 0) {
          announce("Isi hasil untuk minimal satu kriteria.", true);
          return;
        }
        const evidence = {
          taskId: task.id,
          submittedBy: values.submittedBy,
          commitSha: values.commitSha.trim(),
          summary: values.summary,
          results,
          ...(values.pullRequestUrl
            ? { pullRequestUrl: values.pullRequestUrl }
            : {}),
        };
        void act(button, "evidence", { evidence }, "Laporan terkirim.");
      },
    ),
  );
}

function renderEvidence(entry) {
  const { task, evidence, review, checkProblem } = entry;
  const report = evidence.input;
  const check = evidence.check;
  return h(
    "section",
    { class: "evidence" },
    h("h3", {}, "Laporan"),
    h("p", {}, `${report.submittedBy}: ${report.summary}`),
    h(
      "p",
      { class: "muted" },
      `Commit ${report.commitSha.slice(0, 12)}`,
      report.pullRequestUrl && [
        ", ",
        h(
          "a",
          { href: report.pullRequestUrl, rel: "noreferrer", target: "_blank" },
          "pull request",
        ),
      ],
    ),
    h(
      "ul",
      {},
      task.acceptanceCriterionIds.map((id) => {
        const result = report.results.find((item) => item.criterionId === id);
        const outcome = !result
          ? "belum diuji"
          : result.outcome === "passed"
            ? "lulus"
            : "gagal";
        const proof = result?.command
          ? ` (${result.command}, exit ${result.exitCode})`
          : result?.reference
            ? ` (${result.reference})`
            : "";
        return h(
          "li",
          {},
          `${id} ${outcome}${proof}: ${product.criteria[id].statement}`,
        );
      }),
    ),
    product.repository &&
      h(
        "p",
        { class: checkProblem ? "callout" : "muted" },
        check
          ? [
              check.commitFound
                ? "Commit ditemukan di GitHub. "
                : "Commit tidak ditemukan di GitHub. ",
              check.pullRequestContainsCommit === false &&
                "Pull request tidak memuat commit ini. ",
              check.commitFound && `${CI[check.ci]}.`,
            ]
          : "Belum dicek ke GitHub. Wajib dicek sebelum diterima.",
      ),
    product.repository &&
      entry.status === "in_review" &&
      action(
        check ? "Cek ulang di GitHub" : "Cek di GitHub",
        (button) => act(button, "check", { taskId: task.id }),
        "secondary",
      ),
    review &&
      h(
        "p",
        {},
        `${STATUS[review.decision]} oleh ${review.reviewedBy}: ${review.note}`,
      ),
    entry.status === "in_review" &&
      form(
        [
          nameField("Reviewer (bukan pembuatnya)"),
          input("Catatan review", "note", { rows: "2", maxlength: "4000" }),
          h(
            "label",
            {},
            "Keputusan",
            h(
              "select",
              { name: "decision" },
              h("option", { value: "accepted" }, "Terima"),
              h("option", { value: "rejected" }, "Minta perbaikan"),
            ),
          ),
        ],
        "Simpan review",
        (values, button) => {
          storage.name = values.by;
          void act(
            button,
            "review",
            { ...values, taskId: task.id },
            "Review tersimpan.",
          );
        },
      ),
  );
}

function renderGitHub() {
  if (!product.canUseGitHub) {
    return h(
      "p",
      { class: "muted" },
      "GitHub belum aktif. Isi GITHUB_TOKEN di file .env lalu jalankan ulang server.",
    );
  }
  if (!product.repository) {
    return h(
      "section",
      { class: "panel" },
      h("h2", {}, "Hubungkan GitHub"),
      h(
        "p",
        {},
        "Setelah terhubung, commit, pull request, dan CI wajib lolos pengecekan sebelum task diterima.",
      ),
      form(
        [input("Repository", "repository", { placeholder: "pemilik/nama" })],
        "Hubungkan",
        (values, button) =>
          act(button, "connect", values, "Repository terhubung."),
      ),
    );
  }
  const published = product.tasks.filter((entry) => entry.issue).length;
  return h(
    "section",
    { class: "panel" },
    h("h2", {}, `GitHub: ${product.repository}`),
    h(
      "p",
      {},
      `${published} dari ${product.issueCount} task sudah punya issue.`,
    ),
    action("Sinkronkan issue", (button) =>
      busy(button, async () => {
        const { result } = await request(`/${product.slug}/repository`, {});
        const audience = result.private
          ? "Repository ini privat."
          : "Repository ini PUBLIK, jadi isi task akan terlihat semua orang.";
        if (
          !confirm(
            `Buat atau perbarui issue untuk ${product.issueCount} task di ${product.repository}? ${audience}`,
          )
        ) {
          return;
        }
        const reply = await act(button, "issues", {});
        if (reply) {
          const { created, updated, closed } = reply.result;
          announce(
            `${created} issue dibuat, ${updated} diperbarui, ${closed} ditutup.`,
          );
        }
      }),
    ),
  );
}

function renderWork() {
  if (product.tasks.length === 0) {
    return [
      h("h1", {}, "Pengerjaan"),
      h("p", {}, "Setujui rencana task dulu untuk mulai mengerjakan."),
    ];
  }
  const done = product.tasks.filter((entry) => entry.status === "accepted");
  return [
    h("h1", {}, "Pengerjaan"),
    h("p", {}, `${done.length} dari ${product.tasks.length} task diterima.`),
    renderGitHub(),
    product.tasks.map((entry) => {
      const { task } = entry;
      const brief = product.documents[`tasks/${task.id}.md`];
      return h(
        "details",
        { class: "task", id: task.id },
        h(
          "summary",
          {},
          h("span", { class: "id" }, task.id),
          h("span", { class: "name" }, task.title),
          badge(entry.status),
        ),
        h(
          "div",
          { class: "body" },
          h("p", {}, task.objective),
          task.dependsOn.length > 0 &&
            h("p", { class: "muted" }, `Setelah ${task.dependsOn.join(", ")}`),
          entry.evidenceOutdated &&
            h(
              "p",
              { class: "callout" },
              "Task ini berubah setelah laporan terakhir, jadi perlu bukti baru.",
            ),
          h(
            "p",
            { class: "row" },
            action(
              "Salin brief untuk agent",
              (button) => copy(button, brief, `Brief ${task.id} disalin.`),
              "secondary",
            ),
            entry.issue &&
              h(
                "a",
                { href: entry.issue.url, rel: "noreferrer", target: "_blank" },
                `Issue #${entry.issue.number}`,
              ),
          ),
          entry.evidence && renderEvidence(entry),
          ["ready", "rejected", "accepted"].includes(entry.status) &&
            renderEvidenceForm(task),
          h(
            "details",
            {},
            h("summary", {}, "Lihat brief lengkap"),
            renderMarkdown(brief),
          ),
        ),
      );
    }),
  ];
}

function renderTrace() {
  return [
    h("h1", {}, "Keterlacakan"),
    product.requirements.length === 0
      ? h("p", {}, "Setujui PRD dulu untuk melihat status requirement.")
      : h(
          "div",
          {
            class: "scroll",
            tabindex: "0",
            role: "region",
            "aria-label": "Tabel keterlacakan",
          },
          h(
            "table",
            {},
            h(
              "thead",
              {},
              h(
                "tr",
                {},
                [
                  "Requirement",
                  "Prioritas",
                  "Status",
                  "Desain",
                  "Task",
                  "Commit dan PR",
                ].map((title) => h("th", { scope: "col" }, title)),
              ),
            ),
            h(
              "tbody",
              {},
              product.requirements.map((entry) =>
                h(
                  "tr",
                  {},
                  h("td", {}, h("strong", {}, entry.id), ` ${entry.title}`),
                  h("td", {}, PRIORITY[entry.priority]),
                  h("td", {}, badge(entry.status)),
                  h("td", {}, entry.designIds.join(", ") || "–"),
                  h(
                    "td",
                    {},
                    entry.tasks
                      .map((task) => `${task.id} (${STATUS[task.status]})`)
                      .join(", ") || "–",
                  ),
                  h(
                    "td",
                    {},
                    entry.commits.map((sha) => `${sha.slice(0, 12)} `),
                    entry.pullRequests.map((url) =>
                      h(
                        "a",
                        { href: url, rel: "noreferrer", target: "_blank" },
                        `PR #${url.split("/").at(-1)} `,
                      ),
                    ),
                    entry.commits.length === 0 && "–",
                  ),
                ),
              ),
            ),
          ),
        ),
  ];
}

function renderJob() {
  const { job } = product;
  if (!job) return null;
  const { label } = STAGES[job.stage];
  const text = {
    stage: [`AI sedang menyusun ${label}.`, `${label} gagal dibuat`],
    review: [`AI sedang menilai ${label}.`, `Penilaian ${label} gagal`],
    screen: [
      `Google Stitch sedang menggambar ${job.screenId}.`,
      `Gambar ${job.screenId} gagal dibuat`,
    ],
  }[job.kind];
  if (!job.error) {
    return h(
      "p",
      { class: "callout working", role: "status" },
      `${text[0]} Biasanya butuh beberapa menit, dan halaman ini akan diperbarui sendiri.`,
    );
  }
  return h(
    "section",
    { class: "callout failure", role: "alert" },
    h("strong", {}, text[1]),
    h("pre", {}, job.error),
    action("Tutup", (button) => act(button, "dismiss", {}), "secondary"),
  );
}

function render() {
  clearTimeout(poll);
  const open = new Set(
    [...main.querySelectorAll("details.task[open]")].map((node) => node.id),
  );
  const tab = (key, label, status) =>
    h(
      "button",
      {
        type: "button",
        "aria-current": view === key && "step",
        onclick: () => {
          view = key;
          render();
          main.scrollTo(0, 0);
          scrollTo(0, 0);
        },
      },
      label,
      status && h("small", { class: status }, STATUS[status]),
    );
  const content =
    view === "work"
      ? renderWork()
      : view === "trace"
        ? renderTrace()
        : renderStage(view);
  main.replaceChildren(
    h(
      "div",
      { class: "product" },
      h("strong", {}, product.name),
      h("p", { class: "muted" }, product.idea),
    ),
    h(
      "nav",
      { class: "tabs", "aria-label": "Tahap" },
      product.stages.map((entry) =>
        tab(entry.stage, STAGES[entry.stage].label, entry.status),
      ),
      tab("work", "Pengerjaan"),
      tab("trace", "Keterlacakan"),
    ),
    ...[renderJob(), content].flat(2).filter(Boolean),
  );
  for (const node of main.querySelectorAll("details.task")) {
    if (open.has(node.id)) node.open = true;
  }
  if (product.job && !product.job.error) schedulePoll();
}

function schedulePoll() {
  const { slug } = product;
  poll = setTimeout(async () => {
    try {
      const updated = await request(`/${slug}`);
      if (product?.slug !== slug) return;
      const finished = !updated.job || updated.job.error;
      product = updated;
      // Redraw only on completion, so text being typed is not lost.
      if (finished) {
        render();
        void renderSidebar();
      } else schedulePoll();
    } catch (error) {
      announce(error.message, true);
      schedulePoll();
    }
  }, 2000);
}

async function navigate() {
  clearTimeout(poll);
  const slug = location.hash.slice(1);
  if (slug === "main") return;
  if (!slug) {
    product = undefined;
    renderNew();
  } else {
    try {
      product = await request(`/${slug}`);
      view =
        product.stages.find((entry) => entry.status !== "approved")?.stage ??
        "work";
      render();
    } catch (error) {
      product = undefined;
      main.replaceChildren(
        h("h1", {}, "Produk tidak bisa dibuka"),
        h("p", {}, error.message),
      );
    }
  }
  await renderSidebar();
}

addEventListener("hashchange", navigate);
void navigate();
