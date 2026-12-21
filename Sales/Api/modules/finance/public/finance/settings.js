(async function () {
"use strict";
const $ = id => document.getElementById(id);
async function api(path, body) {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}
function show(s) {
  $("ppId").value = s.promptPayId || ""; $("ppOn").checked = s.promptPayOn; $("etaxOn").checked = s.etaxMailOn; $("etaxCc").value = s.etaxMailCc || "";
  $("stmOn").checked = s.statementMailOn; $("stmDay").value = s.statementDay; $("petty").value = s.pettyFloat;
  $("attOver").value = s.attachRequiredOver; $("eFiling").checked = s.taxEFiling;
  $("asof").textContent = s.updatedBy ? "แก้ล่าสุดโดย " + s.updatedBy + " " + String(s.updatedAt || "").slice(0, 16).replace("T", " ") : "ยังไม่เคยแก้";
}
$("bSave").onclick = async () => {
  $("err").textContent = "";
  try {
    show(await api("/api/account/tools/setting", { promptPayId: $("ppId").value, promptPayOn: $("ppOn").checked, etaxMailOn: $("etaxOn").checked, etaxMailCc: $("etaxCc").value,
      statementMailOn: $("stmOn").checked, statementDay: $("stmDay").value, pettyFloat: $("petty").value,
      attachRequiredOver: $("attOver").value, taxEFiling: $("eFiling").checked }));
    $("err").textContent = "บันทึกแล้ว";
  } catch (e) { $("err").textContent = e.message; }
};
try {
  if (window.authReady) await authReady;
  const s = await api("/api/account/tools/setting");
  show(s);
  if (!s.canEdit) { document.querySelectorAll("main input").forEach(i => { i.disabled = true; }); $("bSave").hidden = true; $("asof").textContent += " · แก้ได้เฉพาะผู้จัดการ"; }
} catch (e) { $("asof").textContent = "โหลดไม่ได้: " + e.message; }
})();
