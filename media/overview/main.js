(() => {
  const host = acquireVsCodeApi();
  const app = document.getElementById("app");
  const tabs = { projects: "Projects", services: "Services", agents: "Agent sessions", evaluations: "Evaluations" };
  const post = (t, id) => host.postMessage({ t, id });
  let data,
    report,
    tab = "projects",
    query = host.getState()?.query || "",
    caseFilter = "All",
    page = 0;
  const el = (tag, cls, ...children) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    for (const child of children.flat())
      if (child !== false && child != null) node.append(child instanceof Node ? child : String(child));
    return node;
  };
  const button = (label, action, id, cls = "") => {
    const b = el("button", cls, label);
    b.onclick = typeof action === "function" ? action : () => post(action, id);
    b.dataset.key = (typeof action === "string" ? action : label) + (id || "");
    return b;
  };
  const dim = (text) => el("div", "dim", text);
  const title = (name, ...tools) => el("div", "heading", el("h2", "", name), ...tools);
  const line = (main, ...actions) => el("div", "line", el("div", "grow", main), el("div", "actions", actions));
  const muted = (text) => el("span", "dim", text);
  const empty = (heading, info) => el("div", "empty", el("strong", "", heading), dim(info));
  const when = (ts) => new Date(ts).toLocaleString();
  const time = (ms) => Math.floor(ms / 60000) + "m " + Math.floor((ms / 1000) % 60) + "s";
  function search(label, value, update) {
    const input = el("input");
    input.type = "search";
    input.placeholder = label;
    input.setAttribute("aria-label", label);
    input.value = value;
    input.oninput = () => update(input.value);
    return input;
  }

  const tags = ["@paused", "@dirty", "@unpushed", "@missing", "@terminal"];
  function projects() {
    const list = el("div");
    const input = search("Search projects, paths and next steps", query, (value) => {
      query = value;
      draw();
    });
    function draw() {
      host.setState({ query });
      const terms = query.toLowerCase().trim().split(/\s+/);
      filters
        .querySelectorAll("button")
        .forEach((b) => b.setAttribute("aria-pressed", String(terms.includes(b.textContent))));
      const matches = data.projects.filter((p) => {
        const flags = [
          p.pause && "@paused",
          p.status?.dirty && "@dirty",
          p.status?.ahead && "@unpushed",
          p.missing && "@missing",
          p.terminal && "@terminal",
        ].filter(Boolean);
        const fields = [p.name, p.path, p.kind, p.branch, p.pause?.step, p.pause?.file, p.note].join(" ").toLowerCase();
        return terms.every((term) => (tags.includes(term) ? flags.includes(term) : fields.includes(term)));
      });
      list.replaceChildren();
      if (!matches.length)
        list.append(
          data.projects.length
            ? empty("No matches", "Try a different name or remove a filter.")
            : empty("No saved projects", "Find a project to save a next step and return to it here."),
        );
      for (const p of matches) {
        const pause = p.pause;
        const actions = [p.missing ? button("Locate folder…", "relink", p.id) : button("Open", "open", p.id)];
        if (!p.missing) {
          if (pause) actions.unshift(button("Resume", "resume", p.id, "primary"));
          actions.push(button(pause ? "Update pause" : "Pause", "pause", p.id));
          if (pause?.revision && data.trusted) actions.push(button("View changes", "changes", p.id));
          actions.push(button("AI handoff", "handoff", p.id));
          if (pause) actions.push(button("Clear pause", "clear", p.id, "link"));
        }
        const flags = [
          p.current && "Active",
          p.missing && "Missing",
          p.branch || p.kind,
          p.status?.dirty && "Uncommitted changes",
          p.status?.ahead > 0 && p.status.ahead + " unpushed",
          p.terminal && "Terminal",
        ].filter(Boolean);
        const details = el(
          "div",
          "grow",
          el("div", "name", el("strong", "", p.name), muted(flags.join(" · "))),
          dim(p.path),
        );
        if (pause) {
          const origin = [pause.branch, pause.file && pause.file + ":" + pause.line, when(pause.at)]
            .filter(Boolean)
            .join(" · ");
          details.append(el("div", "step", el("div", "", pause.step), dim(origin)));
        } else if (p.note) details.append(el("div", "note", p.note));
        list.append(line(details, ...actions));
      }
    }
    const filters = el(
      "div",
      "filters",
      ...tags.map((tag) =>
        button(
          tag,
          () => {
            const words = query
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((word) => (word.toLowerCase() === tag ? tag : word));
            input.value = query = (words.includes(tag) ? words.filter((t) => t !== tag) : [...words, tag]).join(" ");
            input.focus();
            draw();
          },
          null,
          "link",
        ),
      ),
    );
    draw();
    const sets = el("section");
    if (data.sets.length)
      sets.append(
        title("Project sets"),
        ...data.sets.map((s) =>
          line(
            el("strong", "", s.name, muted(" · " + s.count + (s.count === 1 ? " project" : " projects"))),
            button("Open set", "openSet", s.id),
            data.trusted && button("Start set…", "startSet", s.id),
          ),
        ),
      );
    return el(
      "section",
      "",
      title("Projects", button("Refresh", "refresh"), button("Find projects…", "find", null, "primary")),
      input,
      filters,
      list,
      sets,
    );
  }

  function services() {
    const view = el("section");
    if (!data.trusted) return empty("Restricted workspace", "Trust this workspace to inspect local services.");
    const tools = [button("Configure…", "configure")];
    if (data.configured) tools.push(button(data.checking ? "Checking…" : "Check now", "check", null, "primary"));
    tools.forEach((b) => (b.disabled = data.checking));
    view.append(
      title("Service health", ...tools),
      dim("HTTP on 127.0.0.1 · " + (data.configured || "Configure a port and a read-only path, such as 8000/ready.")),
    );
    for (const c of data.checks)
      view.append(
        line(
          el("code", "", c.port + c.path),
          el("strong", c.ok ? "good" : "bad", c.status),
          muted(c.ms + " ms · " + when(c.time)),
        ),
      );
    const inspect = button("Refresh ports", "ports");
    inspect.disabled = data.checking;
    view.append(
      title("Listening TCP ports", inspect),
      dim(
        data.portError ||
          (data.ports ? data.ports.join("   ·   ") || "No listeners found." : "Refresh to inspect the extension host."),
      ),
    );
    view.append(title("Integrated terminals"));
    if (!data.terminals.length) view.append(dim("No open terminals."));
    for (const t of data.terminals)
      view.append(
        line(
          el(
            "div",
            "",
            el("strong", "", t.name),
            dim([t.project, t.integrated ? "Shell integration active" : "No shell integration"].filter(Boolean).join(" · ")),
          ),
          button("Show terminal", "terminal", t.id),
        ),
      );
    return view;
  }

  function agents() {
    if (!data.trusted || !data.supported)
      return empty(
        "Monitoring unavailable",
        "Use a trusted workspace and a VS Code version with terminal shell execution events.",
      );
    const count = data.sessions.filter((s) => !s.ended).length;
    const view = el(
      "section",
      "",
      title("Agent sessions", muted(count + " running")),
      dim(
        "Codex, Claude, Gemini, Copilot, OpenCode and Aider in integrated terminals with shell integration. No prompts or output are collected.",
      ),
    );
    if (!data.sessions.length)
      view.append(
        empty(
          "No sessions yet",
          "Start an agent in a terminal after Dock activates. Chat views and external terminals are outside this list.",
        ),
      );
    for (const s of data.sessions) {
      const duration = muted(time((s.ended || Date.now()) - s.started));
      if (!s.ended) duration.dataset.start = s.started;
      view.append(
        line(
          el("div", "", el("strong", "", s.name), dim([s.project, when(s.started)].filter(Boolean).join(" · "))),
          el("strong", s.status.startsWith("Exit") ? "bad" : s.status === "Running" ? "good" : "", s.status),
          duration,
          s.terminal && button("Terminal", "terminal", s.terminal),
        ),
      );
    }
    return view;
  }

  const metric = (v, cost) => (v == null ? "—" : cost ? "$" + Number(v.toFixed(6)) : Math.round(v) + " ms");
  const table = (labels, rows) =>
    el(
      "div",
      "scroll",
      el(
        "table",
        "",
        el(
          "thead",
          "",
          el(
            "tr",
            "",
            labels.map((s) => el("th", "", s)),
          ),
        ),
        el(
          "tbody",
          "",
          rows.map((row) =>
            el(
              "tr",
              "",
              row.map((value, index) => {
                const cell = el("td", "", value);
                cell.dataset.label = labels[index];
                return cell;
              }),
            ),
          ),
        ),
      ),
    );
  function evaluations() {
    const view = el(
      "section",
      "",
      title("Evaluations", report && button("Clear", "clearReport"), button("Compare reports…", "compare", null, "primary")),
    );
    if (!report) {
      view.append(
        dim("Choose a baseline and a candidate JSON file, up to 10 MB each. Cases are matched by unique ID."),
        el("pre", "", JSON.stringify([{ id: "search-01", pass: true, latencyMs: 210, cost: 0.002 }], null, 2)),
        dim(
          "Also accepts cases, results and Promptfoo results.results arrays with stable IDs and boolean outcomes. Reports stay local.",
        ),
      );
      return view;
    }
    const { base, next, cases } = report;
    const count = (key) => cases.filter((c) => c.result === key).length;
    view.append(
      table(
        ["Report", "Passed", "Mean latency", "Mean cost"],
        [base, next].map((r, i) => [
          el("div", "", i ? "Candidate" : "Baseline", dim(r.name)),
          r.passed + " / " + r.total,
          metric(r.latency),
          metric(r.cost, true),
        ]),
      ),
    );
    if (!cases.some((c) => c.before && c.after)) {
      view.append(el("p", "bad", "No case IDs match. Check that both reports use the same dataset and stable IDs."));
    }
    const outcomes = ["Regression", "Recovery", "Failing", "Passing", "Added", "Removed"];
    const list = el("div");
    const filters = el("div", "filters");
    const show = (c) => (c ? el("span", c.pass ? "good" : "bad", c.pass ? "Pass" : "Fail") : "—");
    function update() {
      filters.replaceChildren(
        ...["All", ...outcomes].map((k) => {
          const n = k === "All" ? cases.length : count(k);
          return button(
            k + " · " + n,
            () => {
              caseFilter = k;
              page = 0;
              update();
              filters.querySelector(".primary")?.focus({ preventScroll: true });
            },
            null,
            k === caseFilter ? "primary" : "link",
          );
        }),
      );
      const rows = cases.filter((c) => caseFilter === "All" || c.result === caseFilter);
      const start = page * 50;
      list.replaceChildren(
        table(
          ["Case", "Result", "Baseline", "Candidate", "Latency", "Cost"],
          rows
            .slice(start, start + 50)
            .map((c) => [
              c.id,
              c.result,
              show(c.before),
              show(c.after),
              metric(c.before?.latency) + " → " + metric(c.after?.latency),
              metric(c.before?.cost, true) + " → " + metric(c.after?.cost, true),
            ]),
        ),
      );
      if (!rows.length) list.append(dim("No cases in this group."));
      if (rows.length > 50)
        list.append(
          el(
            "div",
            "filters",
            page > 0 &&
              button("Previous", () => {
                page--;
                update();
                filters.scrollIntoView();
              }),
            muted("Page " + (page + 1) + " of " + Math.ceil(rows.length / 50)),
            start + 50 < rows.length &&
              button("Next", () => {
                page++;
                update();
                filters.scrollIntoView();
              }),
          ),
        );
    }
    update();
    view.append(filters, list);
    return view;
  }

  function render() {
    const active = document.activeElement;
    const key = active?.dataset.key;
    const caret = active?.selectionStart;
    const nav = el(
      "nav",
      "",
      Object.entries(tabs).map(([id, label]) => {
        const b = button(
          label,
          () => {
            tab = id;
            post("tab", id);
            render();
          },
          id,
          "tab",
        );
        if (id === tab) b.setAttribute("aria-current", "page");
        return b;
      }),
    );
    app.replaceChildren(nav, { projects, services, agents, evaluations }[tab]());
    if (key) [...app.querySelectorAll("button")].find((b) => b.dataset.key === key)?.focus({ preventScroll: true });
    if (caret != null) {
      const input = app.querySelector("input");
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(caret, caret);
    }
  }
  window.addEventListener("message", ({ data: m }) => {
    if (m.t === "data") {
      data = m;
      if (m.tab) tab = m.tab;
    }
    if (m.t === "report") {
      report = m.report;
      caseFilter = "All";
      page = 0;
    }
    if (data) render();
  });
  setInterval(() => {
    for (const n of document.querySelectorAll("[data-start]")) n.textContent = time(Date.now() - Number(n.dataset.start));
  }, 1000);
  post("ready");
})();
