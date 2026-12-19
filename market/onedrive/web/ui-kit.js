// ui-kit de pantallas de plugins Atalaya (sin dependencias). Reutilizable: copia ui-kit.js y ui-kit.css a market/<id>/web/.
// Sustituye a alert/confirm/prompt nativos (prohibidos en las pantallas de plugins) por un modal con el aspecto de
// los del dashboard y añade toasts para avisos no bloqueantes. Requiere ui-kit.css.
//   await uiAlert("Texto", { title })                       → undefined
//   await uiConfirm("¿Seguro?", { title, okText, danger })  → true | false
//   await uiPrompt("Nombre", { title, value, placeholder, okText, validate: (v) => "error" | "" }) → string | null
//   toast("Guardado", { type: "ok" | "warn" | "err" | "info", ms })
(function () {
  let seq = 0;
  function modal({ title, message, okText = "Aceptar", cancelText = "Cancelar", cancel = true, danger = false, input = null, validate }) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const id = `nx-modal-${++seq}`;
      const back = document.createElement("div");
      back.className = "nx-backdrop";
      const box = document.createElement("div");
      box.className = "nx-modal" + (danger ? " danger" : "");
      box.setAttribute("role", cancel ? "dialog" : "alertdialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-labelledby", id + "-t");
      box.setAttribute("aria-describedby", id + "-m");
      box.tabIndex = -1;
      const head = document.createElement("div");
      head.className = "nx-modal-head";
      const dot = document.createElement("span");
      dot.className = "nx-dot";
      const h = document.createElement("h2");
      h.id = id + "-t";
      h.textContent = title || (input ? "Introduce un valor" : cancel ? "Confirmar" : "Aviso");
      head.append(dot, h);
      const body = document.createElement("div");
      body.className = "nx-modal-body";
      const m = document.createElement("div");
      m.id = id + "-m";
      m.textContent = message || "";
      body.append(m);
      let inp, err;
      if (input) {
        inp = document.createElement("input");
        inp.className = "nx-input";
        inp.value = input.value ?? "";
        if (input.placeholder) inp.placeholder = input.placeholder;
        inp.setAttribute("aria-label", message || h.textContent);
        err = document.createElement("div");
        err.className = "nx-error";
        err.setAttribute("aria-live", "polite");
        body.append(inp, err);
      }
      const foot = document.createElement("div");
      foot.className = "nx-modal-foot";
      const ok = document.createElement("button");
      ok.type = "button";
      ok.className = "nx-btn primary" + (danger ? " danger" : "");
      ok.textContent = okText;
      if (cancel) {
        const no = document.createElement("button");
        no.type = "button";
        no.className = "nx-btn";
        no.textContent = cancelText;
        no.onclick = () => close(false);
        foot.append(no);
      }
      foot.append(ok);
      box.append(head, body, foot);
      back.append(box);

      const check = () => {
        const msg = validate ? validate(inp.value) || "" : "";
        err.textContent = msg;
        inp.setAttribute("aria-invalid", msg ? "true" : "false");
        return !msg;
      };
      const accept = () => {
        if (inp && !check()) return inp.focus();
        close(true);
      };
      function close(accepted) {
        document.removeEventListener("keydown", onKey, true);
        back.remove();
        if (prevFocus && prevFocus.focus) prevFocus.focus({ preventScroll: true });
        if (input) resolve(accepted ? inp.value.trim() : null);
        else resolve(cancel ? accepted : undefined);
      }
      function onKey(e) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close(false);
        } else if (e.key === "Enter" && !e.isComposing && !(e.target instanceof HTMLButtonElement && e.target !== ok)) {
          e.preventDefault();
          e.stopPropagation();
          accept();
        } else if (e.key === "Tab") {
          const f = [...box.querySelectorAll("input, button")];
          const i = f.indexOf(document.activeElement);
          const n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : i === f.length - 1 ? 0 : i + 1;
          e.preventDefault();
          f[n].focus();
        }
      }
      ok.onclick = accept;
      if (inp) inp.oninput = () => err.textContent && check();
      back.onmousedown = (e) => e.target === back && close(false);
      document.addEventListener("keydown", onKey, true);
      document.body.append(back);
      if (inp) {
        inp.focus();
        inp.select();
      } else ok.focus();
    });
  }

  window.uiAlert = (message, o = {}) => modal({ ...o, message, cancel: false });
  window.uiConfirm = (message, o = {}) => modal({ okText: o.danger ? "Eliminar" : "Aceptar", ...o, message });
  window.uiPrompt = (message, o = {}) =>
    modal({
      ...o,
      message,
      input: { value: o.value, placeholder: o.placeholder },
      validate: (v) => (!v.trim() && !o.allowEmpty ? "No puede estar vacío" : o.validate ? o.validate(v.trim()) : ""),
    });

  let host;
  window.toast = (text, o = {}) => {
    if (!host) {
      host = document.createElement("div");
      host.className = "nx-toasts";
      host.setAttribute("role", "status");
      host.setAttribute("aria-live", "polite");
      document.body.append(host);
    }
    const t = document.createElement("div");
    t.className = "nx-toast " + (o.type || "info");
    t.textContent = text;
    const kill = () => t.remove();
    t.onclick = kill;
    host.append(t);
    setTimeout(kill, o.ms || (o.type === "err" ? 7000 : 3500));
  };
})();
