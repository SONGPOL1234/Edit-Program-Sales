/* กระดิ่งแจ้งเตือนบนหน้าแรก  ถ้ายังไม่ติดตั้งตาราง จะไม่แสดงอะไร */
authReady.then(function (u) {
  if (!u) return;
  fetch("/api/notify").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d || !d.ready || !d.unread) return;
    var main = document.querySelector("main");
    if (!main) return;
    var box = document.createElement("div");
    box.className = "panel";
    box.style.marginBottom = "14px";
    var rows = (d.rows || []).filter(function (x) { return !x.read; }).slice(0, 8);
    box.innerHTML = "<b>มี " + d.unread + " เรื่องที่ควรรู้อยู่</b>"
      + rows.map(function (x) {
        var href = x.href || "/my-work/";
        return "<div><a href=\"" + href.replace(/"/g, "") + "\">" + esc(x.title) + "</a>"
          + (x.body ? " <span class=\"note\">" + esc(x.body) + "</span>" : "") + "</div>";
      }).join("")
      + "<p><button class=\"btn\" type=\"button\" id=\"notifyRead\">อ่านแล้ว</button></p>";
    main.insertBefore(box, main.firstChild);
    document.getElementById("notifyRead").onclick = function () {
      fetch("/api/notify/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{\"all\":true}" })
        .then(function () { box.remove(); });
    };
  }).catch(function () {});
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]; }); }
});
