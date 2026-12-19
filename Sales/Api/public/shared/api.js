/* เรียก /api/quotation โดยไม่ส่งชื่อจาก localStorage
   ชื่อผู้บันทึกมาจาก session ฝั่ง server */
(function () {
  "use strict";
  async function read(r) {
    const j = await r.json().catch(() => ({ error: "เซิร์ฟเวอร์ตอบผิดรูปแบบ (HTTP " + r.status + ")" }));
    if (!r.ok) throw Object.assign(new Error(j.error || "HTTP " + r.status), { status: r.status });
    return j;
  }
  async function quotationApi(path, body) {
    const o = {};
    if (body !== undefined) {
      o.method = "POST";
      o.headers = { "Content-Type": "application/json" };
      o.body = JSON.stringify(body);
    }
    return read(await fetch("/api/quotation/" + path, o));
  }
  async function quotationUpload(no, kind, file, version) {
    if (!file) throw new Error("ยังไม่ได้เลือกไฟล์");
    if (file.size > 10 * 1024 * 1024) throw new Error("ไฟล์ใหญ่เกิน 10 MB");
    const r = await fetch("/api/quotation/file?no=" + encodeURIComponent(no) + "&kind=" + kind + "&name=" + encodeURIComponent(file.name) + "&version=" + encodeURIComponent(version || ""),
      { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
    return read(r);
  }
  window.quotationApi = quotationApi;
  window.quotationUpload = quotationUpload;
})();
