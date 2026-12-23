// Draws a rough picture of each screen from its specification, using the
// palette of the design system. It shows structure and color, not final design.
import { element as h } from "./markdown.js";

const BUTTON =
  /^(tombol|button|simpan|kirim|tambah|buat|setujui|masuk|daftar$|batal|save|send|add|create|submit|sign in|cancel)/i;
const FORM = /form|isian|input/i;
const USE = { text: "Teks", large_text: "Teks besar", ui: "Elemen" };

function luminance(hex) {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
const readableOn = (hex) => (luminance(hex) > 0.18 ? "#000000" : "#ffffff");

function roles(colors) {
  const find = (pattern) =>
    colors.find((color) => pattern.test(color.token))?.value;
  const background = find(/background|latar|canvas/i) ?? "#ffffff";
  const primary = find(/^(primary|utama|brand|accent|aksen)/i) ?? "#333333";
  return {
    background,
    surface: find(/surface|card|kartu|permukaan/i) ?? background,
    text:
      find(/^(text|teks|foreground|ink|on[-_ ]?(surface|background))/i) ??
      readableOn(background),
    primary,
    "on-primary": readableOn(primary),
  };
}

/** Sets CSS variables through the DOM, which the page's policy allows. */
function paint(node, values) {
  for (const [name, value] of Object.entries(values)) {
    node.style.setProperty(`--p-${name}`, value);
  }
  return node;
}

function sketch(screen, palette) {
  return paint(
    h(
      "div",
      { class: "sketch", "aria-hidden": "true" },
      h("div", { class: "bar" }, screen.name),
      screen.regions.map((region) =>
        h(
          "div",
          { class: "region" },
          h("b", {}, region.name),
          region.contents.map((item) =>
            h(
              "span",
              {
                class: BUTTON.test(item)
                  ? "action"
                  : FORM.test(region.name)
                    ? "field"
                    : "line",
              },
              item,
            ),
          ),
        ),
      ),
    ),
    palette,
  );
}

export function renderDesign(design, { imageUrl, canDesign, onGenerate }) {
  const { system, screens, contrast, approved } = design;
  const palette = roles(system.colors);
  return h(
    "section",
    { class: "panel" },
    h("h2", {}, "Gambaran layar"),
    h(
      "p",
      { class: "muted" },
      "Sketsa kasar dari spesifikasi, untuk memeriksa isi dan urutan. Ini bukan desain akhir.",
    ),
    h(
      "div",
      {
        class: "gallery",
        tabindex: "0",
        role: "region",
        "aria-label": "Gambaran layar",
      },
      screens.map((screen) => {
        const status = approved.find((entry) => entry.screenId === screen.id);
        const image = status?.image;
        return h(
          "figure",
          {},
          image
            ? h("img", {
                src: imageUrl(screen.id, image.version),
                alt: `Desain ${screen.name} dari Google Stitch`,
                loading: "lazy",
              })
            : sketch(screen, palette),
          h(
            "figcaption",
            {},
            h("strong", {}, screen.name),
            h("span", {}, screen.purpose),
            image?.outdated &&
              h("em", {}, "Gambar ini dibuat sebelum spesifikasi berubah."),
            canDesign &&
              status &&
              h(
                "button",
                {
                  type: "button",
                  class: "secondary",
                  onclick: (event) => onGenerate(event.currentTarget, screen),
                },
                image ? "Gambar ulang di Stitch" : "Gambar di Google Stitch",
              ),
          ),
        );
      }),
    ),
    h("h3", {}, "Warna"),
    h(
      "ul",
      { class: "swatches" },
      system.colors.map((color) =>
        h(
          "li",
          {},
          paint(h("i", { "aria-hidden": "true" }), { swatch: color.value }),
          h("strong", {}, color.token),
          h("span", {}, `${color.value} ${color.usage}`),
        ),
      ),
    ),
    contrast.length > 0 && [
      h("h3", {}, "Keterbacaan warna"),
      h(
        "ul",
        { class: "pairs" },
        contrast.map((pair) =>
          h(
            "li",
            {},
            `${USE[pair.use]}: ${pair.foreground} di atas ${pair.background}, kontras ${pair.ratio?.toFixed(1) ?? "?"}:1, ${pair.passes ? "lolos" : "tidak lolos"}`,
          ),
        ),
      ),
    ],
  );
}
