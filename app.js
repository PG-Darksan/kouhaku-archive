/* ==========================================================================
   NHK紅白歌合戦アーカイブ — Application Logic
   Pure Vanilla JS · Zero Dependencies · GitHub Pages Ready
   ========================================================================== */

(function () {
  "use strict";

  const EDITIONS = Array.isArray(window.KOUHAKU_EDITIONS) ? window.KOUHAKU_EDITIONS : [];
  const VIDEOS = window.KOUHAKU_VIDEOS && typeof window.KOUHAKU_VIDEOS === "object" ? window.KOUHAKU_VIDEOS : {};

  // ---- State ----
  const state = {
    era: "all",           // all | reiwa | heisei | showa
    editionNum: 76,       // default to latest completed edition (2025, 第76回)
    filter: "all",        // all | red | white | special | video | debut
    view: "chrono",       // chrono | split
    inlineQuery: "",
    globalQuery: "",
    searchLimit: 80,
    activeInlineRowId: null,
    dockQueue: [],
    dockIndex: -1,
    dockMinimized: false,
  };

  // Precomputed indices
  const editionMap = new Map();
  const artistIndex = new Map(); // artistName -> [{ edition, year, wareki, perf }]
  let totalPerformances = 0;
  let totalWithVideo = 0;
  let redWins = 0;
  let whiteWins = 0;

  // ---- Utilities ----
  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normSearch(str) {
    return String(str || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString("ja-JP");
  }

  function getVideoInfo(perf) {
    if (!perf || !perf.v) return null;
    const rec = VIDEOS[perf.v];
    if (!rec || !rec[0]) return null;
    return {
      id: rec[0],
      channel: rec[1] || "YouTube",
      official: Boolean(rec[2]),
    };
  }

  function ytSearchUrl(artist, song) {
    const q = song ? `${artist} ${song}` : `${artist} 公式`;
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  }

  function ytWatchUrl(videoId) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  }

  function ytEmbedUrl(videoId, autoplay = true) {
    const ap = autoplay ? "1" : "0";
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=${ap}&rel=0&modestbranding=1`;
  }

  function ytThumbUrl(videoId) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
  }

  function teamLabel(t) {
    if (t === "r") return "紅組";
    if (t === "w") return "白組";
    return "特別企画";
  }

  function teamClass(t) {
    if (t === "r") return "team-red";
    if (t === "w") return "team-white";
    return "team-special";
  }

  function partLabel(p) {
    if (p === 1) return "前半";
    if (p === 2) return "後半";
    return "本編";
  }

  function eraOfYear(year) {
    if (year >= 2019) return "reiwa";
    if (year >= 1989) return "heisei";
    return "showa";
  }

  // ---- Indexing ----
  function buildIndices() {
    for (const ed of EDITIONS) {
      editionMap.set(ed.e, ed);
      if (!ed.ann) {
        if (ed.w === "r") redWins++;
        else if (ed.w === "w") whiteWins++;
      }
      for (const pf of ed.p) {
        totalPerformances++;
        if (getVideoInfo(pf)) totalWithVideo++;
        if (pf.a) {
          if (!artistIndex.has(pf.a)) artistIndex.set(pf.a, []);
          artistIndex.get(pf.a).push({
            edition: ed.e,
            year: ed.y,
            wareki: ed.wr,
            perf: pf,
          });
        }
      }
    }

    // Default to highest non-announced edition if available
    const latestDone = [...EDITIONS].reverse().find((e) => !e.ann);
    if (latestDone) state.editionNum = latestDone.e;
  }

  // ---- Theme Toggle ----
  function initTheme() {
    const btn = document.getElementById("theme-toggle-btn");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try {
        localStorage.setItem("kouhaku_theme", next);
      } catch (e) {}
      updateThemeIcon();
    });
    updateThemeIcon();
  }

  function updateThemeIcon() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const btn = document.getElementById("theme-toggle-btn");
    if (!btn) return;
    btn.innerHTML = isDark
      ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>`
      : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>`;
    btn.title = isDark ? "和紙ライトモードに切替" : "大晦日ダークモードに切替";
  }

  // ---- Visitor Counter (来客数カウンター) ----
  function getJstDateKey() {
    try {
      const fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tokyo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      return fmt.format(new Date()).replace(/-/g, "");
    } catch (e) {
      const d = new Date();
      return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    }
  }

  function renderOdometer(totalVal) {
    const odo = document.getElementById("vc-odometer");
    if (!odo) return;
    const digits = String(Math.max(0, Math.floor(Number(totalVal) || 0))).padStart(6, "0");
    let html = "";
    for (let i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 === 0) {
        html += `<span class="vc-sep">,</span>`;
      }
      html += `<span class="vc-digit">${escHtml(digits[i])}</span>`;
    }
    odo.innerHTML = html;
  }

  async function initVisitorCounter() {
    const NAMESPACE = "pg-darksan-kouhaku-archive";
    const dayKey = `day-${getJstDateKey()}`;
    const sessionFlagKey = `kouhaku_vc_counted_${dayKey}`;

    // Personal visit count in localStorage
    let selfVisits = 1;
    let alreadyCountedSession = false;
    try {
      alreadyCountedSession = sessionStorage.getItem(sessionFlagKey) === "1";
      const prev = parseInt(localStorage.getItem("kouhaku_self_visits") || "0", 10) || 0;
      selfVisits = alreadyCountedSession ? Math.max(1, prev) : prev + 1;
      localStorage.setItem("kouhaku_self_visits", String(selfVisits));
      sessionStorage.setItem(sessionFlagKey, "1");
    } catch (e) {}

    const selfEl = document.getElementById("vc-self-val");
    if (selfEl) selfEl.textContent = `${formatNumber(selfVisits)} 回`;

    const action = alreadyCountedSession ? "get" : "hit";
    const totalUrl = `https://abacus.jasoncameron.dev/${action}/${NAMESPACE}/total`;
    const todayUrl = `https://abacus.jasoncameron.dev/${action}/${NAMESPACE}/${dayKey}`;

    const headerVal = document.getElementById("header-counter-value");
    const heroVal = document.getElementById("hero-counter-value");
    const heroToday = document.getElementById("hero-counter-today");
    const vcToday = document.getElementById("vc-today-val");
    const dot = document.getElementById("vc-status-dot");
    const statusText = document.getElementById("vc-status-text");

    try {
      const fetchJson = async (url, fallbackHitUrl) => {
        const res = await fetch(url, { mode: "cors", cache: "no-store" });
        if (res.status === 404 && fallbackHitUrl) {
          const res2 = await fetch(fallbackHitUrl, { mode: "cors", cache: "no-store" });
          if (!res2.ok) throw new Error(`HTTP ${res2.status}`);
          return res2.json();
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      };

      const [totalData, todayData] = await Promise.all([
        fetchJson(totalUrl, `https://abacus.jasoncameron.dev/hit/${NAMESPACE}/total`),
        fetchJson(todayUrl, `https://abacus.jasoncameron.dev/hit/${NAMESPACE}/${dayKey}`),
      ]);

      const totalNum = Number(totalData.value) || selfVisits;
      const todayNum = Number(todayData.value) || 1;

      if (headerVal) headerVal.textContent = formatNumber(totalNum);
      if (heroVal) heroVal.textContent = `${formatNumber(totalNum)} 名`;
      if (heroToday) heroToday.textContent = `本日: ${formatNumber(todayNum)} 名`;
      if (vcToday) vcToday.textContent = `${formatNumber(todayNum)} 名`;
      renderOdometer(totalNum);

      if (dot) dot.classList.add("is-live");
      if (statusText) statusText.textContent = "オンライン計測中";
    } catch (err) {
      // Graceful fallback if offline or blocked by privacy extension
      if (headerVal) headerVal.textContent = formatNumber(selfVisits);
      if (heroVal) heroVal.textContent = `${formatNumber(selfVisits)} 回`;
      if (heroToday) heroToday.textContent = "ローカル計測モード";
      if (vcToday) vcToday.textContent = "--";
      renderOdometer(selfVisits);

      if (dot) dot.classList.add("is-local");
      if (statusText) statusText.textContent = "ローカル計測（オフライン）";
    }
  }

  // ---- Hero Stats & Records ----
  function renderGlobalStatsAndRecords() {
    const elEd = document.getElementById("stat-editions");
    const elPerf = document.getElementById("stat-performances");
    const elArt = document.getElementById("stat-artists");
    const elVid = document.getElementById("stat-videos");
    const elVidSub = document.getElementById("stat-videos-sub");

    if (elEd) elEd.textContent = `${EDITIONS.length}回`;
    if (elPerf) elPerf.textContent = `${formatNumber(totalPerformances)}組`;
    if (elArt) elArt.textContent = `延べ出場・特別企画 / ${formatNumber(artistIndex.size)}アーティスト`;
    if (elVid) elVid.textContent = `${formatNumber(totalWithVideo)}曲`;
    if (elVidSub) {
      const pct = totalPerformances ? Math.round((totalWithVideo / totalPerformances) * 100) : 0;
      elVidSub.textContent = `検証済み埋め込み動画（全体の約${pct}%）`;
    }

    // Tally bar
    const totalDecided = redWins + whiteWins || 1;
    const redPct = ((redWins / totalDecided) * 100).toFixed(1);
    const whitePct = ((whiteWins / totalDecided) * 100).toFixed(1);
    const elRed = document.getElementById("tally-red-wins");
    const elWhite = document.getElementById("tally-white-wins");
    const barRed = document.getElementById("tally-bar-red");
    const barWhite = document.getElementById("tally-bar-white");
    if (elRed) elRed.textContent = String(redWins);
    if (elWhite) elWhite.textContent = String(whiteWins);
    if (barRed) barRed.style.width = `${redPct}%`;
    if (barWhite) barWhite.style.width = `${whitePct}%`;

    // Top 15 Artists (count distinct editions excluding generic multi-singer choirs like 紅白出演者有志)
    const artistCounts = [];
    for (const [artist, rows] of artistIndex.entries()) {
      if (artist.includes("有志") || artist.includes("全員") || artist.includes("、")) continue;
      const nonSpecial = rows.filter((r) => r.perf.t === "r" || r.perf.t === "w");
      const uniqueEds = new Set(nonSpecial.map((r) => r.edition));
      if (uniqueEds.size < 2) continue;
      const years = nonSpecial.map((r) => r.year);
      const minY = Math.min(...years);
      const maxY = Math.max(...years);
      const mainTeam = nonSpecial[0] ? nonSpecial[0].perf.t : "s";
      artistCounts.push({ artist, count: uniqueEds.size, minY, maxY, mainTeam });
    }
    artistCounts.sort((a, b) => b.count - a.count || b.maxY - a.maxY);

    const topArtistsEl = document.getElementById("top-artists-list");
    if (topArtistsEl) {
      topArtistsEl.innerHTML = artistCounts
        .slice(0, 15)
        .map(
          (item, i) => `
          <li class="rank-item">
            <span class="rank-num">${i + 1}</span>
            <div class="rank-main">
              <button type="button" class="rank-name-btn" data-open-artist="${escHtml(item.artist)}">${escHtml(item.artist)}</button>
              <span class="rank-sub">${teamLabel(item.mainTeam)} · ${item.minY}年〜${item.maxY}年</span>
            </div>
            <span class="rank-count tabular">${item.count}回</span>
          </li>`
        )
        .join("");
    }

    // Top 15 Most-Sung Songs (normalized base song + artist)
    const songFreq = new Map();
    for (const ed of EDITIONS) {
      if (ed.ann) continue;
      for (const pf of ed.p) {
        if (!pf.s || pf.t === "s") continue;
        // Clean trailing broadcast variant suffix for grouping
        const baseSong = pf.s
          .replace(/[〜~～\-‐–—]\s*[^〜~～\-‐–—]*(?:紅白|スペシャル|メドレー|バージョン|ver\.?|20\d\d|19\d\d|第\d+回)[^〜~～\-‐–—]*[〜~～\-‐–—]?\s*$/i, "")
          .replace(/\s*[(\[（【][^)\]）】]*(?:紅白|スペシャル|バージョン|ver\.?|20\d\d)[^)\]）】]*[)\]）】]\s*$/i, "")
          .trim();
        if (!baseSong || /メドレー|スペシャル|medley/i.test(baseSong)) continue;
        const key = `${pf.a}|||${baseSong}`;
        if (!songFreq.has(key)) {
          songFreq.set(key, { artist: pf.a, song: baseSong, count: 0, videoKey: pf.v || "", lastYear: ed.y });
        }
        const entry = songFreq.get(key);
        entry.count++;
        if (!entry.videoKey && pf.v) entry.videoKey = pf.v;
        if (ed.y > entry.lastYear) entry.lastYear = ed.y;
      }
    }
    const topSongs = [...songFreq.values()].sort((a, b) => b.count - a.count || b.lastYear - a.lastYear);
    const topSongsEl = document.getElementById("top-songs-list");
    if (topSongsEl) {
      topSongsEl.innerHTML = topSongs
        .slice(0, 15)
        .map(
          (item, i) => `
          <li class="rank-item">
            <span class="rank-num">${i + 1}</span>
            <div class="rank-main">
              <button type="button" class="rank-name-btn" data-quick-play-song="${escHtml(item.song)}" data-quick-play-artist="${escHtml(item.artist)}" data-quick-play-vkey="${escHtml(item.videoKey)}">${escHtml(item.song)}</button>
              <span class="rank-sub">${escHtml(item.artist)}（最新 ${item.lastYear}年）</span>
            </div>
            <span class="rank-count tabular">${item.count}回</span>
          </li>`
        )
        .join("");
    }
  }

  // ---- Year Navigation & Timeline ----
  function getFilteredEditions() {
    const list = [...EDITIONS].reverse(); // newest first: 2026 -> 1951
    if (state.era === "all") return list;
    return list.filter((e) => eraOfYear(e.y) === state.era);
  }

  function renderYearControls() {
    // Era tabs
    document.querySelectorAll(".era-tab").forEach((btn) => {
      const active = btn.dataset.era === state.era;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    // Dropdown (always contains all 77 editions, newest first)
    const select = document.getElementById("year-select");
    if (select) {
      if (select.options.length === 0) {
        const reversed = [...EDITIONS].reverse();
        select.innerHTML = reversed
          .map((e) => {
            const tag = e.ann ? " [予定]" : "";
            return `<option value="${e.e}">${e.y}年（${e.wr}）第${e.e}回${tag}</option>`;
          })
          .join("");
      }
      select.value = String(state.editionNum);
    }

    // Prev / Next buttons
    const prevBtn = document.getElementById("prev-year-btn");
    const nextBtn = document.getElementById("next-year-btn");
    if (prevBtn) {
      const prevEd = editionMap.get(state.editionNum - 1);
      prevBtn.disabled = !prevEd;
      prevBtn.textContent = prevEd ? `← 第${prevEd.e}回 (${prevEd.y})` : "← 前の回";
    }
    if (nextBtn) {
      const nextEd = editionMap.get(state.editionNum + 1);
      nextBtn.disabled = !nextEd;
      nextBtn.textContent = nextEd ? `第${nextEd.e}回 (${nextEd.y}) →` : "次の回 →";
    }

    // Horizontal Year Strip
    const strip = document.getElementById("year-strip");
    if (!strip) return;
    const filtered = getFilteredEditions();
    strip.innerHTML = filtered
      .map((e) => {
        const isActive = e.e === state.editionNum;
        const dotClass = e.ann ? "win-dot-upcoming" : e.w === "r" ? "win-dot-red" : "win-dot-white";
        const winTitle = e.ann ? "2026年放送予定" : e.w === "r" ? "紅組優勝" : "白組優勝";
        return `
          <button
            type="button"
            class="year-chip${isActive ? " is-active" : ""}"
            data-edition="${e.e}"
            role="option"
            aria-selected="${isActive}"
            title="${e.y}年（${e.wr}）第${e.e}回 · ${winTitle}"
          >
            <span class="year-chip-yr">${e.y}</span>
            <span class="year-chip-ed">
              <span class="win-dot ${dotClass}" aria-hidden="true"></span>
              <span>第${e.e}回</span>
            </span>
          </button>`;
      })
      .join("");

    // Scroll active chip into horizontal view smoothly (without jerking page vertically)
    const activeChip = strip.querySelector(".year-chip.is-active");
    if (activeChip) {
      const targetLeft = activeChip.offsetLeft - strip.clientWidth / 2 + activeChip.clientWidth / 2;
      strip.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
    }
  }

  // ---- Performance Row HTML Builder ----
  function renderPerfRowHtml(pf, rowId, ed, opts = {}) {
    const vid = getVideoInfo(pf);
    const isPlaying = state.activeInlineRowId === rowId;
    const isSplit = Boolean(opts.splitMode);
    const showYearBadge = Boolean(opts.showYearBadge);

    const appBadgeHtml = pf.c
      ? `<span class="app-badge${pf.d ? " is-debut" : ""}">${pf.d ? "初出場" : `${escHtml(pf.c)}回目`}</span>`
      : "";
    const roleBadgeHtml = pf.r ? `<span class="role-badge">${escHtml(pf.r)}</span>` : "";
    const yearBadgeHtml = showYearBadge
      ? `<button type="button" class="year-ref-badge" data-jump-edition="${ed.e}">${ed.y}年 · 第${ed.e}回</button>`
      : "";

    let actionHtml = "";
    if (vid) {
      const badgeText = vid.official ? "公式・試聴可" : "YouTube試聴";
      actionHtml = `
        <button
          type="button"
          class="yt-thumb-btn${isPlaying ? " is-active" : ""}"
          data-play-inline="${escHtml(rowId)}"
          data-vid="${escHtml(vid.id)}"
          data-artist="${escHtml(pf.a)}"
          data-song="${escHtml(pf.s)}"
          data-channel="${escHtml(vid.channel)}"
          data-official="${vid.official ? "1" : "0"}"
          data-ed="${ed.e}"
          data-year="${ed.y}"
          aria-expanded="${isPlaying}"
        >
          <span class="yt-thumb-box">
            <img class="yt-thumb-img" src="${ytThumbUrl(vid.id)}" alt="" width="68" height="38" loading="lazy" decoding="async" />
            <span class="yt-thumb-play" aria-hidden="true">${isPlaying ? "■" : "▶"}</span>
          </span>
          <span class="yt-btn-labels">
            <span class="yt-btn-main">${isPlaying ? "閉じる" : "ここで聴く"}</span>
            <span class="yt-btn-sub">${badgeText}</span>
          </span>
        </button>`;
    } else if (pf.s) {
      actionHtml = `
        <a
          class="yt-search-link"
          href="${ytSearchUrl(pf.a, pf.s)}"
          target="_blank"
          rel="noopener noreferrer"
          title="YouTubeで「${escHtml(pf.a)} ${escHtml(pf.s)}」を検索"
        >
          <span aria-hidden="true">🔍</span>
          <span>YouTubeで探す ↗</span>
        </a>`;
    } else {
      actionHtml = `
        <a
          class="yt-search-link"
          href="${ytSearchUrl(pf.a, "")}"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>公式動画を探す ↗</span>
        </a>`;
    }

    const songHtml = pf.s
      ? `<div class="perf-song">${escHtml(pf.s)}</div>`
      : `<div class="perf-song-tbd">曲目未発表（放送前に更新予定）</div>`;

    const inlineDrawerHtml =
      isPlaying && vid
        ? `
      <div class="inline-player-drawer" id="drawer-${escHtml(rowId)}">
        <div class="inline-player-grid">
          <div class="video-frame-16x9">
            <iframe
              src="${ytEmbedUrl(vid.id, true)}"
              title="${escHtml(pf.a)} - ${escHtml(pf.s)} (YouTube)"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerpolicy="strict-origin-when-cross-origin"
              allowfullscreen
            ></iframe>
          </div>
          <div class="inline-player-side">
            <div class="inline-video-meta">
              <div><span class="inline-video-ch">${escHtml(vid.channel)}</span>${vid.official ? ' <span class="role-badge">公式 / Topic</span>' : ""}</div>
              <div>第${ed.e}回（${ed.y}年） · ${teamLabel(pf.t)} · ${escHtml(pf.a)}「${escHtml(pf.s)}」</div>
            </div>
            <div class="inline-player-btns">
              <button
                type="button"
                class="btn-soft"
                data-dock-single="${escHtml(vid.id)}"
                data-artist="${escHtml(pf.a)}"
                data-song="${escHtml(pf.s)}"
                data-ed="${ed.e}"
                data-year="${ed.y}"
              >ミニプレーヤーに固定</button>
              <a class="btn-soft" href="${ytWatchUrl(vid.id)}" target="_blank" rel="noopener noreferrer">YouTubeで直接開く ↗</a>
              <button type="button" class="btn-soft" data-close-inline>プレーヤーを閉じる</button>
            </div>
            <p class="embed-help-note">
              ※ 一部の楽曲は権利者設定や地域制限により埋め込み再生できない場合があります。再生できない場合は「YouTubeで直接開く」からお楽しみください。
            </p>
          </div>
        </div>
      </div>`
        : "";

    if (isSplit) {
      return `
        <div class="perf-row${isPlaying ? " is-playing" : ""}" id="${escHtml(rowId)}">
          <div class="perf-row-main">
            <div class="perf-order tabular">${escHtml(pf.o || "-")}</div>
            <div class="perf-info">
              <div class="perf-artist-line">
                <button type="button" class="artist-link-btn" data-open-artist="${escHtml(pf.a)}">${escHtml(pf.a)}</button>
                ${appBadgeHtml}
                ${roleBadgeHtml}
              </div>
              ${songHtml}
            </div>
            <div class="perf-actions">${actionHtml}</div>
          </div>
          ${inlineDrawerHtml}
        </div>`;
    }

    return `
      <div class="perf-row${isPlaying ? " is-playing" : ""}" id="${escHtml(rowId)}">
        <div class="perf-row-main">
          <div class="perf-order tabular">${escHtml(pf.o || "-")}</div>
          <div><span class="team-badge ${teamClass(pf.t)}">${teamLabel(pf.t)}</span></div>
          <div class="perf-info">
            <div class="perf-artist-line">
              ${yearBadgeHtml}
              <button type="button" class="artist-link-btn" data-open-artist="${escHtml(pf.a)}">${escHtml(pf.a)}</button>
              ${appBadgeHtml}
              ${roleBadgeHtml}
            </div>
            ${songHtml}
          </div>
          <div class="perf-actions">${actionHtml}</div>
        </div>
        ${inlineDrawerHtml}
      </div>`;
  }

  // ---- Selected Edition Stage Renderer ----
  function renderSelectedEdition() {
    const ed = editionMap.get(state.editionNum);
    if (!ed) return;

    const yearCodeEl = document.getElementById("stage-year-code");
    const warekiEl = document.getElementById("stage-wareki");
    const headingEl = document.getElementById("stage-heading");
    const themeEl = document.getElementById("stage-theme");
    const winnerEl = document.getElementById("stage-winner-crest");
    const metaGrid = document.getElementById("stage-meta-grid");
    const playlistBtn = document.getElementById("play-year-playlist-btn");

    if (yearCodeEl) yearCodeEl.textContent = `${ed.y}年`;
    if (warekiEl) warekiEl.textContent = ed.wr;
    if (headingEl) headingEl.textContent = `第${ed.e}回 NHK紅白歌合戦`;

    if (themeEl) {
      if (ed.th) {
        themeEl.hidden = false;
        themeEl.textContent = `テーマ「${ed.th}」`;
      } else {
        themeEl.hidden = true;
      }
    }

    if (winnerEl) {
      winnerEl.className = "winner-crest";
      if (ed.ann) {
        winnerEl.classList.add("is-upcoming");
        winnerEl.textContent = "放送予定・出場歌手発表済み";
      } else if (ed.w === "r") {
        winnerEl.classList.add("is-red");
        winnerEl.textContent = "🏆 紅組 優勝";
      } else if (ed.w === "w") {
        winnerEl.classList.add("is-white");
        winnerEl.textContent = "🏆 白組 優勝";
      } else {
        winnerEl.classList.add("is-upcoming");
        winnerEl.textContent = "記録なし";
      }
    }

    // Count videos in this edition
    const videoItems = ed.p.filter((pf) => getVideoInfo(pf));
    const debutCount = ed.p.filter((pf) => pf.d).length;

    if (playlistBtn) {
      playlistBtn.disabled = videoItems.length === 0;
      playlistBtn.innerHTML =
        videoItems.length > 0
          ? `<span aria-hidden="true">▶</span><span>この年を連続再生（${videoItems.length}曲）</span>`
          : `<span>YouTube動画なし</span>`;
    }

    // Meta Grid
    const metaCells = [
      { k: "放送日", v: ed.dt || `${ed.y}年12月31日` },
      { k: "会場", v: ed.vn || "NHKホール" },
    ];
    if (ed.h) {
      if (ed.h.a) {
        metaCells.push({ k: "司会", v: ed.h.a });
      } else {
        const parts = [];
        if (ed.h.r) parts.push(`紅：${ed.h.r}`);
        if (ed.h.w) parts.push(`白：${ed.h.w}`);
        if (ed.h.g) parts.push(`総合：${ed.h.g}`);
        if (parts.length) metaCells.push({ k: "司会", v: parts.join(" ／ ") });
      }
    }
    if (ed.rt) metaCells.push({ k: "視聴率（関東）", v: ed.rt });
    metaCells.push({
      k: "収録データ",
      v: `全${ed.p.length}枠（初出場 ${debutCount}組 · YouTube試聴 ${videoItems.length}曲）`,
    });

    if (metaGrid) {
      metaGrid.innerHTML = metaCells
        .map(
          (m) => `
          <div class="meta-item">
            <span class="meta-key">${escHtml(m.k)}</span>
            <span class="meta-val">${escHtml(m.v)}</span>
          </div>`
        )
        .join("");
    }

    // Toolbar active states
    document.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.filter === state.filter);
    });
    document.querySelectorAll(".view-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.view === state.view);
    });

    // Filter performances
    const q = normSearch(state.inlineQuery);
    const filtered = ed.p.filter((pf) => {
      if (state.filter === "red" && pf.t !== "r") return false;
      if (state.filter === "white" && pf.t !== "w") return false;
      if (state.filter === "special" && pf.t !== "s") return false;
      if (state.filter === "video" && !getVideoInfo(pf)) return false;
      if (state.filter === "debut" && !pf.d) return false;
      if (q) {
        const hay = normSearch(`${pf.a} ${pf.s} ${pf.o}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const bodyEl = document.getElementById("stage-body");
    if (!bodyEl) return;

    const noticeHtml = ed.ann
      ? `<p class="announced-notice"><strong>第${ed.e}回（${ed.y}年12月31日放送予定）</strong>は出場歌手が発表されています。曲目・曲順は公式発表前のため歌手一覧を表示しています。</p>`
      : "";

    if (filtered.length === 0) {
      bodyEl.innerHTML = `${noticeHtml}<div class="empty-state">条件に一致する歌手・楽曲が見つかりませんでした。絞り込み条件を解除してみてください。</div>`;
      return;
    }

    if (state.view === "split") {
      const reds = filtered.filter((pf) => pf.t === "r");
      const whites = filtered.filter((pf) => pf.t === "w");
      const specials = filtered.filter((pf) => pf.t === "s");

      const redHtml = reds.length
        ? reds.map((pf, idx) => renderPerfRowHtml(pf, `st-${ed.e}-r-${idx}`, ed, { splitMode: true })).join("")
        : `<div class="empty-state">該当なし</div>`;
      const whiteHtml = whites.length
        ? whites.map((pf, idx) => renderPerfRowHtml(pf, `st-${ed.e}-w-${idx}`, ed, { splitMode: true })).join("")
        : `<div class="empty-state">該当なし</div>`;

      const specialHtml = specials.length
        ? `
          <div class="split-special-wrap part-block">
            <h3 class="part-heading">特別企画・オープニング <span class="part-count">${specials.length}枠</span></h3>
            <div class="perf-list">
              ${specials.map((pf, idx) => renderPerfRowHtml(pf, `st-${ed.e}-s-${idx}`, ed)).join("")}
            </div>
          </div>`
        : "";

      bodyEl.innerHTML = `
        ${noticeHtml}
        <div class="split-grid">
          <div class="split-col split-col-red">
            <div class="split-col-head"><span>紅組</span><span class="tabular">${reds.length}組</span></div>
            <div class="split-col-body">${redHtml}</div>
          </div>
          <div class="split-col split-col-white">
            <div class="split-col-head"><span>白組</span><span class="tabular">${whites.length}組</span></div>
            <div class="split-col-body">${whiteHtml}</div>
          </div>
        </div>
        ${specialHtml}`;
      return;
    }

    // Chronological view grouped by 前半 / 後半 (or 本編)
    const hasTwoParts = filtered.some((pf) => pf.p === 1) && filtered.some((pf) => pf.p === 2);
    if (hasTwoParts) {
      const part1 = filtered.filter((pf) => pf.p !== 2);
      const part2 = filtered.filter((pf) => pf.p === 2);
      bodyEl.innerHTML = `
        ${noticeHtml}
        <div class="part-block">
          <h3 class="part-heading">前半 <span class="part-count">${part1.length}曲</span></h3>
          <div class="perf-list">
            ${part1.map((pf, idx) => renderPerfRowHtml(pf, `st-${ed.e}-p1-${idx}`, ed)).join("")}
          </div>
        </div>
        <div class="part-block">
          <h3 class="part-heading">後半 <span class="part-count">${part2.length}曲</span></h3>
          <div class="perf-list">
            ${part2.map((pf, idx) => renderPerfRowHtml(pf, `st-${ed.e}-p2-${idx}`, ed)).join("")}
          </div>
        </div>`;
    } else {
      const title = ed.ann ? "出場歌手一覧" : partLabel(filtered[0].p);
      bodyEl.innerHTML = `
        ${noticeHtml}
        <div class="part-block">
          <h3 class="part-heading">${title} <span class="part-count">${filtered.length}件</span></h3>
          <div class="perf-list">
            ${filtered.map((pf, idx) => renderPerfRowHtml(pf, `st-${ed.e}-all-${idx}`, ed)).join("")}
          </div>
        </div>`;
    }
  }

  // ---- Cross-Year Global Search ----
  function renderGlobalSearch() {
    const sec = document.getElementById("search-results-section");
    const titleEl = document.getElementById("search-results-title");
    const metaEl = document.getElementById("search-results-meta");
    const listEl = document.getElementById("search-results-list");
    const clearBtn = document.getElementById("global-search-clear");

    const raw = state.globalQuery.trim();
    if (clearBtn) clearBtn.hidden = raw.length === 0;

    if (!raw) {
      if (sec) sec.hidden = true;
      return;
    }

    const q = normSearch(raw);
    const terms = q.split(" ").filter(Boolean);
    const matches = [];

    for (let i = EDITIONS.length - 1; i >= 0; i--) {
      const ed = EDITIONS[i];
      const edStr = normSearch(`${ed.y}年 第${ed.e}回 ${ed.wr} ${ed.th || ""}`);
      for (let j = 0; j < ed.p.length; j++) {
        const pf = ed.p[j];
        const hay = `${edStr} ${normSearch(pf.a)} ${normSearch(pf.s)}`;
        if (terms.every((t) => hay.includes(t))) {
          matches.push({ ed, pf, key: `sr-${ed.e}-${j}` });
        }
      }
    }

    if (sec) sec.hidden = false;
    if (titleEl) titleEl.textContent = `「${raw}」の全年代検索結果`;
    const withVidCount = matches.filter((m) => getVideoInfo(m.pf)).length;
    if (metaEl) {
      metaEl.textContent = `${formatNumber(matches.length)}件ヒット（うちYouTube埋め込み試聴対応 ${formatNumber(withVidCount)}曲）`;
    }

    if (!listEl) return;
    if (matches.length === 0) {
      listEl.innerHTML = `<div class="empty-state">「${escHtml(raw)}」に一致する出場歌手・楽曲が見つかりませんでした。表記（ひらがな・カタカナ・英語など）を変えてお試しください。</div>`;
      return;
    }

    const slice = matches.slice(0, state.searchLimit);
    let html = slice.map((m) => renderPerfRowHtml(m.pf, m.key, m.ed, { showYearBadge: true })).join("");
    if (matches.length > slice.length) {
      html += `
        <div style="text-align:center; padding-top: 12px;">
          <button type="button" class="btn-soft" id="load-more-search-btn">
            さらに表示する（残り ${formatNumber(matches.length - slice.length)}件）
          </button>
        </div>`;
    }
    listEl.innerHTML = html;
  }

  // ---- Floating Dock Player ----
  function openDockQueue(items, startIndex = 0) {
    if (!items || !items.length) return;
    // Close any active inline player so 2 YouTube videos never play simultaneously
    if (state.activeInlineRowId) {
      state.activeInlineRowId = null;
      rerenderActiveViews();
    }
    state.dockQueue = items;
    state.dockIndex = Math.max(0, Math.min(startIndex, items.length - 1));
    state.dockMinimized = false;
    renderDockPlayer();
  }

  function renderDockPlayer() {
    const dock = document.getElementById("player-dock");
    const songEl = document.getElementById("dock-song-title");
    const artEl = document.getElementById("dock-artist-meta");
    const vidWrap = document.getElementById("dock-video-wrap");
    const prevBtn = document.getElementById("dock-prev-btn");
    const nextBtn = document.getElementById("dock-next-btn");
    const posEl = document.getElementById("dock-pos-label");
    const extLink = document.getElementById("dock-ext-link");
    const minBtn = document.getElementById("dock-minimize-btn");

    if (!dock) return;
    if (state.dockIndex < 0 || !state.dockQueue[state.dockIndex]) {
      dock.hidden = true;
      if (vidWrap) vidWrap.innerHTML = "";
      return;
    }

    const cur = state.dockQueue[state.dockIndex];
    dock.hidden = false;
    dock.classList.toggle("is-minimized", state.dockMinimized);
    if (minBtn) minBtn.textContent = state.dockMinimized ? "+" : "−";

    if (songEl) songEl.textContent = cur.song || "再生中";
    if (artEl) artEl.textContent = `${cur.artist}${cur.year ? ` · ${cur.year}年（第${cur.edition}回）` : ""}`;
    if (posEl) posEl.textContent = `${state.dockIndex + 1} / ${state.dockQueue.length}`;
    if (prevBtn) prevBtn.disabled = state.dockIndex <= 0;
    if (nextBtn) nextBtn.disabled = state.dockIndex >= state.dockQueue.length - 1;
    if (extLink) extLink.href = ytWatchUrl(cur.videoId);

    if (vidWrap && vidWrap.dataset.loadedVid !== cur.videoId) {
      vidWrap.dataset.loadedVid = cur.videoId;
      vidWrap.innerHTML = `
        <iframe
          src="${ytEmbedUrl(cur.videoId, true)}"
          title="${escHtml(cur.artist)} - ${escHtml(cur.song)}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerpolicy="strict-origin-when-cross-origin"
          allowfullscreen
        ></iframe>`;
    }
  }

  function closeDockPlayer() {
    state.dockQueue = [];
    state.dockIndex = -1;
    const vidWrap = document.getElementById("dock-video-wrap");
    if (vidWrap) {
      vidWrap.innerHTML = "";
      delete vidWrap.dataset.loadedVid;
    }
    renderDockPlayer();
  }

  // ---- Artist History Drawer ----
  function openArtistDrawer(artistName) {
    const rows = artistIndex.get(artistName);
    if (!rows || !rows.length) return;

    const backdrop = document.getElementById("artist-drawer-backdrop");
    const nameEl = document.getElementById("drawer-artist-name");
    const sumEl = document.getElementById("drawer-artist-summary");
    const bodyEl = document.getElementById("drawer-body");
    if (!backdrop || !bodyEl) return;

    const sorted = [...rows].sort((a, b) => b.edition - a.edition);
    const minY = Math.min(...sorted.map((r) => r.year));
    const maxY = Math.max(...sorted.map((r) => r.year));
    const distinctEds = new Set(sorted.map((r) => r.edition)).size;

    if (nameEl) nameEl.textContent = artistName;
    if (sumEl) {
      sumEl.textContent = `収録出場 ${distinctEds}回（${minY}年〜${maxY}年） · 全${sorted.length}歌唱記録`;
    }

    bodyEl.innerHTML = sorted
      .map((item) => {
        const pf = item.perf;
        const vid = getVideoInfo(pf);
        const playBtn = vid
          ? `<button
              type="button"
              class="btn-soft"
              data-dock-single="${escHtml(vid.id)}"
              data-artist="${escHtml(pf.a)}"
              data-song="${escHtml(pf.s)}"
              data-ed="${item.edition}"
              data-year="${item.year}"
            >▶ YouTubeで聴く</button>`
          : pf.s
            ? `<a class="btn-soft" href="${ytSearchUrl(pf.a, pf.s)}" target="_blank" rel="noopener noreferrer">🔍 YouTubeで探す ↗</a>`
            : "";

        return `
          <div class="drawer-item">
            <div class="drawer-item-top">
              <div class="drawer-item-meta">
                <span class="team-badge ${teamClass(pf.t)}">${teamLabel(pf.t)}</span>
                <strong class="tabular">${item.year}年（${escHtml(item.wareki)}）第${item.edition}回</strong>
                ${pf.c ? `<span class="app-badge${pf.d ? " is-debut" : ""}">${pf.d ? "初出場" : `${escHtml(pf.c)}回目`}</span>` : ""}
                ${pf.r ? `<span class="role-badge">${escHtml(pf.r)}</span>` : ""}
              </div>
            </div>
            <div class="drawer-item-song">${pf.s ? escHtml(pf.s) : "（曲目未発表）"}</div>
            <div class="drawer-item-actions">
              ${playBtn}
              <button type="button" class="btn-soft" data-jump-edition="${item.edition}">この年の一覧を見る →</button>
            </div>
          </div>`;
      })
      .join("");

    backdrop.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeArtistDrawer() {
    const backdrop = document.getElementById("artist-drawer-backdrop");
    if (backdrop) backdrop.hidden = true;
    document.body.style.overflow = "";
  }

  // ---- Navigation & URL Hash Sync ----
  function selectEdition(edNum, scrollToStage = false) {
    const num = Number(edNum);
    if (!editionMap.has(num)) return;
    state.editionNum = num;
    state.activeInlineRowId = null;
    state.inlineQuery = "";
    const inlineInput = document.getElementById("stage-inline-filter");
    if (inlineInput) inlineInput.value = "";

    // Ensure era tab includes this edition
    const ed = editionMap.get(num);
    if (state.era !== "all" && eraOfYear(ed.y) !== state.era) {
      state.era = "all";
    }

    renderYearControls();
    renderSelectedEdition();

    try {
      history.replaceState(null, "", `#ed=${num}`);
    } catch (e) {}

    if (scrollToStage) {
      const stage = document.getElementById("edition-stage");
      if (stage) stage.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function rerenderActiveViews() {
    renderSelectedEdition();
    if (state.globalQuery.trim()) {
      renderGlobalSearch();
    }
  }

  function applyHashFromUrl() {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    const params = new URLSearchParams(hash);
    if (params.has("ed")) {
      const edNum = parseInt(params.get("ed"), 10);
      if (editionMap.has(edNum)) state.editionNum = edNum;
    } else if (params.has("year")) {
      const yr = parseInt(params.get("year"), 10);
      const found = [...EDITIONS].reverse().find((e) => e.y === yr);
      if (found) state.editionNum = found.e;
    }
    if (params.has("q")) {
      const q = params.get("q") || "";
      state.globalQuery = q;
      const inp = document.getElementById("global-search-input");
      if (inp) inp.value = q;
    }
  }

  // ---- Event Delegation & Listeners ----
  function bindEvents() {
    // Era tabs
    document.querySelectorAll(".era-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.era = btn.dataset.era;
        const filtered = getFilteredEditions();
        if (filtered.length && !filtered.some((e) => e.e === state.editionNum)) {
          state.editionNum = filtered[0].e;
          state.activeInlineRowId = null;
        }
        renderYearControls();
        renderSelectedEdition();
      });
    });

    // Year dropdown
    const yearSelect = document.getElementById("year-select");
    if (yearSelect) {
      yearSelect.addEventListener("change", () => {
        selectEdition(parseInt(yearSelect.value, 10));
      });
    }

    // Prev / Next year
    const prevBtn = document.getElementById("prev-year-btn");
    if (prevBtn) {
      prevBtn.addEventListener("click", () => selectEdition(state.editionNum - 1));
    }
    const nextBtn = document.getElementById("next-year-btn");
    if (nextBtn) {
      nextBtn.addEventListener("click", () => selectEdition(state.editionNum + 1));
    }

    // Horizontal Year Strip click
    const yearStrip = document.getElementById("year-strip");
    if (yearStrip) {
      yearStrip.addEventListener("click", (e) => {
        const chip = e.target.closest(".year-chip");
        if (!chip) return;
        selectEdition(parseInt(chip.dataset.edition, 10));
      });
    }

    // Filter pills
    document.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filter = btn.dataset.filter;
        state.activeInlineRowId = null;
        renderSelectedEdition();
      });
    });

    // View mode toggle
    document.querySelectorAll(".view-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.view = btn.dataset.view;
        renderSelectedEdition();
      });
    });

    // Inline filter within selected year
    const inlineInput = document.getElementById("stage-inline-filter");
    if (inlineInput) {
      inlineInput.addEventListener("input", () => {
        state.inlineQuery = inlineInput.value;
        state.activeInlineRowId = null;
        renderSelectedEdition();
      });
    }

    // Play entire year in Dock Player
    const playYearBtn = document.getElementById("play-year-playlist-btn");
    if (playYearBtn) {
      playYearBtn.addEventListener("click", () => {
        const ed = editionMap.get(state.editionNum);
        if (!ed) return;
        const queue = [];
        for (const pf of ed.p) {
          const vid = getVideoInfo(pf);
          if (vid) {
            queue.push({
              videoId: vid.id,
              artist: pf.a,
              song: pf.s,
              edition: ed.e,
              year: ed.y,
            });
          }
        }
        if (queue.length) openDockQueue(queue, 0);
      });
    }

    // Global Search Form
    const searchForm = document.getElementById("global-search-form");
    const searchInput = document.getElementById("global-search-input");
    const searchClear = document.getElementById("global-search-clear");
    const closeSearchBtn = document.getElementById("close-search-results-btn");

    if (searchForm && searchInput) {
      searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        state.globalQuery = searchInput.value;
        state.searchLimit = 80;
        renderGlobalSearch();
        const sec = document.getElementById("search-results-section");
        if (sec && !sec.hidden) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      });

      let debounceTimer = null;
      searchInput.addEventListener("input", () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          state.globalQuery = searchInput.value;
          state.searchLimit = 80;
          renderGlobalSearch();
        }, 160);
      });
    }

    const clearGlobalSearch = () => {
      state.globalQuery = "";
      state.activeInlineRowId = null;
      if (searchInput) searchInput.value = "";
      renderGlobalSearch();
    };
    if (searchClear) searchClear.addEventListener("click", clearGlobalSearch);
    if (closeSearchBtn) closeSearchBtn.addEventListener("click", clearGlobalSearch);

    // Quick search tags
    document.querySelectorAll(".quick-tag").forEach((btn) => {
      btn.addEventListener("click", () => {
        const q = btn.dataset.quickQuery || "";
        if (searchInput) searchInput.value = q;
        state.globalQuery = q;
        state.searchLimit = 80;
        renderGlobalSearch();
        const sec = document.getElementById("search-results-section");
        if (sec && !sec.hidden) sec.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    // Dock Player controls
    const dockPrev = document.getElementById("dock-prev-btn");
    const dockNext = document.getElementById("dock-next-btn");
    const dockMin = document.getElementById("dock-minimize-btn");
    const dockClose = document.getElementById("dock-close-btn");

    if (dockPrev) {
      dockPrev.addEventListener("click", () => {
        if (state.dockIndex > 0) {
          state.dockIndex--;
          renderDockPlayer();
        }
      });
    }
    if (dockNext) {
      dockNext.addEventListener("click", () => {
        if (state.dockIndex < state.dockQueue.length - 1) {
          state.dockIndex++;
          renderDockPlayer();
        }
      });
    }
    if (dockMin) {
      dockMin.addEventListener("click", () => {
        state.dockMinimized = !state.dockMinimized;
        renderDockPlayer();
      });
    }
    if (dockClose) {
      dockClose.addEventListener("click", closeDockPlayer);
    }

    // Artist Drawer close controls
    const drawerClose = document.getElementById("drawer-close-btn");
    const drawerBackdrop = document.getElementById("artist-drawer-backdrop");
    if (drawerClose) drawerClose.addEventListener("click", closeArtistDrawer);
    if (drawerBackdrop) {
      drawerBackdrop.addEventListener("click", (e) => {
        if (e.target === drawerBackdrop) closeArtistDrawer();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeArtistDrawer();
    });

    // Document-wide delegated click handler for dynamic rows, artist links, inline players, leaderboards
    document.addEventListener("click", (e) => {
      // 1. Toggle Inline YouTube Player
      const inlineBtn = e.target.closest("[data-play-inline]");
      if (inlineBtn) {
        const rowId = inlineBtn.dataset.playInline;
        if (state.activeInlineRowId === rowId) {
          state.activeInlineRowId = null;
        } else {
          // Stop dock player if running
          if (state.dockIndex >= 0) closeDockPlayer();
          state.activeInlineRowId = rowId;
        }
        rerenderActiveViews();
        if (state.activeInlineRowId) {
          const rowEl = document.getElementById(rowId);
          if (rowEl) rowEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        return;
      }

      // 2. Close Inline Player
      if (e.target.closest("[data-close-inline]")) {
        state.activeInlineRowId = null;
        rerenderActiveViews();
        return;
      }

      // 3. Pin single video to Floating Dock Player
      const dockBtn = e.target.closest("[data-dock-single]");
      if (dockBtn) {
        const videoId = dockBtn.dataset.dockSingle;
        const artist = dockBtn.dataset.artist || "";
        const song = dockBtn.dataset.song || "";
        const edition = Number(dockBtn.dataset.ed) || state.editionNum;
        const year = Number(dockBtn.dataset.year) || "";
        // Also populate rest of that edition's videos into queue starting at this song!
        const ed = editionMap.get(edition);
        const queue = [];
        let startIdx = 0;
        if (ed) {
          for (const pf of ed.p) {
            const v = getVideoInfo(pf);
            if (v) {
              if (v.id === videoId && pf.a === artist) startIdx = queue.length;
              queue.push({ videoId: v.id, artist: pf.a, song: pf.s, edition: ed.e, year: ed.y });
            }
          }
        }
        if (queue.length === 0) {
          queue.push({ videoId, artist, song, edition, year });
        }
        openDockQueue(queue, startIdx);
        return;
      }

      // 4. Open Artist History Drawer
      const artBtn = e.target.closest("[data-open-artist]");
      if (artBtn) {
        openArtistDrawer(artBtn.dataset.openArtist);
        return;
      }

      // 5. Jump to Edition from Search or Drawer
      const jumpBtn = e.target.closest("[data-jump-edition]");
      if (jumpBtn) {
        const edNum = parseInt(jumpBtn.dataset.jumpEdition, 10);
        closeArtistDrawer();
        selectEdition(edNum, true);
        return;
      }

      // 6. Top Songs Leaderboard Quick Play
      const topSongBtn = e.target.closest("[data-quick-play-song]");
      if (topSongBtn) {
        const vkey = topSongBtn.dataset.quickPlayVkey;
        const artist = topSongBtn.dataset.quickPlayArtist || "";
        const song = topSongBtn.dataset.quickPlaySong || "";
        const rec = vkey ? VIDEOS[vkey] : null;
        if (rec && rec[0]) {
          openDockQueue([{ videoId: rec[0], artist, song, edition: "", year: "" }], 0);
        } else {
          if (searchInput) searchInput.value = song;
          state.globalQuery = song;
          renderGlobalSearch();
          const sec = document.getElementById("search-results-section");
          if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }

      // 7. Load more search results
      if (e.target.closest("#load-more-search-btn")) {
        state.searchLimit += 100;
        renderGlobalSearch();
      }
    });
  }

  // ---- Boot ----
  function init() {
    initTheme();
    buildIndices();
    applyHashFromUrl();
    renderGlobalStatsAndRecords();
    renderYearControls();
    renderSelectedEdition();
    if (state.globalQuery) renderGlobalSearch();
    bindEvents();
    initVisitorCounter();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
