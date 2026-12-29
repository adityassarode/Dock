/* Find Projects page. All text from the computer goes in with textContent, never as HTML. */
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById("app");
  let state = {
    phase: "scanning",
    progress: { folders: 0, projects: 0, current: "" },
    result: null,
    picked: new Set(),
    error: "",
    toast: "",
  };

  const el = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== false) n.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat())
      if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  };
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const post = (m) => vscode.postMessage(m);

  function statusLine(r) {
    const bits = [
      `${plural(r.scanned.length, "place", "places")} scanned`,
      `${r.folders.toLocaleString()} folders`,
      r.seconds === 0 ? "<0.1s" : `${r.seconds}s`,
    ];
    const incomplete = r.cancelled
      ? "You stopped the scan, so the results are incomplete."
      : r.truncated === "projects"
        ? "Dock stopped after finding a very large number of projects, so the list is incomplete."
        : r.truncated === "folders"
          ? "Dock stopped after looking at a very large number of folders, so the list is incomplete."
          : r.truncated === "time"
            ? "The scan took too long and was stopped, so the list is incomplete."
            : "";
    const wrap = el("div", { class: "status " + (incomplete || r.unreadable.length ? "warn" : "ok"), role: "status" });
    wrap.append(el("div", {}, bits.join(" · ")));
    if (incomplete) wrap.append(el("div", {}, incomplete));
    if (r.unreadable.length)
      wrap.append(
        el(
          "div",
          {},
          `${plural(r.unreadable.length, "place", "places")} could not be read. They are listed below with the reason.`,
        ),
      );
    return wrap;
  }

  function projectList(rows) {
    const search = el("input", {
      type: "search",
      placeholder: "Search name, path or marker file",
      "aria-label": "Search projects",
    });
    const kind = el(
      "select",
      { "aria-label": "Project type" },
      el("option", { value: "" }, "All types"),
      [...new Set(rows.map((f) => f.kind))].sort().map((k) => el("option", {}, k)),
    );
    const order = el(
      "select",
      { "aria-label": "Sort by" },
      ["Name", "Folder", "Type"].map((s) => el("option", {}, s)),
    );
    const list = el("ul", { class: "results" });
    const summary = el("span", { class: "count", role: "status" });
    const add = el("button", {
      class: "primary",
      onclick: () => {
        add.disabled = true;
        post({ t: "add", paths: rows.filter((f) => state.picked.has(f.path)).map((f) => f.path) });
      },
    });
    const review = el("button", {
      class: "link",
      onclick: () => {
        state.review = !state.review;
        state.query = search.value = "";
        state.kind = kind.value = "";
        refresh();
      },
    });
    let visible = [];
    const all = el(
      "button",
      {
        class: "link",
        onclick: () => {
          for (const f of visible) if (!f.nestedIn && !f.insideRegistered) state.picked.add(f.path);
          refresh();
        },
      },
      "Select all top-level",
    );
    const none = el(
      "button",
      {
        class: "link",
        onclick: () => {
          state.picked.clear();
          state.review = false;
          refresh();
        },
      },
      "Select none",
    );
    const reset = el(
      "button",
      {
        class: "link",
        onclick: () => {
          state.review = false;
          state.query = search.value = "";
          state.kind = kind.value = "";
          refresh();
          search.focus();
        },
      },
      "Clear filters",
    );
    function counts() {
      const n = state.picked.size;
      const hidden = n - visible.filter((f) => state.picked.has(f.path)).length;
      summary.textContent =
        visible.length + " of " + rows.length + " shown" + (hidden ? " · " + hidden + " selected outside filter" : "");
      add.disabled = !n;
      add.textContent = n ? "Add " + n + " selected" : "Add selected";
      none.disabled = !n;
      all.disabled = state.review || !visible.some((f) => !f.nestedIn && !f.insideRegistered && !state.picked.has(f.path));
      review.disabled = !state.review && !n;
      review.textContent = state.review ? "Show all" : "Review selection";
    }
    function refresh() {
      state.query = search.value;
      state.kind = kind.value;
      state.sort = order.value;
      const tokens = state.query.toLowerCase().trim().split(/\s+/);
      const field = { Name: "name", Folder: "display", Type: "kind" }[order.value];
      visible = rows
        .filter(
          (f) =>
            (!state.review || state.picked.has(f.path)) &&
            (!state.kind || state.kind === f.kind) &&
            tokens.every((s) => [f.name, f.display, f.kind, f.source].some((v) => v.toLowerCase().includes(s))),
        )
        .sort((a, b) => a[field].localeCompare(b[field]) || a.name.localeCompare(b.name));
      list.replaceChildren(...visible.map((f) => freshRow(f, () => (state.review ? refresh() : counts()))));
      if (!visible.length) list.append(el("li", { class: "empty" }, "No matching projects", reset));
      counts();
    }
    search.value = state.query || "";
    kind.value = state.kind || "";
    order.value = state.sort || "Name";
    search.oninput = kind.onchange = order.onchange = refresh;
    refresh();
    return el(
      "div",
      {},
      el(
        "div",
        { class: "tools" },
        el("div", { class: "filters" }, search, kind, order),
        el("div", { class: "bar" }, summary, all, none, review, add),
      ),
      list,
    );
  }

  function freshRow(f, changed) {
    const cb = el("input", { type: "checkbox", id: "p-" + f.path, "aria-label": "Add " + f.name });
    cb.checked = state.picked.has(f.path);
    cb.addEventListener("change", () => {
      cb.checked ? state.picked.add(f.path) : state.picked.delete(f.path);
      changed();
    });
    const tags = [el("span", { class: "tag" }, f.kind)];
    if (f.insideRegistered) tags.push(el("span", { class: "tag note" }, "inside " + f.insideRegistered));
    else if (f.nestedIn) tags.push(el("span", { class: "tag note" }, "inside " + f.nestedIn));
    if (f.removedEarlier) tags.push(el("span", { class: "tag note" }, "you removed it before"));
    if (f.viaSymlink) tags.push(el("span", { class: "tag note" }, "shortcut"));
    return el(
      "li",
      {},
      cb,
      el(
        "label",
        { class: "main", for: "p-" + f.path },
        el("div", { class: "name" }, f.name, tags),
        el("div", { class: "path" }, f.display),
      ),
      el("span", { class: "why" }, f.source),
      el(
        "button",
        { class: "link", "aria-label": "Reveal " + f.name, onclick: () => post({ t: "reveal", path: f.path }) },
        "Reveal",
      ),
    );
  }

  function render() {
    app.replaceChildren();
    const rescan = el(
      "button",
      {
        onclick: () => {
          state = { ...state, phase: "scanning", result: null, error: "", toast: "" };
          post({ t: "scan" });
          render();
        },
      },
      "Scan again",
    );
    const choose = el("button", { onclick: () => post({ t: "chooseFolder" }) }, "Scan another folder…");
    app.append(
      el(
        "header",
        {},
        el("h1", {}, "Find Projects"),
        state.phase !== "scanning" && el("div", { class: "bar" }, rescan, choose),
      ),
    );

    if (state.error) app.append(el("div", { class: "status warn", role: "alert" }, "Something went wrong: " + state.error));
    if (state.phase === "scanning") {
      app.append(
        el(
          "div",
          { class: "status", role: "status", "aria-live": "polite" },
          el(
            "div",
            {},
            `Scanning… ${state.progress.folders.toLocaleString()} folders · ${plural(state.progress.projects, "project", "projects")} so far`,
          ),
          el("div", { class: "path" }, state.progress.current || "Starting"),
          el("div", { class: "progress" }),
        ),
        el("div", { class: "bar" }, el("button", { onclick: () => post({ t: "cancel" }) }, "Stop scanning")),
      );
      return;
    }
    const r = state.result;
    if (!r) return;
    app.append(statusLine(r));
    if (state.toast) app.append(el("div", { class: "status ok", role: "status" }, state.toast));

    // New projects
    const sec = el("section", {});
    sec.append(
      el(
        "div",
        { class: "head" },
        el("h2", {}, "New projects found"),
        el("span", { class: "count" }, `(${r.fresh.length})`),
      ),
    );
    if (r.fresh.length) sec.append(projectList(r.fresh));
    else {
      const incomplete = r.cancelled || r.truncated || r.unreadable.length || r.missingRoots.length;
      sec.append(
        el(
          "div",
          { class: "empty" },
          el(
            "strong",
            {},
            incomplete ? "No new projects were found, but the scan was not complete" : "No new projects found",
          ),
          r.already.length
            ? `Dock found ${plural(r.already.length, "project", "projects")} and ${r.already.length === 1 ? "it is" : "all of them are"} already in Dock.`
            : "Dock did not find any project folders in the places it looked.",
          incomplete
            ? " Check the list of places that could not be read below, or use “Scan another folder…”."
            : " If a project lives somewhere else, use “Scan another folder…”.",
        ),
      );
    }
    app.append(sec);

    // Already in Dock
    if (r.already.length) {
      const d = el(
        "details",
        {},
        el("summary", {}, el("h2", {}, "Already in Dock"), el("span", { class: "count" }, `(${r.already.length})`)),
        el(
          "ul",
          {},
          r.already.map((a) =>
            el(
              "li",
              {},
              el(
                "div",
                { class: "main" },
                el(
                  "div",
                  { class: "name" },
                  a.registeredName,
                  a.registeredName !== a.name ? el("span", { class: "tag note" }, "folder: " + a.name) : null,
                  el("span", { class: "tag" }, a.kind),
                ),
                el("div", { class: "path" }, a.display),
              ),
              el("button", { class: "link", onclick: () => post({ t: "reveal", path: a.path }) }, "Show in folder"),
            ),
          ),
        ),
      );
      app.append(el("section", {}, d));
    }
    // Could not scan
    if (r.unreadable.length || r.missingRoots.length) {
      const items = [
        ...r.unreadable.map((u) =>
          el(
            "li",
            {},
            el(
              "div",
              { class: "main" },
              el("div", { class: "path" }, u.path),
              el("div", { class: "err" }, u.reason + (u.code ? ` (${u.code})` : "")),
            ),
          ),
        ),
        ...r.missingRoots.map((m) =>
          el(
            "li",
            {},
            el(
              "div",
              { class: "main" },
              el("div", { class: "path" }, m),
              el("div", { class: "why" }, "This folder is in your settings but does not exist."),
            ),
          ),
        ),
      ];
      app.append(
        el(
          "section",
          {},
          el(
            "details",
            { open: true },
            el("summary", {}, el("h2", {}, "Could not scan"), el("span", { class: "count" }, `(${items.length})`)),
            el("ul", {}, items),
          ),
        ),
      );
    }
    // Where it looked
    app.append(
      el(
        "section",
        {},
        el(
          "details",
          {},
          el("summary", {}, el("h2", {}, "Where Dock looked"), el("span", { class: "count" }, `(${r.scanned.length})`)),
          el(
            "ul",
            {},
            r.scanned.map((s) =>
              el(
                "li",
                {},
                el("div", { class: "main" }, el("div", { class: "path" }, s.path), el("div", { class: "why" }, s.why)),
              ),
            ),
          ),
        ),
      ),
    );
  }

  window.addEventListener("message", (e) => {
    const m = e.data;
    if (m.t === "scanning") {
      state = { ...state, phase: "scanning", progress: m, error: "" };
      render();
    } else if (m.t === "result") {
      // Keep explicit choices across rescans. Never add unseen matches by default.
      const picked = new Set(m.fresh.filter((f) => state.picked.has(f.path)).map((f) => f.path));
      state = { ...state, phase: "done", result: m, error: "", toast: "", review: false, picked };
      render();
    } else if (m.t === "added") {
      const gone = new Set(m.paths);
      if (state.result) {
        const moved = state.result.fresh.filter((f) => gone.has(f.path));
        state.result = {
          ...state.result,
          fresh: state.result.fresh.filter((f) => !gone.has(f.path)),
          already: [...state.result.already, ...moved.map((f) => ({ ...f, registeredName: f.name }))],
        };
      }
      for (const p of gone) state.picked.delete(p);
      state.review = false;
      state.toast = m.message || "";
      render();
    } else if (m.t === "error") {
      state = { ...state, phase: "done", error: m.message };
      render();
    }
  });
  render();
  post({ t: "ready" });
})();
