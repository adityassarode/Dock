(() => {
  const host = acquireVsCodeApi();
  const app = document.getElementById("app");
  const post = (t, id) => host.postMessage({ t, id });
  const el = (tag, cls, ...children) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    for (const child of children.flat()) if (child != null && child !== false) node.append(child);
    return node;
  };
  const paths = {
    refresh: "M14 7a6 6 0 1 0-.8 4 M14 2v5H9",
    close: "M4 4l8 8 M12 4l-8 8",
    down: "M3 6l5 5 5-5",
    right: "M6 3l5 5-5 5",
    high: "M8 1.5a6.5 6.5 0 1 0 .01 0 M8 5v3.5 M8 11h.01",
    medium: "M8 1.5 15 14H1Z M8 6v3 M8 11.5h.01",
    info: "M8 1.5a6.5 6.5 0 1 0 .01 0 M8 7v4 M8 4.8h.01",
    ok: "M2 8l4 4 8-9",
  };
  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS(svg.namespaceURI, "path");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    path.setAttribute("d", paths[name] || paths.high);
    svg.append(path);
    return svg;
  }
  function button(label, action, cls = "", symbol) {
    const b = el("button", cls, symbol && icon(symbol), label);
    b.onclick = action;
    return b;
  }
  const levels = {
    critical: "Critical",
    high: "High priority",
    medium: "Medium priority",
    info: "Information",
    ok: "Checked",
  };
  const saved = host.getState() || {};
  let data,
    mode = saved.mode || "active",
    expanded = saved.expanded;
  const search = el("input");
  search.type = "search";
  search.placeholder = "Search notifications, files or projects";
  search.setAttribute("aria-label", "Search notifications");
  search.value = saved.search || "";
  const project = el("select");
  project.setAttribute("aria-label", "Filter by project");
  const priority = el("select");
  priority.setAttribute("aria-label", "Filter by priority");
  const option = (text, value) => new Option(text, value);
  priority.append(
    option("All priorities", ""),
    ...Object.entries(levels)
      .filter(([k]) => k !== "ok")
      .map(([k, v]) => option(v, k)),
  );
  priority.value = saved.priority || "";
  const refresh = button("Refresh", () => post("refresh"), "secondary", "refresh");
  const nav = el("nav");
  const list = el("div", "list");
  const status = el("div", "status");
  status.setAttribute("role", "status");
  const controls = el(
    "header",
    "",
    el("div", "heading", el("h1", "", "Notifications"), refresh),
    nav,
    el("div", "filters", search, project, priority),
  );
  app.append(controls, status, list);
  const persist = () =>
    host.setState({ mode, search: search.value, project: project.value, priority: priority.value, expanded });
  const origin = (n) => (n.go === "file" ? "Open file" : n.go === "relink" ? "Locate folder" : "Show project");
  const action = (label, t, n, cls = "") => {
    const b = button(label, () => post(t, n.id), cls);
    b.disabled = data.busy;
    b.dataset.action = t;
    return b;
  };
  function details(n) {
    const body = el("div", "body", el("p", "", n.detail));
    if (n.files?.length && !n.file) body.append(el("pre", "", n.files.join("\n")));
    if (n.rule) body.append(el("p", "", "Matching rule ", el("code", "", n.rule)));
    if (n.action && !n.fix) body.append(el("p", "", n.action));
    if (n.steps?.length)
      body.append(
        el(
          "ol",
          "",
          n.steps.map((s) => el("li", "", s)),
        ),
      );
    if (n.fix) {
      const target = (n.fix.targetDir ? n.fix.targetDir + "/" : "") + ".gitignore";
      body.append(
        el("div", "preview", el("strong", "", "Proposed additions to ", target), el("pre", "", n.fix.patterns.join("\n"))),
      );
      if (!data.trusted) body.append(el("p", "", "Trust this workspace to apply changes."));
    }
    if (n.untrack?.length)
      body.append(
        el("pre", "", n.untrack.join("\n")),
        el("p", "", "Review the command before running it. Dock won’t run it for you."),
      );
    const actions = el("div", "actions");
    if (!n.hidden && n.fix && data.trusted) actions.append(action("Apply to .gitignore", "fix", n, "primary"));
    if (n.fix && !n.hidden) actions.append(action(origin(n), "go", n, "secondary"));
    if (n.untrack?.length && !n.hidden) {
      actions.append(action("Copy command", "copy", n, "secondary"));
      if (data.trusted) actions.append(action("Prepare in terminal", "prepare", n, "secondary"));
    }
    body.append(actions);
    return body;
  }
  function row(n) {
    const open = expanded === n.id;
    const toggle = () => {
      expanded = open ? undefined : n.id;
      render();
    };
    const meta = el("span", "meta", n.project);
    if (n.file) meta.append(el("span", "", "·"), el("code", "", n.file + (n.line ? ":" + n.line : "")));
    else if (n.files?.length)
      meta.append(el("span", "", "·"), el("code", "", n.files.length === 1 ? n.files[0] : n.files.length + " paths"));
    const summary = button("", toggle, "summary", open ? "down" : "right");
    summary.append(el("span", "", el("strong", "", n.title), meta));
    summary.setAttribute("aria-expanded", String(open));
    summary.dataset.action = "expand";
    const actions = el("div", "actions");
    if (n.hidden) actions.append(action("Restore", "restore", n, "secondary"));
    else {
      if (n.fix) {
        const b = button(open ? "Close review" : "Review fix", toggle, "secondary");
        b.dataset.action = "review";
        b.setAttribute("aria-expanded", String(open));
        actions.append(b);
      } else actions.append(action(origin(n), "go", n, "link"));
      if (n.severity !== "ok") {
        const hide = action("", "dismiss", n, "close");
        hide.append(icon("close"));
        hide.title = "Dismiss";
        hide.setAttribute("aria-label", "Dismiss " + n.title);
        actions.append(hide);
      }
    }
    const node = el("article", "", el("div", "row", summary, actions), open && details(n));
    node.dataset.id = n.id;
    return node;
  }
  function render() {
    const focus = document.activeElement;
    const id = focus.closest("article")?.dataset.id;
    const key = focus.dataset.action;
    const buckets = { active: [], hidden: [], ok: [] };
    for (const n of data.items) buckets[n.hidden ? "hidden" : n.severity === "ok" ? "ok" : "active"].push(n);
    const entries = [
      ["active", "Inbox"],
      ["hidden", "Hidden"],
      ["ok", "Checked"],
    ];
    nav.replaceChildren(
      ...entries.map(([k, label]) => {
        const b = button(
          label,
          () => {
            mode = k;
            expanded = undefined;
            render();
            nav.querySelector("[aria-current]").focus();
          },
          "tab",
        );
        b.append(el("span", "count", String(buckets[k].length)));
        if (mode === k) b.setAttribute("aria-current", "page");
        return b;
      }),
    );
    priority.disabled = mode === "ok";
    const words = search.value.toLowerCase().trim().split(/\s+/);
    const rows = buckets[mode].filter((n) => {
      if (project.value && project.value !== n.projectId) return false;
      if (!priority.disabled && priority.value && priority.value !== n.severity) return false;
      const fields = [n.project, n.title, n.file, n.detail, n.action, ...(n.files || [])].join(" ").toLowerCase();
      return words.every((s) => fields.includes(s));
    });
    refresh.disabled = data.busy;
    status.textContent = data.busy ? "Updating notifications…" : data.message;
    list.replaceChildren();
    if (mode === "hidden" && buckets.hidden.length) list.append(action("Restore all hidden", "reset", {}, "link"));
    for (const [severity, label] of Object.entries(levels)) {
      const group = rows.filter((n) => n.severity === severity);
      if (!group.length) continue;
      list.append(
        el(
          "section",
          severity,
          el("h2", "", icon(severity), label, el("span", "count", String(group.length))),
          group.map(row),
        ),
      );
    }
    if (!rows.length && !data.busy) {
      const empty = el("div", "empty");
      if (!data.projects)
        empty.append(
          el("strong", "", "No projects yet"),
          button("Find projects…", () => post("find"), "primary"),
        );
      else if (buckets[mode].length)
        empty.append(
          el("strong", "", "No matching notifications"),
          button(
            "Clear filters",
            () => {
              search.value = project.value = priority.value = "";
              render();
              search.focus();
            },
            "link",
          ),
        );
      else
        empty.append(
          el(
            "strong",
            "",
            { hidden: "No hidden notifications", active: "No active notifications", ok: "No completed checks to show" }[
              mode
            ],
          ),
        );
      list.append(empty);
    }
    persist();
    if (id && key) {
      const target = Array.from(list.querySelectorAll("article")).find((a) => a.dataset.id === id);
      (target?.querySelector('[data-action="' + key + '"]:enabled') || target?.querySelector(".summary") || search).focus({
        preventScroll: true,
      });
    }
  }
  search.oninput = project.onchange = priority.onchange = render;
  window.addEventListener("message", ({ data: m }) => {
    if (m.t !== "data") return;
    if (m.resetView) {
      expanded = undefined;
      mode = "active";
      search.value = priority.value = "";
    }
    const selection = m.resetView ? "" : data ? project.value : saved.project;
    data = m;
    const projects = new Map(data.items.map((n) => [n.projectId, n.project]));
    project.replaceChildren(
      option("All projects", ""),
      ...[...projects].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => option(name, id)),
    );
    if (projects.has(selection)) project.value = selection;
    render();
  });
  post("ready");
})();
