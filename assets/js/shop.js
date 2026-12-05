/* ===== Nông sản Tây Nguyên – shop.js =====
 * Giỏ hàng (localStorage), tìm kiếm gợi ý, popup thêm giỏ
 * và xử lý riêng từng trang theo main#page[data-page].
 */
(function () {
  "use strict";
  var D = window.NS;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var money = function (n) { return Math.round(n).toLocaleString("vi-VN") + "đ"; };
  var qs = function (k) { return new URLSearchParams(location.search).get(k); };
  var fold = function (s) { return String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d"); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var IMG = "assets/img/sp/";
  var store = {
    get: function (k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  var find = function (list, ma) { return list.filter(function (x) { return x.ma === ma; })[0]; };
  var byMa = function (ma) { return find(D.sanPham, ma); };
  var catOf = function (ma) { return find(D.danhMuc, ma); };
  var vungOf = function (ma) { return find(D.vung, ma); };
  var dungOf = function (ma) { return find(D.dung, ma); };
  var pct = function (p) { return p.giaCu ? Math.round(100 - p.gia * 100 / p.giaCu) : 0; };

  /* ---------- Quy cách gói ---------- */
  function sizesOf(p) {
    if (p.loai === "qua" || !/^\d+(g|ml)$/.test(p.goi)) return [{ k: "1", t: p.goi, x: 1 }];
    var n = parseInt(p.goi, 10), u = p.goi.replace(/\d+/, "");
    if (u === "g") {
      // giá theo gram, gói nhỏ hơn gói gốc +10% (công đóng gói), gói lớn hơn −5%
      return [100, 300, 500, 1000].concat(n).filter(function (g, i, a) { return a.indexOf(g) === i; }).sort(function (a, b) { return a - b; })
        .map(function (g) { return { k: g === n ? "1" : "g" + g, t: g >= 1000 ? g / 1000 + "kg" : g + "g", x: g / n * (g < n ? 1.1 : g > n ? .95 : 1) }; });
    }
    return [{ k: "1", t: p.goi, x: 1 }, { k: "2", t: (n * 2 >= 1000 ? n * 2 / 1000 + (u === "g" ? "kg" : " lít") : n * 2 + u), x: 1.9 }];
  }
  function extrasOf(p) { return p.loai === "qua" ? [{ k: "thiep", t: "In thiệp lời chúc", g: 0 }] : [{ k: "hop", t: "Đóng hộp quà kraft", g: 30000 }]; }
  function unitPrice(p, sizeK, extras) {
    var s = sizesOf(p).filter(function (x) { return x.k === sizeK; })[0] || sizesOf(p).filter(function (x) { return x.k === "1"; })[0];
    return Math.round(p.gia * s.x / 1000) * 1000 + extrasOf(p).filter(function (e) { return extras.indexOf(e.k) > -1; }).reduce(function (a, e) { return a + e.g; }, 0);
  }
  function noteOf(p, sizeK, extras) {
    var s = sizesOf(p).filter(function (x) { return x.k === sizeK; })[0] || sizesOf(p).filter(function (x) { return x.k === "1"; })[0];
    return ["Gói " + s.t].concat(extrasOf(p).filter(function (e) { return extras.indexOf(e.k) > -1; }).map(function (e) { return e.t; })).join(", ");
  }

  /* ---------- Giỏ hàng ---------- */
  var Cart = {
    KEY: "ns_gio",
    raw: function () { return store.get(this.KEY, []).filter(function (i) { return byMa(i.ma); }); },
    save: function (items) { store.set(this.KEY, items); UI.count(); },
    add: function (ma, size, extras, qty) {
      var items = this.raw(), key = [ma, size, extras.slice().sort().join("+")].join("|");
      var hit = items.filter(function (i) { return i.key === key; })[0];
      if (hit) hit.qty = Math.min(50, hit.qty + qty); else items.push({ key: key, ma: ma, size: size, extras: extras, qty: qty });
      this.save(items);
    },
    setQty: function (key, q) { var items = this.raw(); items.forEach(function (i) { if (i.key === key) i.qty = Math.min(50, Math.max(1, q)); }); this.save(items); },
    remove: function (key) { this.save(this.raw().filter(function (i) { return i.key !== key; })); },
    lines: function () {
      return this.raw().map(function (i) { var p = byMa(i.ma); return { key: i.key, p: p, qty: i.qty, unit: unitPrice(p, i.size, i.extras), note: noteOf(p, i.size, i.extras) }; });
    },
    sub: function () { return this.lines().reduce(function (a, l) { return a + l.unit * l.qty; }, 0); },
    count: function () { return this.raw().reduce(function (a, i) { return a + i.qty; }, 0); }
  };
  var FREE = 500000;
  var COUPONS = {
    TAYNGUYEN10: { t: "Giảm 10% (tối đa 100.000đ)", min: 0, calc: function (s) { return Math.min(100000, Math.round(s * .1 / 1000) * 1000); } },
    MUAVU30: { t: "Giảm 30.000đ cho đơn từ 300.000đ", min: 300000, calc: function () { return 30000; } },
    FREESHIP: { t: "Miễn phí giao hàng", min: 0, ship: true, calc: function () { return 0; } }
  };
  function couponCheck(code, sub) {
    var c = COUPONS[code];
    if (!c) return { ok: false, msg: "Mã giảm giá không tồn tại." };
    if (sub < c.min) return { ok: false, msg: "Mã " + code + " chỉ áp dụng cho đơn từ " + money(c.min) + "." };
    return { ok: true, c: c, off: c.calc(sub), msg: "Áp dụng thành công: " + c.t + "." };
  }

  /* ---------- Thẻ sản phẩm: nhãn túi kraft ---------- */
  function card(p) {
    var d = pct(p), url = "san-pham.html?ma=" + p.ma;
    return '<article class="pc"><a class="pc__pic" href="' + url + '"><img src="' + IMG + p.anh[0] + '" alt="' + esc(p.ten) + '" loading="lazy">' + (d ? '<span class="pc__sale">-' + d + "%</span>" : "") + "</a>" +
      '<div class="pc__tag"><span class="pc__meta">' + esc(vungOf(p.vung).ten.split(",")[0]) + " · " + esc(p.goi) + "</span>" +
      '<h3><a href="' + url + '">' + esc(p.ten) + "</a></h3>" +
      '<div class="pc__row"><span class="pc__price">' + money(p.gia) + (p.giaCu ? " <s>" + money(p.giaCu) + "</s>" : "") + "</span>" +
      '<button class="pc__add" type="button" data-add="' + p.ma + '" aria-label="Thêm ' + esc(p.ten) + ' vào giỏ">+</button></div></div></article>';
  }
  var fill = function (el, list, empty) { el.innerHTML = list.length ? list.map(card).join("") : '<p class="empty">' + (empty || "Không có sản phẩm phù hợp.") + "</p>"; };

  /* ---------- Giao diện chung ---------- */
  var UI = {
    count: function () { var n = Cart.count(); $$("[data-count]").forEach(function (el) { el.textContent = n; }); },
    toast: function (t) { var el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(this.tt); this.tt = setTimeout(function () { el.classList.remove("on"); }, 2500); },
    close: function () { $("#mnav").classList.remove("open"); $$("[data-act=menu]").forEach(function (x) { x.setAttribute("aria-expanded", "false"); }); UI.hideAdded(); },
    hideAdded: function () { $("#added").classList.remove("on"); },
    popup: function (p, note, unit, qty) {
      var el = $("#added");
      el.innerHTML = '<div class="added__head">Đã thêm vào giỏ<button type="button" data-act="hide" aria-label="Đóng">×</button></div>' +
        '<div class="added__body"><img src="' + IMG + p.anh[0] + '" alt=""><div><b>' + esc(p.ten) + "</b><small>" + esc(note) + " · SL " + qty + '</small><small class="num">' + money(unit * qty) + "</small>" +
        '<small style="margin-top:6px">Giỏ hàng: ' + Cart.count() + " sản phẩm · " + money(Cart.sub()) + "</small></div></div>" +
        '<div class="added__foot"><a class="btn btn-line" href="gio-hang.html">Xem giỏ</a><a class="btn btn-main" href="thanh-toan.html">Thanh toán</a></div>';
      el.classList.add("on");
      clearTimeout(UI.at); UI.at = setTimeout(UI.hideAdded, 6000);
    },
    quickAdd: function (ma) {
      var p = byMa(ma); if (!p) return;
      var ex = extrasOf(p)[0].g === 0 ? [extrasOf(p)[0].k] : [];
      Cart.add(ma, "1", ex, 1);
      this.popup(p, noteOf(p, "1", ex), unitPrice(p, "1", ex), 1);
    },
    init: function () {
      this.count();
      var q = $("#q"), box = $("#suggest");
      if (qs("q")) q.value = qs("q");
      q.addEventListener("input", function () {
        var w = fold(q.value.trim());
        if (w.length < 2) { box.style.display = "none"; return; }
        var list = D.sanPham.filter(function (p) { return fold(p.ten + " " + p.tp.join(" ") + " " + catOf(p.loai).ten + " " + p.maSP).indexOf(w) > -1; });
        box.innerHTML = list.length ? list.slice(0, 6).map(function (p) { return '<a href="san-pham.html?ma=' + p.ma + '"><img src="' + IMG + p.anh[0] + '" alt=""><span>' + esc(p.ten) + "</span><b>" + money(p.gia) + "</b></a>"; }).join("") +
          (list.length > 6 ? '<a href="tim-kiem.html?q=' + encodeURIComponent(q.value) + '"><span>Xem tất cả ' + list.length + " kết quả</span></a>" : "") : "<p>Không tìm thấy sản phẩm phù hợp.</p>";
        box.style.display = "block";
      });
      document.addEventListener("click", function (e) {
        var t = e.target;
        if (!t.closest(".search")) box.style.display = "none";
        var a = t.closest("[data-act]"), act = a && a.getAttribute("data-act");
        if (act === "menu") { $("#mnav").classList.add("open"); a.setAttribute("aria-expanded", "true"); }
        if (act === "close") UI.close();
        if (act === "hide") UI.hideAdded();
        if (act === "filter") $("#filters").classList.toggle("open");
        var add = t.closest("[data-add]"); if (add) UI.quickAdd(add.getAttribute("data-add"));
        var qb = t.closest("[data-q]");
        if (qb) { var k = qb.getAttribute("data-k"), it = Cart.raw().filter(function (i) { return i.key === k; })[0]; if (it) Cart.setQty(k, it.qty + +qb.getAttribute("data-q")); Pages.refresh(); }
        var rm = t.closest("[data-rm]");
        if (rm && confirm("Bạn muốn xóa sản phẩm này khỏi giỏ hàng?")) { Cart.remove(rm.getAttribute("data-rm")); Pages.refresh(); }
      });
      document.addEventListener("change", function (e) {
        var k = e.target.getAttribute && e.target.getAttribute("data-k");
        if (k && e.target.tagName === "INPUT") { Cart.setQty(k, parseInt(e.target.value, 10) || 1); Pages.refresh(); }
      });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape") UI.close(); });
      var nf = $("#newsForm");
      nf.addEventListener("submit", function (e) {
        e.preventDefault();
        var v = nf.email.value.trim(), ok = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v);
        $("#newsMsg").textContent = ok ? "Đã ghi nhận. Mã TAYNGUYEN10 sẽ gửi tới " + v + "." : "Email không hợp lệ, vui lòng kiểm tra lại.";
        if (ok) { var list = store.get("ns_tin", []); list.push(v); store.set("ns_tin", list); nf.reset(); }
      });
      var here = location.pathname.split("/").pop() || "index.html";
      $$(".nav a").forEach(function (a) { if (a.getAttribute("href") === here) { a.classList.add("on"); a.setAttribute("aria-current", "page"); } });
    }
  };

  /* ---------- Các trang ---------- */
  var ICON = {
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="1"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    swap: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>'
  };
  var svg = function (k) { return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON[k] + "</svg>"; };
  var best = function () { return D.sanPham.slice().sort(function (a, b) { return b.daBan - a.daBan; }); };

  var Pages = {
    refresh: function () { if ($("#page").getAttribute("data-page") === "cart") this.cart(); },

    home: function () {
      var all = best(), tabs = $("#homeTabs");
      tabs.innerHTML = '<button class="chip on" type="button" role="tab" aria-selected="true" data-c="">Tất cả</button>' +
        D.danhMuc.filter(function (c) { return c.ma !== "qua"; }).map(function (c) { return '<button class="chip" type="button" role="tab" aria-selected="false" data-c="' + c.ma + '">' + c.ten + "</button>"; }).join("");
      var show = function (c) {
        fill($("#homeGrid"), all.filter(function (p) { return c ? p.loai === c : p.loai !== "qua"; }).slice(0, 8));
        $$("button", tabs).forEach(function (b) { var on = b.getAttribute("data-c") === c; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
        $("#homeMore").href = c ? catOf(c).trang : "tim-kiem.html";
      };
      tabs.onclick = function (e) { var b = e.target.closest("button"); if (b) show(b.getAttribute("data-c")); };
      show("");
      fill($("#giftGrid"), all.filter(function (p) { return p.loai === "qua"; }).slice(0, 4));
    },

    category: function () {
      var key = $("#page").getAttribute("data-cat"), all = D.sanPham.filter(function (p) { return p.loai === key; });
      var per = 9, pageNo = 1;
      $("#vungBox").innerHTML = D.vung.filter(function (v) { return all.some(function (p) { return p.vung === v.ma; }); })
        .map(function (v) { return '<label><input type="checkbox" name="vung" value="' + v.ma + '"> ' + v.ten + "</label>"; }).join("");
      $("#dungBox").innerHTML = D.dung.filter(function (d) { return all.some(function (p) { return p.dung.indexOf(d.ma) > -1; }); })
        .map(function (d) { return '<label><input type="checkbox" name="dung" value="' + d.ma + '"> ' + d.ten + "</label>"; }).join("");
      var SORT = { "pho-bien": function (a, b) { return b.daBan - a.daBan; }, moi: function (a, b) { return b.id - a.id; }, "gia-tang": function (a, b) { return a.gia - b.gia; }, "gia-giam": function (a, b) { return b.gia - a.gia; } };
      var draw = function () {
        var pr = $("[name=price]:checked").value, r = pr ? pr.split("-").map(Number) : null;
        var vs = $$("[name=vung]:checked").map(function (c) { return c.value; }), ds = $$("[name=dung]:checked").map(function (c) { return c.value; });
        var list = all.filter(function (p) {
          return (!r || (p.gia >= r[0] && p.gia <= r[1])) && (!vs.length || vs.indexOf(p.vung) > -1) && (!ds.length || ds.some(function (d) { return p.dung.indexOf(d) > -1; }));
        }).sort(SORT[$("#sortSel").value]);
        var pages = Math.max(1, Math.ceil(list.length / per)); pageNo = Math.min(pageNo, pages);
        var from = (pageNo - 1) * per;
        fill($("#catGrid"), list.slice(from, from + per), 'Không có sản phẩm nào khớp bộ lọc. <button type="button" data-reset>Bỏ lọc</button>');
        $("#catCount").textContent = list.length + " sản phẩm" + (pages > 1 ? " · trang " + pageNo + "/" + pages : "");
        $("#pager").innerHTML = pages > 1 ? Array.apply(null, { length: pages }).map(function (_, k) { return '<button type="button" class="' + (k + 1 === pageNo ? "on" : "") + '" data-p="' + (k + 1) + '" aria-label="Trang ' + (k + 1) + '">' + (k + 1) + "</button>"; }).join("") : "";
      };
      $("#filters").addEventListener("change", function () { pageNo = 1; draw(); });
      $("#sortSel").onchange = function () { pageNo = 1; draw(); };
      $("#pager").onclick = function (e) { var b = e.target.closest("[data-p]"); if (!b) return; pageNo = +b.getAttribute("data-p"); draw(); $(".shop").scrollIntoView(); };
      $("#catGrid").addEventListener("click", function (e) {
        if (!e.target.closest("[data-reset]")) return;
        $$("#filters input[type=checkbox]").forEach(function (c) { c.checked = false; }); $("[name=price][value='']").checked = true; draw();
      });
      draw();
    },

    product: function () {
      var p = byMa(qs("ma")) || D.sanPham[0], cat = catOf(p.loai);
      document.title = p.ten + " – Nông sản Tây Nguyên";
      $("#crumb").innerHTML = '<a href="index.html">Trang chủ</a><a href="' + cat.trang + '">' + cat.ten + "</a>" + esc(p.ten);
      var main = $("#mainImg"), box = $("#galMain");
      main.src = IMG + p.anh[0]; main.alt = p.ten;
      $("#thumbs").innerHTML = p.anh.map(function (a, i) { return '<button type="button" class="' + (i ? "" : "on") + '" data-src="' + a + '" aria-label="Ảnh ' + (i + 1) + '"><img src="' + IMG + a + '" alt=""></button>'; }).join("");
      $("#thumbs").onclick = function (e) { var b = e.target.closest("button"); if (!b) return; main.src = IMG + b.getAttribute("data-src"); $$("#thumbs button").forEach(function (x) { x.classList.toggle("on", x === b); }); };
      box.onclick = function () { box.classList.toggle("zoom"); };
      box.onmousemove = function (e) { var r = box.getBoundingClientRect(); main.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + "% " + ((e.clientY - r.top) / r.height * 100) + "%"; };
      box.onmouseleave = function () { box.classList.remove("zoom"); };

      var sizes = sizesOf(p), extras = extrasOf(p);
      $("#info").innerHTML = "<h1>" + esc(p.ten) + "</h1>" +
        '<p class="info__meta">' + cat.ten + " · mã " + p.maSP + " · đã bán " + p.daBan + "</p>" +
        '<div class="info__price"><b id="price"></b>' + (p.giaCu ? "<s>" + money(p.giaCu) + "</s>" : "") + "<small>Giá đã gồm VAT. Phí giao tính theo tỉnh ở bước thanh toán.</small></div>" +
        '<p class="info__lead">' + esc(p.moTa[0]) + "</p>" +
        '<dl class="spec"><div><dt>Vùng</dt><dd>' + esc(vungOf(p.vung).ten) + "</dd></div><div><dt>Quy cách</dt><dd>" + esc(p.goi) + "</dd></div></dl>" +
        '<fieldset class="opt"><legend>Quy cách gói</legend><div class="tickets">' +
        sizes.map(function (s, i) { return '<label><input type="radio" name="size" value="' + s.k + '"' + (s.k === "1" ? " checked" : "") + "><span>" + s.t + "</span></label>"; }).join("") + "</div></fieldset>" +
        '<fieldset class="opt"><legend>Thêm</legend><div class="tickets">' +
        extras.map(function (x) { return '<label><input type="checkbox" name="extra" value="' + x.k + '"' + (x.g === 0 ? " checked" : "") + "><span>" + x.t + "<small>" + (x.g ? "+" + money(x.g) : "miễn phí") + "</small></span></label>"; }).join("") + "</div></fieldset>" +
        '<div class="buy"><div class="qty"><button type="button" data-step="-1" aria-label="Bớt một">−</button><input id="qty" type="number" min="1" max="50" value="1" aria-label="Số lượng"><button type="button" data-step="1" aria-label="Thêm một">+</button></div>' +
        '<button class="btn btn-line" type="button" id="addBtn">Thêm vào giỏ</button><button class="btn btn-main" type="button" id="buyBtn">Mua ngay</button></div>' +
        '<ul class="facts"><li>' + svg("cal") + "Túi in ngày rang / ngày đóng gói và hạn dùng.</li><li>" + svg("box") + "Giao toàn quốc 2 – 4 ngày, miễn phí từ 500.000đ.</li><li>" + svg("eye") + "Được mở hộp kiểm tra trước khi trả tiền.</li><li>" + svg("swap") + "Túi rách, hạt ẩm, sai hàng: đổi mới trong 7 ngày.</li></ul>";
      var info = $("#info"), qty = $("#qty");
      var opts = function () { return { size: $("[name=size]:checked", info).value, extras: $$("[name=extra]:checked", info).map(function (c) { return c.value; }) }; };
      var price = function () { var o = opts(); $("#price").textContent = money(unitPrice(p, o.size, o.extras)); };
      info.addEventListener("change", price); price();
      $$("[data-step]", info).forEach(function (b) { b.onclick = function () { qty.value = Math.min(50, Math.max(1, (+qty.value || 1) + +b.getAttribute("data-step"))); }; });
      var add = function () { var o = opts(), n = Math.max(1, Math.min(50, +qty.value || 1)); Cart.add(p.ma, o.size, o.extras, n); return { note: noteOf(p, o.size, o.extras), unit: unitPrice(p, o.size, o.extras), n: n }; };
      $("#addBtn").onclick = function () { var r = add(); UI.popup(p, r.note, r.unit, r.n); };
      $("#buyBtn").onclick = function () { add(); location.href = "thanh-toan.html"; };

      $("#tab0").innerHTML = "<p>" + esc(p.moTa.join(" ")) + "</p><h4>Thành phần, đặc điểm</h4><ul>" + p.tp.map(function (f) { return "<li>" + esc(f.charAt(0).toUpperCase() + f.slice(1)) + "</li>"; }).join("") +
        "</ul><p><b>Hợp để:</b> " + esc(p.dung.map(function (x) { return dungOf(x).ten.toLowerCase(); }).join(", ")) + ".</p>";
      $("#tab1").innerHTML = "<ul>" + p.cachDung.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
      $(".tabsx__head").onclick = function (e) {
        var b = e.target.closest("button"); if (!b) return;
        $$(".tabsx__head button").forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });
        [0, 1, 2].forEach(function (k) { $("#tab" + k).hidden = String(k) !== b.getAttribute("data-tab"); });
      };
      fill($("#related"), D.sanPham.filter(function (x) { return x.loai === p.loai && x.ma !== p.ma; }).slice(0, 4));
      var seen = store.get("ns_xem", []).filter(function (m) { return m !== p.ma && byMa(m); });
      store.set("ns_xem", [p.ma].concat(seen).slice(0, 10));
      if (seen.length) { $("#seenSec").hidden = false; fill($("#seen"), seen.slice(0, 4).map(byMa)); }
    },

    search: function () {
      var q = (qs("q") || "").trim(), dung = qs("dung") || "";
      $("#sq").value = q;
      $("#sDung").innerHTML = '<a class="chip' + (dung ? "" : " on") + '" href="tim-kiem.html' + (q ? "?q=" + encodeURIComponent(q) : "") + '">Tất cả</a>' +
        D.dung.map(function (d) { return '<a class="chip' + (d.ma === dung ? " on" : "") + '" href="tim-kiem.html?dung=' + d.ma + (q ? "&q=" + encodeURIComponent(q) : "") + '">' + d.ten + "</a>"; }).join("");
      var words = fold(q).split(/\s+/).filter(Boolean);
      var list = D.sanPham.filter(function (p) {
        var hay = fold([p.ten, p.maSP, p.tp.join(" "), catOf(p.loai).ten, vungOf(p.vung).ten, p.dung.map(function (x) { return dungOf(x).ten; }).join(" ")].join(" "));
        return words.every(function (w) { return hay.indexOf(w) > -1; }) && (!dung || p.dung.indexOf(dung) > -1);
      });
      $("#sTitle").textContent = q ? "Tìm: “" + q + "”" : dung ? dungOf(dung).ten : "Tất cả sản phẩm";
      $("#sCount").textContent = list.length + " sản phẩm";
      var draw = function () {
        var s = $("#sSort").value;
        fill($("#sGrid"), list.slice().sort(s === "gia-tang" ? function (a, b) { return a.gia - b.gia; } : s === "gia-giam" ? function (a, b) { return b.gia - a.gia; } : function (a, b) { return b.daBan - a.daBan; }),
          'Không tìm thấy. Thử: <a href="tim-kiem.html?q=macca">macca</a>, <a href="tim-kiem.html?q=mật ong">mật ong</a>, <a href="tim-kiem.html?q=robusta">robusta</a>, hoặc mã như TN005.');
      };
      $("#sSort").onchange = draw; draw();
    },

    cart: function () {
      var view = $("#cartView"), lines = Cart.lines();
      if (!lines.length) { view.innerHTML = '<div class="cart-empty"><p>Giỏ hàng đang trống.</p><a class="btn btn-main" href="ca-phe.html">Xem cà phê</a></div>'; return; }
      var sub = Cart.sub(), code = store.get("ns_ma", ""), res = code ? couponCheck(code, sub) : null, off = res && res.ok ? res.off : 0;
      view.innerHTML = '<div class="cart"><div>' + lines.map(function (l) {
        return '<div class="line"><a href="san-pham.html?ma=' + l.p.ma + '"><img src="' + IMG + l.p.anh[0] + '" alt="' + esc(l.p.ten) + '"></a>' +
          '<div><b><a href="san-pham.html?ma=' + l.p.ma + '">' + esc(l.p.ten) + "</a></b><small>" + esc(l.note) + '</small><small class="num">Đơn giá ' + money(l.unit) + "</small>" +
          '<div class="qty"><button type="button" data-q="-1" data-k="' + esc(l.key) + '" aria-label="Bớt một">−</button><input type="number" min="1" max="50" value="' + l.qty + '" data-k="' + esc(l.key) + '" aria-label="Số lượng"><button type="button" data-q="1" data-k="' + esc(l.key) + '" aria-label="Thêm một">+</button></div><br>' +
          '<button class="rm" type="button" data-rm="' + esc(l.key) + '">Bỏ khỏi giỏ</button></div><span class="money">' + money(l.unit * l.qty) + "</span></div>";
      }).join("") + '<p style="margin-top:20px"><a class="link" href="tim-kiem.html">Mua thêm</a></p></div>' +
        '<aside class="card"><h2>Tạm tính</h2>' +
        '<p class="free">' + (sub < FREE ? "Thêm " + money(FREE - sub) + " để được miễn phí giao hàng." : "Đơn được miễn phí giao hàng.") + "</p>" +
        '<div class="row"><span>' + Cart.count() + ' sản phẩm</span><span class="num">' + money(sub) + "</span></div>" +
        (off ? '<div class="row"><span>Mã ' + code + '</span><span class="num">-' + money(off) + "</span></div>" : "") +
        '<form class="coupon" id="cpForm"><input id="cp" placeholder="Mã giảm giá" value="' + esc(code) + '" aria-label="Mã giảm giá"><button type="submit">Áp dụng</button></form>' +
        '<p class="cmsg ' + (res ? (res.ok ? "ok" : "bad") : "") + '" role="status">' + (res ? res.msg : "") + "</p>" +
        '<p class="hint">Mã đang có: <button type="button" data-code="TAYNGUYEN10">TAYNGUYEN10</button>, <button type="button" data-code="MUAVU30">MUAVU30</button>, <button type="button" data-code="FREESHIP">FREESHIP</button></p>' +
        '<div class="row row--total"><span>Cộng</span><span>' + money(sub - off) + '</span></div><p class="hint">Phí giao tính theo tỉnh ở bước sau.</p>' +
        '<a class="btn btn-main btn-block" href="thanh-toan.html" style="margin-top:14px">Tiến hành thanh toán</a></aside></div>';
      var apply = function (c) { store.set("ns_ma", c.trim().toUpperCase()); Pages.cart(); };
      $("#cpForm").onsubmit = function (e) { e.preventDefault(); apply($("#cp").value); };
      $$("[data-code]", view).forEach(function (b) { b.onclick = function () { apply(b.getAttribute("data-code")); }; });
    },

    checkout: function () {
      var view = $("#coView");
      if (!Cart.lines().length) { view.innerHTML = '<div class="cart-empty"><p>Giỏ hàng trống, chưa có gì để thanh toán.</p><a class="btn btn-main" href="ca-phe.html">Xem cà phê</a></div>'; return; }
      var f = $("#coForm");
      f.code.value = store.get("ns_ma", "");
      var calc = function () {
        var sub = Cart.sub(), res = f.code.value ? couponCheck(f.code.value, sub) : null, off = res && res.ok ? res.off : 0;
        var opt = f.province.selectedOptions[0], zone = opt ? opt.getAttribute("data-zone") : "";
        var ship = !zone ? null : sub >= FREE || (res && res.ok && res.c.ship) ? 0 : zone === "x" ? 35000 : 20000;
        var fast = f.ship.value === "fast" ? 25000 : 0;
        return { sub: sub, off: off, ship: ship, fast: fast, res: res, total: sub - off + (ship || 0) + fast };
      };
      var draw = function () {
        var c = calc();
        $("#coSum").innerHTML = "<h2>Đơn hàng</h2>" + Cart.lines().map(function (l) {
          return '<div class="co-item"><img src="' + IMG + l.p.anh[0] + '" alt=""><div>' + esc(l.p.ten) + " × " + l.qty + "<small>" + esc(l.note) + "</small></div><b>" + money(l.unit * l.qty) + "</b></div>";
        }).join("") +
          '<div class="coupon"><input id="code2" placeholder="Mã giảm giá" value="' + esc(f.code.value) + '" aria-label="Mã giảm giá"><button type="button" id="cpBtn">Áp dụng</button></div>' +
          '<p class="cmsg ' + (c.res ? (c.res.ok ? "ok" : "bad") : "") + '" role="status">' + (c.res ? c.res.msg : "") + "</p>" +
          '<div class="row"><span>Tiền hàng</span><span class="num">' + money(c.sub) + "</span></div>" +
          (c.off ? '<div class="row"><span>Giảm giá</span><span class="num">-' + money(c.off) + "</span></div>" : "") +
          '<div class="row"><span>Phí giao</span><span class="num">' + (c.ship === null ? "chọn tỉnh" : c.ship ? money(c.ship) : "miễn phí") + "</span></div>" +
          (c.fast ? '<div class="row"><span>Giao nhanh</span><span class="num">' + money(c.fast) + "</span></div>" : "") +
          '<div class="row row--total"><span>Tổng</span><span>' + money(c.total) + "</span></div>" +
          '<button class="btn btn-main btn-block" type="submit" form="coForm" style="margin-top:14px">Đặt hàng</button>' +
          '<p class="hint" style="margin-top:10px"><a class="link" href="gio-hang.html">Sửa giỏ hàng</a></p>';
        $("#cpBtn").onclick = function () { f.code.value = $("#code2").value.trim().toUpperCase(); store.set("ns_ma", f.code.value); draw(); };
        $("#bank").hidden = f.pay.value !== "Chuyển khoản";
      };
      f.addEventListener("change", draw);
      var PHONE = function (v) { return /^0[35789]\d{8}$/.test(v.replace(/[\s.]/g, "")) || "Số điện thoại gồm 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09"; };
      var rules = {
        name: function (v) { return v.trim().length >= 2 || "Nhập họ tên người nhận"; },
        phone: PHONE,
        email: function (v) { return !v || /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v) || "Email thiếu @ hoặc tên miền"; },
        province: function (v) { return !!v || "Chọn tỉnh / thành để tính phí giao"; },
        district: function (v) { return v.trim().length >= 3 || "Nhập quận / huyện, phường / xã"; },
        address: function (v) { return v.trim().length >= 4 || "Nhập số nhà, tên đường"; }
      };
      var check = function (n) { var r = rules[n](f[n].value), box = f[n].closest(".f"); box.classList.toggle("bad", r !== true); f[n].setAttribute("aria-invalid", r !== true); $("small.err", box).textContent = r === true ? "" : r; return r === true; };
      Object.keys(rules).forEach(function (n) { f[n].addEventListener("blur", function () { check(n); }); });
      f.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!Object.keys(rules).map(check).every(Boolean)) { var bad = $(".f.bad", f); bad.scrollIntoView({ block: "center" }); $("input,select", bad).focus(); return; }
        var c = calc(), now = new Date();
        var order = { ma: "NS" + String(now.getDate()).padStart(2, "0") + String(now.getMonth() + 1).padStart(2, "0") + Math.floor(1000 + Math.random() * 9000), luc: Date.now(), tong: c.total,
          ten: f.name.value.trim(), sdt: f.phone.value.trim(), diaChi: [f.address.value.trim(), f.district.value.trim(), f.province.value].join(", "),
          giao: f.ship.value === "fast" ? "Giao nhanh 1 – 2 ngày" : "Giao tiêu chuẩn 2 – 4 ngày", thanhToan: f.pay.value, ghiChu: f.note.value.trim(),
          hang: Cart.lines().map(function (l) { return { ma: l.p.ma, ten: l.p.ten, sl: l.qty, gia: l.unit }; }) };
        var orders = store.get("ns_don", []); orders.unshift(order); store.set("ns_don", orders.slice(0, 20));
        store.set(Cart.KEY, []); store.set("ns_ma", ""); UI.count();
        $("#coTitle").textContent = "Đặt hàng thành công";
        $("#steps").innerHTML = "<span>Giỏ hàng</span>›<span>Thông tin giao hàng</span>›<span class=\"on\">Hoàn tất</span>";
        view.innerHTML = '<div class="done card"><p class="label">Mã đơn</p><h2>' + order.ma + "</h2><p>Tiệm sẽ gọi số " + esc(order.sdt) + " trong giờ làm việc để xác nhận, rồi gửi mã vận đơn qua Zalo.</p>" +
          "<table><tr><td>Người nhận</td><td>" + esc(order.ten) + " · " + esc(order.sdt) + "</td></tr><tr><td>Địa chỉ</td><td>" + esc(order.diaChi) + "</td></tr>" +
          "<tr><td>Giao hàng</td><td>" + order.giao + "</td></tr>" + (order.ghiChu ? "<tr><td>Ghi chú</td><td>" + esc(order.ghiChu) + "</td></tr>" : "") +
          "<tr><td>Thanh toán</td><td>" + esc(order.thanhToan) + '</td></tr><tr><td>Tổng</td><td class="num"><b>' + money(order.tong) + "</b></td></tr></table>" +
          '<div class="btns"><a class="btn btn-main" href="index.html">Về trang chủ</a><a class="btn btn-line" href="tim-kiem.html">Mua tiếp</a></div></div>';
        scrollTo(0, 0);
      });
      draw();
    }
  };

  document.addEventListener("DOMContentLoaded", function () {
    UI.init();
    var pg = $("#page").getAttribute("data-page");
    if (Pages[pg]) Pages[pg]();
  });
})();
