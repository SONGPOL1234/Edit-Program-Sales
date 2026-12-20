(function () {
"use strict";
const $ = id => document.getElementById(id);
let data = null;

function render() {
  const root = $("list");
  root.innerHTML = "";
  if (!data.ready) {
    $("asof").textContent = "ยังไม่ได้ติดตั้ง Report_Subscription.sql";
    root.innerHTML = '<div class="panel"><p class="note">ยังไม่ได้ติดตั้งตารางสมัครรับรายงาน (รัน Database/Report_Subscription.sql)</p></div>';
    return;
  }
  for (const rep of data.reports) {
    const act = new Set((data.subscriptions || []).filter(s => s.report === rep.code).map(s => s.role));
    const box = document.createElement("div");
    box.className = "rep";

    const h = document.createElement("h3");
    h.textContent = rep.name;
    box.appendChild(h);
    const code = document.createElement("div");
    code.className = "code";
    code.textContent = rep.code;
    box.appendChild(code);

    const roles = document.createElement("div");
    roles.className = "roles";
    roles.dataset.report = rep.code;
    for (const r of data.roles) {
      const label = document.createElement("label");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = r.code;
      cb.checked = act.has(r.code);
      cb.addEventListener("change", () => { saveBtn.disabled = false; });
      label.appendChild(cb);
      label.appendChild(document.createTextNode(" " + r.text));
      roles.appendChild(label);
    }
    box.appendChild(roles);

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn primary";
    saveBtn.textContent = "บันทึก";
    saveBtn.disabled = true;
    saveBtn.addEventListener("click", () => saveReport(rep.code, roles, saveBtn));
    box.appendChild(saveBtn);

    root.appendChild(box);
  }
  $("asof").textContent = "ผู้รับรายงานตามบทบาท (บันทึกแล้วระบบจะใช้ทันที)";
}

async function saveReport(code, rolesBox, btn) {
  const roles = [...rolesBox.querySelectorAll("input:checked")].map(x => x.value);
  btn.disabled = true;
  try {
    const r = await fetch("/api/reports", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ report: code, roles }),
    }).then(x => x.json());
    if (r.ok === false) throw new Error(r.error || "ล้มเหลว");
    $("asof").textContent = "บันทึกแล้ว : " + code + " ส่งให้ " + r.count + " บทบาท";
    await load();
  } catch (e) {
    btn.disabled = false;
    alert(e.message);
  }
}

async function load() {
  data = await fetch("/api/reports").then(r => r.json());
  render();
}

authReady.then(load).catch(() => {});
})();