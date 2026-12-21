/* สแกนบาร์โค้ด / QR ด้วยกล้องมือถือ (BarcodeDetector ของเบราว์เซอร์ ประมวลผลในเครื่อง ไม่ส่งภาพออก)
   Scan.attach(input, { onHit: code => …, formats: ["code_128", …] })  เติมปุ่ม 📷 ต่อท้ายช่อง เมื่อเจอรหัสจะใส่ค่าในช่องและยิง event input
   เบราว์เซอร์ที่ไม่มี BarcodeDetector (เช่น Firefox, Safari รุ่นเก่า) จะไม่แสดงปุ่ม พิมพ์หรือใช้เครื่องยิงบาร์โค้ดแทน
   Scan.ok() = ใช้กล้องสแกนได้ไหม */
(function () {
"use strict";
const ok = () => "BarcodeDetector" in window && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const WANT = ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "itf", "data_matrix"];
let box = null;

function overlay() {
  if (box) return box;
  box = document.createElement("div");
  box.className = "mback";
  box.innerHTML = `<div class="mbox" style="max-width:480px"><div class="mhead"><h3>สแกนบาร์โค้ด</h3><button class="btn x" type="button" data-scan-close>✕</button></div>
    <div class="mcont"><video playsinline muted style="width:100%;border-radius:var(--r)"></video><p class="note" data-scan-msg>หันกล้องไปที่บาร์โค้ดหรือ QR</p></div>
    <div class="mfoot"><span class="sp"></span><button class="btn" type="button" data-scan-close>ปิด</button></div></div>`;
  document.body.appendChild(box);
  return box;
}

/* เปิดกล้องจนเจอรหัสแรก คืน Promise<string|null> (null = ปิดเอง) */
async function read(opt) {
  const o = opt || {};
  if (!ok()) throw new Error("เบราว์เซอร์นี้สแกนด้วยกล้องไม่ได้ ให้พิมพ์รหัสแทน");
  const have = window.BarcodeDetector.getSupportedFormats ? await window.BarcodeDetector.getSupportedFormats() : WANT;
  const formats = (o.formats || WANT).filter(f => have.includes(f));
  const det = new window.BarcodeDetector(formats.length ? { formats } : undefined);
  const el = overlay(), video = el.querySelector("video");
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  el.classList.add("show");
  video.srcObject = stream;
  await video.play().catch(() => {});
  return new Promise(resolve => {
    let done = false;
    const stop = code => {
      if (done) return; done = true;
      stream.getTracks().forEach(t => t.stop());
      video.srcObject = null;
      el.classList.remove("show");
      el.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      resolve(code);
    };
    const onClick = e => { if (e.target === el || e.target.closest("[data-scan-close]")) stop(null); };
    const onKey = e => { if (e.key === "Escape") stop(null); };
    el.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    const tick = async () => {
      if (done) return;
      const codes = await det.detect(video).catch(() => []);
      const hit = codes[0] && codes[0].rawValue;
      if (hit) { if (navigator.vibrate) navigator.vibrate(60); stop(String(hit).trim()); return; }
      setTimeout(tick, 120);
    };
    tick();
  });
}

function attach(input, opt) {
  if (!input || !ok() || input.dataset.scan) return null;
  const o = opt || {};
  input.dataset.scan = "1";
  const b = document.createElement("button");
  b.type = "button"; b.className = "btn sm"; b.textContent = "📷 สแกน"; b.title = "สแกนบาร์โค้ดด้วยกล้อง";
  b.style.marginTop = "4px";
  input.insertAdjacentElement("afterend", b);
  b.addEventListener("click", async () => {
    try {
      let code = await read(o);
      if (code == null) return;
      /* QR ที่เป็นลิงก์ของระบบ (…?no=XXX หรือ ?sku=XXX) ใช้เฉพาะค่า */
      const m = code.match(/[?&#](?:no|sku|q)=([^&#]+)/);
      if (m) code = decodeURIComponent(m[1]);
      input.value = code;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      if (o.onHit) o.onHit(code);
    } catch (e) { alert(e.message || "เปิดกล้องไม่ได้"); }
  });
  return b;
}

window.Scan = { ok, read, attach };
})();
