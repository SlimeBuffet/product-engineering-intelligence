// Renders the Markdown subset written by the document compiler. It only creates
// elements and text nodes, so document content can never become markup.
export function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (name === "value") node.value = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(
    ...children.flat(Infinity).filter((child) => child || child === 0),
  );
  return node;
}

const plain = (text) => text.replace(/\\\|/g, "|").replace(/&lt;/g, "<");

function inline(text) {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(Boolean)
    .map((part) => {
      if (/^\*\*.+\*\*$/.test(part)) {
        return element("strong", {}, plain(part.slice(2, -2)));
      }
      if (/^`.+`$/.test(part)) {
        return element("code", {}, plain(part.slice(1, -1)));
      }
      return plain(part);
    });
}

const LIST_ITEM = /^(\s*)(?:-|\d+\.) (.*)$/;

function list(lines) {
  const ordered = /^\s*\d/.test(lines[0]);
  const root = element(ordered ? "ol" : "ul");
  const levels = [{ indent: 0, node: root }];
  for (const line of lines) {
    const [, space, text] = LIST_ITEM.exec(line);
    while (levels.length > 1 && space.length < levels.at(-1).indent) {
      levels.pop();
    }
    if (space.length > levels.at(-1).indent) {
      const node = element("ul");
      (levels.at(-1).node.lastElementChild ?? root).append(node);
      levels.push({ indent: space.length, node });
    }
    levels
      .at(-1)
      .node.append(element("li", {}, inline(text.replace(/^\[ \] /, "☐ "))));
  }
  return root;
}

function table(lines, title) {
  const cells = (line) =>
    line
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((cell) => inline(cell.trim()));
  const [head, , ...rows] = lines;
  return element(
    "div",
    {
      class: "scroll",
      tabindex: "0",
      role: "region",
      "aria-label": `${title}: ${lines[0].split("|")[1].trim()}`,
    },
    element(
      "table",
      {},
      element(
        "thead",
        {},
        element(
          "tr",
          {},
          cells(head).map((cell) => element("th", { scope: "col" }, cell)),
        ),
      ),
      element(
        "tbody",
        {},
        rows.map((row) =>
          element(
            "tr",
            {},
            cells(row).map((cell) => element("td", {}, cell)),
          ),
        ),
      ),
    ),
  );
}

export function renderMarkdown(source) {
  const article = element("article", { class: "document" });
  const lines = source.split("\n");
  let index = 0;
  let title = "Tabel";
  const take = (matches) => {
    const block = [];
    while (index < lines.length && matches(lines[index])) {
      block.push(lines[index++]);
    }
    return block;
  };
  while (index < lines.length) {
    const line = lines[index];
    const heading = /^(#{1,6}) (.*)$/.exec(line);
    if (!line.trim()) index += 1;
    else if (heading) {
      title = plain(heading[2]);
      article.append(
        element(
          `h${Math.min(heading[1].length + 1, 6)}`,
          {},
          inline(heading[2]),
        ),
      );
      index += 1;
    } else if (line.startsWith("```")) {
      index += 1;
      const code = take((entry) => !entry.startsWith("```"));
      index += 1;
      article.append(
        element("pre", { tabindex: "0" }, element("code", {}, code.join("\n"))),
      );
    } else if (line.startsWith("|")) {
      article.append(
        table(
          take((entry) => entry.startsWith("|")),
          title,
        ),
      );
    } else if (line.startsWith(">")) {
      article.append(
        element(
          "blockquote",
          {},
          inline(
            take((entry) => entry.startsWith(">"))
              .map((entry) => entry.slice(1).trim())
              .join(" "),
          ),
        ),
      );
    } else if (LIST_ITEM.test(line)) {
      article.append(list(take((entry) => LIST_ITEM.test(entry))));
    } else {
      article.append(element("p", {}, inline(line)));
      index += 1;
    }
  }
  return article;
}
