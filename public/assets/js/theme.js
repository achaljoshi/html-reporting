/* ============================================================
   Light / dark theme. Stored choice in localStorage: "" = follow the OS, else "light" / "dark".
   The effective theme sets data-theme on <html> (a pre-paint script in index.html does it before CSS loads); style.css flips the colour tokens. Charts and the POAP canvas
   read the tokens via ATS.cssVar, so a re-render (ATS.shell.render) repaints them in the new theme.
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const KEY = "ats_theme";
  const read = () => { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
  const write = (v) => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) {} };
  const osDark = () => !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  // data-theme always carries the effective theme (auto resolves to the OS), so style.css needs one dark block
  const apply = (v) => { document.documentElement.setAttribute("data-theme", v === "dark" || v === "light" ? v : (osDark() ? "dark" : "light")); };

  let cur = read();
  apply(cur);   // as early as possible to limit the flash before the app renders

  const effective = () => (cur === "dark" || cur === "light" ? cur : (osDark() ? "dark" : "light"));
  function redraw() { try { if (ATS.shell && ATS.shell.render) ATS.shell.render(); } catch (e) {} }

  const T = (ATS.theme = {});
  T.get = () => cur;                 // "" (auto), "light" or "dark"
  T.effective = effective;           // "light" | "dark"
  T.set = function (v) { cur = v === "dark" || v === "light" ? v : ""; write(cur); apply(cur); ATS.emit("theme", effective()); redraw(); };
  T.toggle = () => T.set(effective() === "dark" ? "light" : "dark");
  // three-state cycle for the sidebar button (#39): Auto -> Dark -> Light -> Auto, so the
  // auto mode the app starts in stays reachable from the UI (toggle() alone strands it —
  // once a user picked an explicit theme there was no way back to following the OS)
  T.cycle = () => T.set(cur === "" ? "dark" : cur === "dark" ? "light" : "");

  // follow the OS live while in auto mode
  if (window.matchMedia) { try { window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (!cur) { apply(cur); ATS.emit("theme", effective()); redraw(); } }); } catch (e) {} }

  // print artefacts are always light (#38): a browser print of a dark app flips the attribute
  // directly for the print only — the stored preference (cur) is never touched — and restores
  // it afterwards, the same rule the PDF export wrap follows
  let printFlipped = false;
  window.addEventListener("beforeprint", () => { if (effective() === "dark") { printFlipped = true; document.documentElement.setAttribute("data-theme", "light"); redraw(); } });
  window.addEventListener("afterprint", () => { if (printFlipped) { printFlipped = false; apply(cur); redraw(); } });
})();
