/* Find Projects page. All text from the computer goes in with textContent, never as HTML. */
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById("app");
  let state = { phase: "scanning", progress: { folders: 0, projects: 0, current: "" }, result: null, picked: new Set(), error: "", toast: "" };

  const el = (tag, props, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === "class") n.className = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== false) n.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  };
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const post = (m) => vscode.postMessage(m);

  function statusLine(r) {
    const bits = [`${plural(r.scanned.length, "place", "places")} looked at`, `${r.folders.toLocaleString()} folders`, `${r.seconds}s`];
    const incomplete = r.cancelled ? "You stopped the scan, so the results are incomplete." :
      r.truncated === "projects" ? "Dock stopped after finding a very large number of projects, so the list is incomplete." :
      r.truncated === "folders" ? "Dock stopped after looking at a very large number of folders, so the list is incomplete." :
      r.truncated === "time" ? "The scan took too long and was stopped, so the list is incomplete." : "";
    const wrap = el("div", { class: "status " + (incomplete || r.unreadable.length ? "warn" : "ok"), role: "status" });
    wrap.append(el("div", {}, bits.join(" · ")));
    if (incomplete) wrap.append(el("div", {}, incomplete));
    if (r.unreadable.length) wrap.append(el("div", {}, `${plural(r.unreadable.length, "place", "places")} could not be read. They are listed below with the reason.`));
    return wrap;
  }

  function freshRow(f) {
    const cb = el("input", { type: "checkbox", id: "p-" + f.path, "aria-label": "Add " + f.name });
    cb.checked = state.picked.has(f.path);
    cb.addEventListener("change", () => { cb.checked ? state.picked.add(f.path) : state.picked.delete(f.path); render(); });
    const tags = [el("span", { class: "tag" }, f.kind)];
    if (f.insideRegistered) tags.push(el("span", { class: "tag note" }, "inside " + f.insideRegistered));
    else if (f.nestedIn) tags.push(el("span", { class: "tag note" }, "inside " + f.nestedIn));
    if (f.removedEarlier) tags.push(el("span", { class: "tag note" }, "you removed it before"));
    if (f.viaSymlink) tags.push(el("span", { class: "tag note" }, "shortcut"));
    return el("li", {}, cb, el("label", { class: "main", for: "p-" + f.path }, el("div", { class: "name" }, f.name, tags), el("div", { class: "path" }, f.display), el("div", { class: "why" }, "Found by " + f.source)));
  }

  function render() {
    app.replaceChildren();
    const rescan = el("button", { onclick: () => { state = { ...state, phase: "scanning", result: null, error: "", toast: "" }; post({ t: "scan" }); render(); } }, "Scan again");
    const choose = el("button", { onclick: () => post({ t: "chooseFolder" }) }, "Scan another folder…");
    app.append(el("h1", {}, "Find Projects"), el("p", { class: "sub" }, "Dock looks next to your existing projects, in your Dock folders and in common places. Nothing is added until you choose."));

    if (state.error) app.append(el("div", { class: "status warn", role: "alert" }, "Something went wrong: " + state.error));
    if (state.phase === "scanning") {
      app.append(
        el("div", { class: "status", role: "status", "aria-live": "polite" },
          el("div", {}, `Scanning… ${state.progress.folders.toLocaleString()} folders · ${plural(state.progress.projects, "project", "projects")} so far`),
          el("div", { class: "path" }, state.progress.current || "Starting"),
          el("div", { class: "progress" })),
        el("div", { class: "bar" }, el("button", { onclick: () => post({ t: "cancel" }) }, "Stop scanning")));
      return;
    }
    const r = state.result;
    if (!r) { app.append(el("div", { class: "bar" }, rescan, choose)); return; }
    app.append(el("div", { class: "bar" }, rescan, choose), statusLine(r));
    if (state.toast) app.append(el("div", { class: "status ok", role: "status" }, state.toast));

    // New projects
    const sec = el("section", {});
    const addBtn = el("button", { class: "primary", disabled: state.picked.size === 0, onclick: () => post({ t: "add", paths: [...state.picked] }) }, state.picked.size ? `Add ${state.picked.size} selected` : "Add selected");
    sec.append(el("div", { class: "head" }, el("h2", {}, "New projects found"), el("span", { class: "count" }, `(${r.fresh.length})`), el("span", { style: "flex:1" }),
      r.fresh.length ? [el("button", { class: "link", onclick: () => { state.picked = new Set(r.fresh.filter((f) => !f.nestedIn && !f.insideRegistered).map((f) => f.path)); render(); } }, "Select all"), el("button", { class: "link", onclick: () => { state.picked = new Set(); render(); } }, "Select none"), addBtn] : []));
    if (r.fresh.length) sec.append(el("ul", {}, r.fresh.map(freshRow)));
    else {
      const incomplete = r.cancelled || r.truncated || r.unreadable.length;
      sec.append(el("div", { class: "empty" },
        el("strong", {}, incomplete ? "No new projects were found, but the scan was not complete" : "No new projects found"),
        r.already.length ? `Dock found ${plural(r.already.length, "project", "projects")} and ${r.already.length === 1 ? "it is" : "all of them are"} already in Dock.` : "Dock did not find any project folders in the places it looked.",
        incomplete ? " Check the list of places that could not be read below, or use “Scan another folder…”." : " If a project lives somewhere else, use “Scan another folder…”."));
    }
    app.append(sec);

    // Already in Dock
    if (r.already.length) {
      const d = el("details", {}, el("summary", {}, el("h2", {}, "Already in Dock"), el("span", { class: "count" }, `(${r.already.length})`)),
        el("ul", {}, r.already.map((a) => el("li", {}, el("div", { class: "main" }, el("div", { class: "name" }, a.registeredName, a.registeredName !== a.name ? el("span", { class: "tag note" }, "folder: " + a.name) : null, el("span", { class: "tag" }, a.kind)), el("div", { class: "path" }, a.display)), el("button", { class: "link", onclick: () => post({ t: "reveal", path: a.path }) }, "Show in folder")))));
      app.append(el("section", {}, d));
    }
    // Could not scan
    if (r.unreadable.length || r.missingRoots.length) {
      const items = [
        ...r.unreadable.map((u) => el("li", {}, el("div", { class: "main" }, el("div", { class: "path" }, u.path), el("div", { class: "err" }, u.reason + (u.code ? ` (${u.code})` : ""))))),
        ...r.missingRoots.map((m) => el("li", {}, el("div", { class: "main" }, el("div", { class: "path" }, m), el("div", { class: "why" }, "This folder is in your settings but does not exist.")))),
      ];
      app.append(el("section", {}, el("details", { open: true }, el("summary", {}, el("h2", {}, "Could not scan"), el("span", { class: "count" }, `(${items.length})`)), el("ul", {}, items))));
    }
    // Where it looked
    app.append(el("section", {}, el("details", {}, el("summary", {}, el("h2", {}, "Where Dock looked"), el("span", { class: "count" }, `(${r.scanned.length})`)), el("ul", {}, r.scanned.map((s) => el("li", {}, el("div", { class: "main" }, el("div", { class: "path" }, s.path), el("div", { class: "why" }, s.why))))))));
  }

  window.addEventListener("message", (e) => {
    const m = e.data;
    if (m.t === "scanning") { state = { ...state, phase: "scanning", progress: m, error: "" }; render(); }
    else if (m.t === "result") {
      // new projects are not ticked automatically when they sit inside another project
      state = { ...state, phase: "done", result: m, error: "", picked: new Set(m.fresh.filter((f) => !f.nestedIn && !f.insideRegistered).map((f) => f.path)) };
      render();
    } else if (m.t === "added") {
      const gone = new Set(m.paths);
      if (state.result) {
        const moved = state.result.fresh.filter((f) => gone.has(f.path));
        state.result = { ...state.result, fresh: state.result.fresh.filter((f) => !gone.has(f.path)), already: [...state.result.already, ...moved.map((f) => ({ ...f, registeredName: f.name }))] };
      }
      for (const p of gone) state.picked.delete(p);
      state.toast = m.message || "";
      render();
    } else if (m.t === "error") { state = { ...state, phase: "done", error: m.message }; render(); }
  });
  render();
  post({ t: "ready" });
})();
