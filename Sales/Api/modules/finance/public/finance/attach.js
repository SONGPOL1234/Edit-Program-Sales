/* รูปใบเสร็จ / ใบกำกับที่แนบกับเอกสารบัญชี (ต้องโหลด listview.js ก่อน)
   Attach.open({ kind: "EXP" | "PCV" | "AP", id, title, onChange })   เปิดหน้าต่างดู / เพิ่ม / เอาออก
   Attach.counts(kind) → { requiredOver, counts: { id: n } }           ใช้ทำป้ายในรายการ
   มือถือ : ปุ่มเพิ่มเปิดกล้องได้ รูปถูกย่อให้ด้านยาวไม่เกิน 1600px (JPEG) ก่อนส่ง  PDF ส่งตามเดิม ไม่เกิน 10 MB */
(function () {
"use strict";
const esc = ListView.esc;
const MAX_SIDE = 1600;
let dlg = null, cur = null;
function build() {
  const el = document.createElement("div");
  el.className = "mback"; el.id = "dAttach";
  el.innerHTML = `<div class="mbox" style="max-width:640px">
    <div class="mhead"><h3 data-att="t">รูปใบเสร็จ</h3><button class="btn x" data-close>✕</button></div>
    <div class="mcont"><p class="lmeta" data-att="info"></p><div class="att" data-att="list"></div></div>
    <div class="mfoot"><span class="err" data-err></span><span class="sp"></span><button class="btn" data-close>ปิด</button></div></div>`;
  document.body.appendChild(el);
  dlg = ListView.dialog("dAttach");
  el.addEventListener("change", e => { if (e.target.matches("input[type=file]")) upload([...e.target.files]).finally(() => { e.target.value = ""; }); });
  el.addEventListener("click", async e => {
    const b = e.target.closest("button[data-rm]");
    if (!b) return;
    if (!confirm("เอาไฟล์นี้ออก?")) return;
    try { await post("/api/account/attach-remove", { id: +b.dataset.rm }); await draw(true); } catch (err) { dlg.err(err.message); }
  });
}
async function post(path, body) {
  const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j;
}
/* ย่อรูปบนเครื่องก่อนส่ง (ภาพจากกล้องมือถือมัก 3–8 MB) */
async function shrink(file) {
  if (!/^image\//.test(file.type)) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("เปิดรูปไม่ได้ ลองเลือกเป็น JPG หรือ PNG")); i.src = url; });
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    if (k === 1 && file.size < 1.5e6 && /jpe?g|png/.test(file.type)) return file;
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", 0.85));
    return blob || file;
  } finally { URL.revokeObjectURL(url); }
}
async function upload(files) {
  dlg.err("");
  for (const f of files) {
    try {
      dlg.err("กำลังส่ง " + f.name + " …");
      const b = await shrink(f);
      const name = b === f ? f.name : f.name.replace(/\.[^.]+$/, "") + ".jpg";
      const r = await fetch(`/api/account/attach?kind=${cur.kind}&id=${cur.id}&name=${encodeURIComponent(name)}`, { method: "POST", headers: { "Content-Type": b.type || "application/octet-stream" }, body: b });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
    } catch (e) { dlg.err(f.name + " : " + e.message); await draw(true); return; }
  }
  dlg.err("");
  await draw(true);
}
async function draw(changed) {
  const r = await fetch(`/api/account/attach/list?kind=${cur.kind}&id=${cur.id}`);
  const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status);
  const list = dlg.el.querySelector('[data-att="list"]');
  list.innerHTML = j.rows.map(f => {
    const src = "/api/account/attach/file?id=" + f.id;
    const pic = /^image\//.test(f.type) ? `<img src="${src}" alt="${esc(f.name)}" loading="lazy">` : "PDF";
    return `<figure><a href="${src}" target="_blank" rel="noopener" title="${esc(f.name + " · " + (f.by || "") + " " + (f.at || ""))}">${pic}</a>
      <figcaption><span>${esc(f.name)}</span>${f.canRemove ? `<button class="btn sm x" data-rm="${f.id}" title="เอาออก">✕</button>` : ""}</figcaption></figure>`;
  }).join("") + `<label class="add"><input type="file" accept="image/*" capture="environment">+ ถ่ายรูป</label><label class="add"><input type="file" accept="image/*,application/pdf" multiple>+ เลือกไฟล์</label>`;
  dlg.el.querySelector('[data-att="info"]').textContent = j.rows.length ? j.rows.length + " ไฟล์ · กดรูปเพื่อดูขนาดเต็ม" : "ยังไม่มีรูป · มือถือกดปุ่มเพื่อถ่ายรูปใบเสร็จได้เลย";
  if (changed && cur.onChange) cur.onChange(j.rows.length);
}
window.Attach = {
  async open(o) {
    if (!dlg) build();
    cur = o;
    dlg.el.querySelector('[data-att="t"]').textContent = "รูปใบเสร็จ · " + (o.title || o.kind + " " + o.id);
    dlg.open();
    try { await draw(false); } catch (e) { dlg.err(e.message); }
  },
  async counts(kind) {
    try { const r = await fetch("/api/account/attach/count?kind=" + kind); return r.ok ? await r.json() : { requiredOver: 0, counts: {} }; }
    catch (e) { return { requiredOver: 0, counts: {} }; }
  },
};
})();
