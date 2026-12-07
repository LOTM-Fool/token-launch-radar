(function () {
  var D = window.RADAR;
  if (!D) { document.getElementById("rows").innerHTML = "<tr><td colspan=8>No data loaded.</td></tr>"; return; }
  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var tab = params.get("tab") === "live" ? "live" : "pre";
  var state = {
    q: params.get("q") || "", cat: params.get("cat") || "", chain: params.get("chain") || "",
    minTvl: parseInt(params.get("mintvl") || "0", 10) || 0,
    sort: params.get("sort") || "implied"
  };
  function money(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
  function short(n) { if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B"; if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M"; return money(n); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pct(v) { if (v == null) return "—"; var s = (v > 0 ? "+" : "") + v.toFixed(1) + "%"; return '<span class="' + (v >= 0 ? "up" : "down") + '">' + s + "</span>"; }

  $("asof").textContent = D.as_of;
  var totalImplied = D.rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
  $("stats").innerHTML =
    stat(short(totalImplied), "total implied value") + stat(D.board_size, "pre-token protocols") +
    stat(D.watchlist_size, "on the watchlist") + stat(D.live_size, "live tokens compared");
  function stat(v, l) { return '<div class="stat"><b>' + v + "</b><span>" + l + "</span></div>"; }

  function fillSelect(el, values) {
    values.forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = v; el.appendChild(o); });
  }
  fillSelect($("cat"), [...new Set(D.rows.map(function (r) { return r.category || "Uncategorised"; }))].sort());
  fillSelect($("chain"), [...new Set(D.rows.flatMap(function (r) { return r.chains; }).concat(D.live.flatMap(function (r) { return r.chains; })))].sort());
  $("q").value = state.q; $("cat").value = state.cat; $("chain").value = state.chain;
  $("mintvl").value = state.minTvl || ""; $("sort").value = state.sort;

  var watchSet = new Set(D.watchlist || []);
  function filtered() {
    var list = tab === "live" ? D.live.slice() : D.rows.slice();
    var q = state.q.trim().toLowerCase();
    list = list.filter(function (r) {
      if (q && (r.name + " " + r.slug).toLowerCase().indexOf(q) < 0) return false;
      if (state.cat && (r.category || "Uncategorised") !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.minTvl) return false;
      return true;
    });
    var key = state.sort;
    list.sort(function (a, b) {
      if (key === "tvl") return b.tvl_usd - a.tvl_usd;
      if (key === "growth") return (b.change_7d || 0) - (a.change_7d || 0);
      if (key === "age") return (b.age_days || 0) - (a.age_days || 0);
      if (tab === "live") return b.mcap_usd - a.mcap_usd;
      return b.implied_value_usd - a.implied_value_usd;
    });
    return list;
  }

  function render() {
    $("tab-pre").setAttribute("aria-pressed", tab === "pre" ? "true" : "false");
    $("tab-live").setAttribute("aria-pressed", tab === "live" ? "true" : "false");
    var list = filtered();
    $("count").textContent = list.length + " shown · " + (tab === "live" ? "live tokens, market cap as traded" : "pre-token, ranked by implied value");
    $("rows").innerHTML = list.map(function (r) {
      var val = tab === "live" ? money(r.mcap_usd) : money(r.implied_value_usd);
      var rank = tab === "live" ? "—" : r.rank;
      var star = watchSet.has(r.slug) ? ' <span class="tag" title="On the watchlist">WATCHLIST</span>' : "";
      return "<tr data-slug=\"" + esc(r.slug) + "\"><td class=\"rank\">" + rank + "</td><td class=\"name\"><b>" + esc(r.name) + "</b>" + star + "<small>" + esc(r.slug) + "</small></td>" +
        "<td><span class=\"tag\">" + esc(r.category || "Uncategorised") + "</span></td><td>" + esc(r.chains.slice(0, 2).join(", ")) + "</td>" +
        "<td class=\"num\">" + short(r.tvl_usd) + "</td><td class=\"num\">" + pct(r.change_7d) + "</td>" +
        "<td class=\"num\">" + (r.age_days == null ? "—" : r.age_days + "d") + "</td><td class=\"num\">" + val + "</td></tr>";
    }).join("");
    $("rows").querySelectorAll("tr").forEach(function (tr) {
      tr.addEventListener("click", function () { openDetail(tr.getAttribute("data-slug")); });
    });
  }

  function openDetail(slug) {
    var r = D.rows.find(function (x) { return x.slug === slug; });
    var box = $("detail");
    if (!r) { box.hidden = true; return; }
    var m = r.model;
    box.hidden = false;
    var wl = watchSet.has(r.slug) ? " · ON THE WATCHLIST" : "";
    box.innerHTML =
      "<p class=\"flag\">RECORDS NO TOKEN · RANK #" + r.rank + " · " + esc(r.category || "Uncategorised") + wl + "</p>" +
      "<h2>" + esc(r.name) + "</h2><p>" + esc(r.slug) + " · " + esc(r.chains.join(", ")) + " · listed " + esc(r.listed_at || "date unknown") + "</p>" +
      '<div class="grid">' +
      "<div><b>" + money(r.implied_value_usd) + "</b><span>implied value</span></div>" +
      "<div><b>" + short(r.tvl_usd) + "</b><span>TVL</span></div>" +
      "<div><b>" + m.peer_multiple + "×</b><span>peer multiple (" + esc(r.category || "Uncategorised") + ")</span></div>" +
      "<div><b>" + money(m.base_value_usd) + "</b><span>base = TVL × peer multiple</span></div>" +
      "<div><b>" + m.growth_mult + "×</b><span>growth multiplier (7d " + (r.change_7d == null ? "not reported" : r.change_7d + "%") + ")</span></div>" +
      "<div><b>" + m.maturity_mult + "×</b><span>maturity multiplier</span></div>" +
      "<div><b>" + (m.age_days == null ? "unknown" : m.age_days + " days") + "</b><span>age at snapshot</span></div>" +
      "<div><b>" + pct(r.change_7d) + "</b><span>TVL change, 7 days</span></div></div>" +
      "<h3>How to farm it</h3><ol>" + r.farm_steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ol>";
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  $("peers").innerHTML = D.peers.map(function (p) {
    return "<tr><td>" + esc(p.category) + "</td><td class=\"num\">" + p.peer_multiple + "×</td><td class=\"num\">" + p.peers + "</td><td>" + (p.fallback ? "Global median (fewer than 3 peers)" : "Category median") + "</td></tr>";
  }).join("");

  // Ranked board scope, in the page's own words: the board holds only
  // farmable launches, and the excluded list is reference, not a ranking.
  var excluded = D.excluded || [];
  $("board-note").textContent = "The ranked board holds " + D.board_size + " farmable pre-token protocols. A further " + excluded.length +
    " pre-token protocols in CEX, Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking or Restaked BTC are priced with the same formula but kept off the board — they are not farmable launches — and are listed separately under “Not ranked — not a farmable launch”.";
  $("excluded-count").textContent = excluded.length + " pre-token protocols, priced for reference only · not ranked · no farm plan";
  $("excluded-rows").innerHTML = excluded.map(function (r) {
    return "<tr data-slug=\"" + esc(r.slug) + "\"><td class=\"name\"><b>" + esc(r.name) + "</b><small>" + esc(r.slug) + "</small></td>" +
      "<td><span class=\"tag\">" + esc(r.category || "Uncategorised") + "</span></td><td>" + esc(r.chains.slice(0, 2).join(", ")) + "</td>" +
      "<td class=\"num\">" + short(r.tvl_usd) + "</td><td class=\"num\">" + pct(r.change_7d) + "</td>" +
      "<td class=\"num\">" + (r.age_days == null ? "—" : r.age_days + "d") + "</td><td class=\"num\">" + money(r.implied_value_usd) + "</td>" +
      "<td class=\"why\">" + esc(r.reason) + "</td></tr>";
  }).join("");
  $("excluded-rows").querySelectorAll("tr").forEach(function (tr) {
    tr.addEventListener("click", function () { openExcludedDetail(tr.getAttribute("data-slug")); });
  });

  function openExcludedDetail(slug) {
    var r = excluded.find(function (x) { return x.slug === slug; });
    var box = $("detail");
    if (!r) { box.hidden = true; return; }
    var m = r.model;
    box.hidden = false;
    box.innerHTML =
      "<p class=\"flag\">NOT RANKED — NOT A FARMABLE LAUNCH · " + esc(r.category || "Uncategorised") + "</p>" +
      "<h2>" + esc(r.name) + "</h2><p>" + esc(r.slug) + " · " + esc(r.chains.join(", ")) + " · listed " + esc(r.listed_at || "date unknown") + "</p>" +
      "<p class=\"why\">" + esc(r.reason) + " It is priced with the same peer-median formula as the ranked board, so the figure below is comparable — but it is reference only, and there is no farm plan for it.</p>" +
      '<div class="grid">' +
      "<div><b>" + money(r.implied_value_usd) + "</b><span>implied value (reference only)</span></div>" +
      "<div><b>" + short(r.tvl_usd) + "</b><span>TVL</span></div>" +
      "<div><b>" + m.peer_multiple + "×</b><span>peer multiple (" + esc(r.category || "Uncategorised") + ")</span></div>" +
      "<div><b>" + money(m.base_value_usd) + "</b><span>base = TVL × peer multiple</span></div>" +
      "<div><b>" + m.growth_mult + "×</b><span>growth multiplier (7d " + (r.change_7d == null ? "not reported" : r.change_7d + "%") + ")</span></div>" +
      "<div><b>" + m.maturity_mult + "×</b><span>maturity multiplier</span></div>" +
      "<div><b>" + (m.age_days == null ? "unknown" : m.age_days + " days") + "</b><span>age at snapshot</span></div>" +
      "<div><b>" + pct(r.change_7d) + "</b><span>TVL change, 7 days</span></div></div>";
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  ["q", "cat", "chain", "mintvl", "sort"].forEach(function (id) {
    $(id).addEventListener("input", function () {
      state.q = $("q").value; state.cat = $("cat").value; state.chain = $("chain").value;
      state.minTvl = parseInt($("mintvl").value || "0", 10) || 0; state.sort = $("sort").value;
      render();
    });
  });
  $("tab-pre").addEventListener("click", function () { tab = "pre"; render(); });
  $("tab-live").addEventListener("click", function () { tab = "live"; render(); });
  document.querySelectorAll("#board thead th").forEach(function (th, i) {
    th.addEventListener("click", function () {
      state.sort = ["implied", "implied", "implied", "implied", "tvl", "growth", "age", "implied"][i];
      $("sort").value = state.sort; render();
    });
  });
  render();
  var detailSlug = params.get("detail");
  if (detailSlug) openDetail(detailSlug);
})();
