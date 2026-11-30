/* ============================================================
   简听大学 · senpod — 单页应用主逻辑
   路由 / 全局迷你播放器 / 进度记忆 / 倍速 / 搜索 / 离线缓存
   ============================================================ */
"use strict";

/* ---------- 小工具 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.round(s);
  const m = Math.floor(s / 60), r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

/* 集号统一用阿拉伯数字,且全站只用一套:WORLD 序-组内序(与卡片/列表上的 1-1 同源)。
   不再出现「壹」这类汉字数字,也不再出现 24 这种跨课程的全站序号。 */

const SPEEDS = [1.0, 1.25, 1.5, 1.75, 2.0];
const fmtSpeed = v => (Number.isInteger(v) ? v.toFixed(1) : String(v)) + "×";

/* ---------- 本地存储(进度记忆) ---------- */
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const posOf = id => { const ep = epById(id); return ep ? LS.get(posKeyOf(id, curVoice(ep).id), 0) : 0; };
const savePos = (id, pos) => LS.set(posKeyOf(id, curVoice(epById(id)).id), pos);
const doneOf = id => LS.get(`senpod.done.${id}`, false) || posOf(id) >= epDur(id) * 0.95;
const speedGet = () => LS.get("senpod.speed", 1.0);
const cachedOf = id => { const ep = epById(id); return ep ? LS.get(cacheKeyOf(id, curVoice(ep).id), false) : false; };
const recentGet = () => LS.get("senpod.recent", null);
function recentSet(ep, pos) {
  LS.set("senpod.recent", { epId: ep.id, pos: Math.floor(pos), ts: Date.now() });
}

/* ---------- 数据 ---------- */
let DATA = null;

/* 多课程:当前课程由路由决定(课程页/单集页/章页),默认第一门。
   章节 id 在不同课程里可能重名(如 shuidao),所以章/集一律按「课程 + 章」取。 */
let activeCourseId = null;
const courseById = id => DATA.courses.find(c => c.id === id) || DATA.courses[0];
const course = () => courseById(activeCourseId);
const courseOfEp = ep => courseById(ep.course);
const allEps = () => DATA.episodes;
const epById = id => allEps().find(e => e.id === id);
const epDur = id => { const e = epById(id); return e ? (curVoice(e).duration || e.duration) : 1; };
const courseEps = () => allEps().filter(e => e.course === course().id);
const epsOfChapterOf = (c, cid) => allEps().filter(e => e.course === c.id && e.chapter === cid);
const epsOfChapter = cid => epsOfChapterOf(course(), cid);
const chapterOf = ep => courseOfEp(ep).chapters.find(c => c.id === ep.chapter);
const chapterById = id => course().chapters.find(c => c.id === id);
function epIndex(ep) { return courseEps().findIndex(e => e.id === ep.id); }
/* 上一集/下一集:只在同一门课内滚,不跨课程 */
function epNeighbors(ep) {
  const list = allEps().filter(e => e.course === ep.course);
  const i = list.findIndex(e => e.id === ep.id);
  return { prev: list[i - 1], next: list[i + 1] };
}
const chapterStampChar = c => c.title.replace(/害虫|·.*$/, "").charAt(0);

/* WORLD 编号:大类序号-大类内集数序号(组内重新编号,数据层零改动,
   序号随 chapters 声明顺序固定,新增大类不会打乱已有编号) */
function worldNoOf(ch) { return course().chapters.findIndex(c => c.id === ch.id) + 1; }
function epWorldLabel(ep) {
  const ch = chapterOf(ep);
  if (!ch) return String(ep.no);
  const c = courseOfEp(ep);
  return `${c.chapters.findIndex(x => x.id === ch.id) + 1}-${epsOfChapterOf(c, ch.id).indexOf(ep) + 1}`;
}

/* ---------- 声音版本(同一集可有多位主播) ---------- */
/* 每集可带 voices: [{id,label,audio,duration}...];没带就退化为单一 main 声音。
   听众的偏好全局记在 senpod.voice(同倍速逻辑);某集没有该声音时回落默认版。
   进度/离线缓存按"集+声音"分开记;main 声音沿用旧键,老听众进度不丢。 */
const voiceGet = () => LS.get("senpod.voice", "");
const voiceSet = v => LS.set("senpod.voice", v);
function voicesOf(ep) {
  if (Array.isArray(ep.voices) && ep.voices.length) return ep.voices;
  return [{ id: "main", label: "", audio: ep.audio, duration: ep.duration }];
}
const curVoice = ep => voicesOf(ep).find(v => v.id === voiceGet()) || voicesOf(ep)[0];
const posKeyOf = (id, vId) => (vId === "main" ? `senpod.pos.${id}` : `senpod.pos.${id}.${vId}`);
const cacheKeyOf = (id, vId) => (vId === "main" ? `senpod.cached.${id}` : `senpod.cached.${id}.${vId}`);

/* ---------- SVG 图标 ---------- */
const I = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15c0 .8.9 1.3 1.6.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1.2"/><rect x="14" y="4" width="4" height="16" rx="1.2"/></svg>',
  back10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4l1.8 1.8A8.5 8.5 0 1 1 3.5 12"/><text x="12" y="16.5" text-anchor="middle" font-size="7.5" fill="currentColor" stroke="none" font-weight="700">10</text></svg>',
  fwd10: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 9V4l-1.8 1.8A8.5 8.5 0 1 0 20.5 12"/><text x="12" y="16.5" text-anchor="middle" font-size="7.5" fill="currentColor" stroke="none" font-weight="700">10</text></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M4.5 20h15"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2.5v14H6zM19 5.8v12.4a1 1 0 0 1-1.55.83l-9-6.2a1 1 0 0 1 0-1.66l9-6.2A1 1 0 0 1 19 5.8z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M15.5 5H18v14h-2.5zM5 5.8v12.4a1 1 0 0 0 1.55.83l9-6.2a1 1 0 0 0 0-1.66l-9-6.2A1 1 0 0 0 5 5.8z"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
};
const stampSvg = (text, cls = "stamp") => {
  const t = String(text ?? "");
  return `<span class="${cls}" aria-hidden="true" data-len="${[...t].length}">${esc(t)}</span>`;
};

/* ---------- 路由 ---------- */
const app = $("#app");
let lastRouteKey = "";

function parseHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [pathPart, queryPart] = h.split("?");
  const seg = pathPart.split("/").filter(Boolean);
  const query = new URLSearchParams(queryPart || "");
  return { seg, query };
}

/* ---------- 返回按钮(顶栏常驻) ---------- */
/* 站内点过链接 → 浏览器历史里就有上一页,直接 history.back();
   直接从分享链接打开、没有上一页 → 按信息架构退一级(单集/章→课程,课程/搜索→首页)。 */
const BACK_LANDING = location.hash || "#/";
let inAppNav = false;

function parentHash() {
  const { seg } = parseHash();
  if ((seg[0] === "episode" || seg[0] === "chapter") && course()) return `#/course/${course().id}`;
  return "#/";
}

function setBackVisible(show) {
  const btn = $("#back-btn");
  if (btn) btn.hidden = !show;
}

function initBackButton() {
  const btn = $("#back-btn");
  if (!btn) return;
  btn.addEventListener("click", () => {
    if (inAppNav) history.back();
    else location.hash = parentHash();
  });
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (a && a.getAttribute("href") !== location.hash) inAppNav = true;
  });
}

function render() {
  const { seg, query } = parseHash();
  S.viewEp = null;
  if ((location.hash || "#/") === BACK_LANDING) inAppNav = false;
  const key = location.hash;
  window.scrollTo({ top: 0, behavior: lastRouteKey === key ? "auto" : "auto" });
  lastRouteKey = key;
  try {
    if (seg.length === 0) return renderHome();
    if (seg[0] === "course" && seg[1]) { activeCourseId = courseById(seg[1]).id; return renderCourse(seg[1]); }
    if (seg[0] === "chapter" && seg[1]) return renderChapter(seg[1]);
    if (seg[0] === "episode" && seg[1]) {
      const ep0 = epById(seg[1]);
      if (ep0) activeCourseId = ep0.course;
      return renderEpisode(seg[1]);
    }
    if (seg[0] === "search") return renderSearch(query.get("q") || "");
    renderHome();
  } catch (err) {
    app.innerHTML = `<div class="boot-note">这一页被虫蛀了…${esc(err.message)}</div>`;
  }
}

/* ---------- 首页 ---------- */

/* 首页课程书架的一门课 */
function shelfCourseHtml(c) {
  const cEps = allEps().filter(e => e.course === c.id);
  const liveChapters = c.chapters.filter(ch => epsOfChapterOf(c, ch.id).length > 0);
  const doneCount = cEps.filter(e => doneOf(e.id)).length;
  const worldRows = liveChapters.map(ch => {
    const eps = epsOfChapterOf(c, ch.id);
    const blocks = eps.map(e => doneOf(e.id) ? `<i class="ok"></i>` : `<i></i>`).join("");
    const d = eps.filter(e => doneOf(e.id)).length;
    const no = c.chapters.findIndex(x => x.id === ch.id) + 1;
    return `
    <span class="shelf-world">
      <span class="world-tag">WORLD ${no}</span><b>${esc(ch.title)}</b>
      <span class="mini-blocks">${blocks}</span><small>${d}/${eps.length}</small>
    </span>`;
  }).join("");
  return `
      <a class="shelf-course px-box" href="#/course/${c.id}">
        <span class="shelf-top">
          <span class="shelf-cq">${esc(c.mark || c.title.charAt(0))}</span>
          <span class="shelf-title">
            <span class="shelf-title-line">
              <b>${esc(c.title)}</b>${c.term ? `<span class="course-badge">${esc(c.term)}</span>` : ""}
            </span>
            <small>${esc(c.description)}</small>
          </span>
        </span>
        <span class="shelf-worlds">${worldRows}</span>
        <span class="shelf-bottom">
          <span class="meter"><i style="width:${cEps.length ? Math.round(doneCount / cEps.length * 100) : 0}%"></i></span>
          <small>已通关 ${doneCount}/${cEps.length}</small>
          <span class="px-btn primary shelf-go">进入世界 ▶</span>
        </span>
      </a>`;
}

function renderHome() {
  setBackVisible(false);
  document.title = "简听大学 · 在耳机里上大学";
  const c0 = DATA.courses[0];
  const recent = recentGet();
  const recentEp = recent ? epById(recent.epId) : null;
  const showResume = !!(recentEp && posOf(recentEp.id) > 5 && !doneOf(recentEp.id));
  const firstEp = allEps().find(e => !doneOf(e.id)) || allEps()[0];

  app.innerHTML = `
    <section class="hero">
      <div class="hero-copy px-box">
        <span class="badge">简听大学·SENPOD</span>
        <h1>在耳机里上大学</h1>
        <p class="byline">MADE BY SENJAY</p>
        <div class="cta-row">
          ${showResume
            ? `<a class="px-btn primary" href="#/episode/${recentEp.id}" data-ep-play="${recentEp.id}">▶ 继续收听</a>`
            : `<a class="px-btn primary" href="#/episode/${firstEp.id}" data-ep-play="${firstEp.id}">▶ 开始复习</a>`}
          <a class="px-btn alt" href="#/course/${c0.id}">查看全部节目</a>
        </div>
      </div>
    </section>
    ${showResume ? resumeCard(recentEp, recent.pos) : ""}
    <div class="section-label"><span class="plate">我的课程</span></div>
    <div class="courses">
      ${DATA.courses.map(shelfCourseHtml).join("")}
      <span class="course px-box locked" aria-hidden="true">
        <span class="cq">?</span>
        <span><b>???</b><small>下一门课 · 敬请期待</small></span>
      </span>
    </div>
  `;
  bindResumeCards();
  bindVoiceChips();
}

/* WORLD 节目单:大类分组 + 组内编号 + 通关格 */
function worldSection(ch) {
  const eps = epsOfChapter(ch.id);
  const done = eps.filter(e => doneOf(e.id)).length;
  const blocks = eps.map(e => doneOf(e.id) ? `<i class="ok"></i>` : `<i></i>`).join("");
  return `
  <div class="world-head" id="world-${esc(ch.id)}">
    <span class="world-tag">WORLD ${worldNoOf(ch)}</span><h2>${esc(ch.title)}</h2><span class="rule"></span>
    <span class="world-done">${blocks}通关 ${done}/${eps.length}</span>
  </div>
  <div class="ep-cards">${eps.map(worldEpCard).join("")}</div>`;
}

function worldEpCard(ep) {
  const dur = fmtTime(epDur(ep.id));
  const pos = posOf(ep.id);
  const done = doneOf(ep.id);
  const pct = Math.min(100, Math.round(pos / epDur(ep.id) * 100));
  const vs = voicesOf(ep);
  const chips = vs.length > 1
    ? vs.map(v => `<button class="chip${v.id === curVoice(ep).id ? " active" : ""}" data-voice-chip="${ep.id}:${v.id}">${esc(v.label || "杨田版")}</button>`).join("")
    : `<span class="chip active">${esc(vs[0].label || "杨田版")}</span>`;
  return `
  <article class="ep-card px-box">
    ${done ? `<span class="clear-stamp">★ CLEAR</span>` : ""}
    <div class="ep-top${done ? " has-clear" : ""}"><span class="ep-no">${epWorldLabel(ep)}</span><h3><a href="#/episode/${ep.id}">${esc(ep.title)}</a></h3></div>
    <div class="ep-meta"><span>${dur}</span><span>${esc(ep.points || "")}</span></div>
    <div class="px-progress" style="--w:${pct}%"><i></i></div>
    <div class="chips">${chips}</div>
  </article>`;
}

/* 首页声音 chip(多声音集):点击即切全局偏好并重绘当前页 */
function bindVoiceChips() {
  $$("[data-voice-chip]", app).forEach(btn => {
    btn.addEventListener("click", () => {
      const [epId, vId] = btn.dataset.voiceChip.split(":");
      switchVoice(epId, vId);
      render();
    });
  });
}

function resumeCard(ep, pos) {
  const ch = chapterOf(ep);
  return `
  <div class="section-label"><span class="plate">继续收听</span></div>
  <a class="resume-card" href="#/episode/${ep.id}" data-ep-play="${ep.id}">
    ${stampSvg(epWorldLabel(ep))}
    <span class="resume-main">
      <em>${esc(ch ? ch.title : "")}</em>
      <strong>${esc(ep.title)}</strong>
      <small>听到 ${fmtTime(pos)} / ${fmtTime(epDur(ep.id))}</small>
    </span>
    <span class="resume-go">${I.play}</span>
  </a>`;
}

/* 点“继续收听”:立刻从断点开播(SPA 跳页不断播) */
function bindResumeCards() {
  $$(".resume-card[data-ep-play]", app).forEach(a => {
    a.addEventListener("click", () => playerLoad(a.dataset.epPlay, { autoplay: true }));
  });
}

/* ---------- 课程页 ---------- */
function renderCourse(cid) {
  if (!DATA.courses.some(c => c.id === cid)) return renderHome();
  activeCourseId = cid;
  const c = course();
  setBackVisible(true);
  document.title = `${c.title} · 简听大学`;
  const recent = recentGet();
  const recentAll = recent ? epById(recent.epId) : null;
  /* 只在本课程页面显示本课程的续听卡 */
  const recentEp = recentAll && recentAll.course === c.id ? recentAll : null;
  const live = c.chapters.filter(ch => epsOfChapter(ch.id).length > 0);
  const planned = c.chapters.filter(ch => epsOfChapter(ch.id).length === 0);

  const totalAll = courseEps().length;
  const doneAll = courseEps().filter(e => doneOf(e.id)).length;
  const jumpChips = live.map(ch =>
    `<button class="chip jump-chip" data-jump="world-${esc(ch.id)}"><b>WORLD ${worldNoOf(ch)}</b><span>${esc(ch.title)}</span></button>`
  ).join("");

  app.innerHTML = `
    <div class="page-head">
      <a class="crumb plate" href="#/">‹ 简听大学</a>
      <div class="head-row">
        <h1>${esc(c.title)}</h1>
        ${c.term ? `<span class="course-badge">${esc(c.term)}</span>` : ""}
      </div>
      <p class="byline">MADE BY SENJAY</p>
      <div class="course-facts">
        <span>${live.length} 大类</span><span>${totalAll} 集</span>
        <span class="kao">已通关 ${doneAll}/${totalAll}</span>
        <span class="meter"><i style="width:${totalAll ? Math.round(doneAll / totalAll * 100) : 0}%"></i></span>
      </div>
      ${live.length > 1 ? `<div class="world-jump">${jumpChips}</div>` : ""}
    </div>
    ${recentEp && posOf(recentEp.id) > 5 && !doneOf(recentEp.id) ? resumeCard(recentEp, recent.pos) : ""}
    ${live.map(ch => worldSection(ch)).join("")}
    ${planned.length ? `
      <div class="section-label"><span class="plate">备课本 · 计划中</span></div>
      <div class="roadmap">${planned.map(ch => `<span class="tag">${esc(ch.title)}</span>`).join("")}</div>
    ` : ""}
  `;
  $$("[data-jump]", app).forEach(btn => {
    btn.addEventListener("click", () => {
      const el = document.getElementById(btn.dataset.jump);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
  bindResumeCards();
  bindVoiceChips();
}

function chapterCard(ch) {
  const eps = epsOfChapter(ch.id);
  const done = eps.filter(e => doneOf(e.id)).length;
  return `
  <section class="chapter-card">
    <a href="#/chapter/${ch.id}" class="chapter-title-wrap" style="text-decoration:none">
      <header>
        <span class="chapter-title">
          <span class="world-tag">WORLD ${worldNoOf(ch)}</span>
          ${stampSvg(chapterStampChar(ch))}
          <span>
            <strong>${esc(ch.title)}</strong>
            <small>${done}/${eps.length} 已听</small>
          </span>
        </span>
        <span class="chapter-count">${eps.length} 集 ${I.chevR}</span>
      </header>
    </a>
    <ul class="ep-list">${eps.map(epRowHtml).join("")}</ul>
  </section>`;
}

/* ---------- 章页 ---------- */
function renderChapter(cid) {
  let ch = chapterById(cid);
  if (!ch) {
    /* 章节 id 跨课程可能重名:当前课程没有就找一门有它的课程 */
    const alt = DATA.courses.find(c => c.chapters.some(x => x.id === cid));
    if (alt) { activeCourseId = alt.id; ch = chapterById(cid); }
  }
  if (!ch) return renderHome();
  setBackVisible(true);
  document.title = `${ch.title} · ${course().title} · 简听大学`;
  const eps = epsOfChapter(cid);
  const done = eps.filter(e => doneOf(e.id)).length;
  app.innerHTML = `
    <div class="page-head">
      <a class="crumb plate" href="#/course/${course().id}">‹ ${esc(course().title)}</a>
      <h1><span class="world-tag">WORLD ${worldNoOf(ch)}</span> ${esc(ch.title)}</h1>
      <p class="sub">${done}/${eps.length} 已听 · 一集一个考点,逐个击破</p>
    </div>
    <div class="section-label"><span class="plate">本章播客</span></div>
    <ul class="ep-list ep-list-card">
      ${eps.map(epRowHtml).join("")}
    </ul>
  `;
  bindEpRows();
}

/* ---------- 集行(列表里的一行) ---------- */
function epRowHtml(ep) {
  const ch = chapterOf(ep);
  const dur = fmtTime(epDur(ep.id));
  const pos = posOf(ep.id);
  const done = doneOf(ep.id);
  const pct = Math.min(100, Math.round(pos / epDur(ep.id) * 100));
  const side = done
    ? `<span class="done-tick">${I.check.replace('width="24"','width="14" height="14"')} 已听</span>`
    : (pos > 5 ? `<span>${fmtTime(pos)} / ${dur}</span><span class="ep-progress"><i style="width:${pct}%"></i></span>` : `<span>${dur}</span>`);
  return `
  <li><a class="ep-row" href="#/episode/${ep.id}">
    <span class="ep-no">${epWorldLabel(ep)}</span>
    <span class="ep-main">
      <strong>${esc(ep.title)}</strong>
      <small>${esc(ch ? ch.title : "")}${ep.points ? " · " + esc(ep.points) : ""}</small>
    </span>
    <span class="ep-side">${side}</span>
  </a></li>`;
}
function bindEpRows() {}

/* ---------- 单集页 ---------- */
function renderEpisode(id) {
  const ep = epById(id);
  if (!ep) return renderHome();
  setBackVisible(true);
  S.viewEp = id;
  const ch = chapterOf(ep);
  document.title = `${ep.title} · ${ch ? ch.title : ""} · 简听大学`;
  const { prev, next } = epNeighbors(ep);
  const pos = posOf(id);
  const done = doneOf(id);
  const cached = cachedOf(id);
  const curSpeed = S.audio ? S.audio.playbackRate : speedGet();

  app.innerHTML = `
    <div class="page-head">
      <a class="crumb plate" href="#/course/${course().id}">‹ ${esc(course().title)}</a>
    </div>
    <div class="ep-head">
      ${stampSvg(epWorldLabel(ep))}
      <div class="ep-head-info">
        <h1>${esc(ep.title)}</h1>
        ${ep.subtitle ? `<p class="subtitle">${esc(ep.subtitle)}</p>` : ""}
        ${ep.latin ? `<p class="latin">${esc(ep.latin)}</p>` : ""}
        <div class="ep-facts">
          ${ep.points ? `<span class="kao">${esc(ep.points)}</span>` : ""}
          <span data-role="dur">${fmtTime(epDur(id))}</span>
          <span>${esc(ep.date)}</span>
          <span>${esc(ch ? ch.title : "")}</span>
        </div>
      </div>
    </div>

    <section class="play-desk">
      <div class="big-row">
        <button class="big-play ${S.current === id && !S.audio?.paused ? "" : "paused"}" aria-label="播放或暂停">
          ${S.current === id && !S.audio?.paused ? I.pause : I.play}
        </button>
        <input class="seek-slider" type="range" min="0" max="${epDur(id)}" step="1" value="${Math.min(pos, epDur(id))}" aria-label="进度">
      </div>
      <div class="time-row">
        <span data-role="cur">${fmtTime(pos)}</span>
        <span data-role="dur">${fmtTime(epDur(id))}</span>
      </div>
      <div class="chip-row">
        ${voicesOf(ep).length > 1 ? `<button class="chip voice-chip">${I.mic.replace('width="24"', 'width="15" height="15"')} ${esc(curVoice(ep).label)}</button>` : ""}
        <button class="chip speed-chip" data-speed="${curSpeed}">${fmtSpeed(curSpeed)}</button>
        <button class="chip done-chip ${done ? "active" : ""}">${done ? I.check.replace('width="24"', 'width="15" height="15"') + " 已听完" : "标记已听"}</button>
        <button class="chip cache-chip" ${cached ? "disabled" : ""}>${I.download.replace('width="24"','width="15" height="15"')} ${cached ? "已存离线" : "存到手机离线听"}</button>
        ${prev ? `<a class="chip" href="#/episode/${prev.id}">上一集</a>` : ""}
        ${next ? `<a class="chip" href="#/episode/${next.id}">下一集</a>` : ""}
      </div>
      <div class="cache-state" data-role="cache-state" style="display:none"></div>
    </section>

    <div class="section-label"><span class="plate">笔记本 · 文稿</span></div>
    <div class="notes-wrap"><div class="notes" data-role="notes"><div class="boot-note">翻开文稿…</div></div></div>
    <div data-role="quiz-slot"></div>

    <nav class="ep-nav">
      <a href="#/episode/${prev ? prev.id : ""}" class="${prev ? "" : "disabled"}">‹ 上一集</a>
      <a href="#/episode/${next ? next.id : ""}" class="${next ? "" : "disabled"}">下一集 ›</a>
    </nav>
  `;

  /* 播放控制绑定 */
  const bigPlay = $(".big-play", app);
  bigPlay.addEventListener("click", () => playerToggle(id));
  /* 进度滑条:拖动中只预览,松手才 seek 一次(统一走 bindSeekSlider) */
  bindSeekSlider($(".seek-slider", app), id);

  const voiceChip = $(".voice-chip", app);
  if (voiceChip) voiceChip.addEventListener("click", () => {
    const vs = voicesOf(ep);
    const next = vs[(vs.findIndex(v => v.id === curVoice(ep).id) + 1) % vs.length];
    switchVoice(id, next.id);
  });

  $(".speed-chip", app).addEventListener("click", e => {
    const btn = e.currentTarget;
    const next = SPEEDS[(SPEEDS.indexOf(Number(btn.dataset.speed)) + 1) % SPEEDS.length];
    setSpeed(next);
    btn.dataset.speed = next;
    btn.textContent = fmtSpeed(next);
  });

  $(".done-chip", app).addEventListener("click", e => {
    const btn = e.currentTarget;
    const now = !doneOf(id);
    LS.set(`senpod.done.${id}`, now);
    btn.classList.toggle("active", now);
    btn.innerHTML = now ? `${I.check.replace('width="24"', 'width="15" height="15"')} 已听完` : "标记已听";
  });

  const cacheState = $('[data-role="cache-state"]', app);
  $(".cache-chip", app).addEventListener("click", async e => {
    const btn = e.currentTarget;
    if (cachedOf(id)) return;
    btn.disabled = true;
    cacheState.style.display = "";
    try {
      await cacheAudio(ep, pctDone => {
        cacheState.textContent = `正在装进书包… ${pctDone}%`;
        cacheState.classList.remove("ok");
      });
      LS.set(cacheKeyOf(id, curVoice(epById(id)).id), true);
      btn.innerHTML = `${I.download.replace('width="24"','width="15" height="15"')} 已存离线`;
      cacheState.textContent = "已存进书包,没网也能听。";
      cacheState.classList.add("ok");
    } catch (err) {
      cacheState.textContent = "没存上,回头再试一次。(" + esc(err.message) + ")";
      btn.disabled = false;
    }
  });

  loadTranscript(ep);
  updatePlayButtons();
  syncPlayerBar();
  refreshProgressUI();
}

/* 文稿加载与"笔记本化"排版 */
async function loadTranscript(ep) {
  const notesEl = $('[data-role="notes"]', app);
  const quizSlot = $('[data-role="quiz-slot"]', app);
  if (!notesEl) return;
  try {
    const res = await fetch(ep.transcript);
    if (!res.ok) throw new Error(res.status);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    const notes = doc.body;
    /* 页头已展示集名,文稿里的大标题去掉 */
    const firstEl = notes.firstElementChild;
    if (firstEl && firstEl.tagName === "H1") firstEl.remove();
    /* 包表格 */
    $$("table", notes).forEach(t => {
      if (t.parentElement.classList.contains("tbl-wrap")) return;
      const w = doc.createElement("div");
      w.className = "tbl-wrap";
      t.parentElement.insertBefore(w, t);
      w.appendChild(t);
    });
    /* 文稿里用 | 当分隔符,像素字体下窄成一条缝,统一换成站内通用的「·」 */
    $$("p, td, li", notes).forEach(el => {
      if (!el.textContent.includes("|")) return;
      el.childNodes.forEach(n => {
        if (n.nodeType === 3) n.nodeValue = n.nodeValue.replace(/\s*\|\s*/g, " · ");
      });
    });
    /* 🎯 比喻卡 / ⭐ 金句 */
    $$("p", notes).forEach(p => {
      const txt = p.textContent.trim();
      if (txt.startsWith("🎯")) p.classList.add("metaphor");
      else if (txt.startsWith("⭐")) p.classList.add("golden");
    });
    /* 自测题搬进便签 */
    const h2s = $$("h2", notes);
    const quizH2 = h2s.find(h => h.textContent.includes("自测"));
    if (quizH2) {
      const box = doc.createElement("div");
      box.className = "quiz-note";
      quizH2.parentElement.insertBefore(box, quizH2);
      let n = quizH2;
      while (n) { const nx = n.nextElementSibling; box.appendChild(n); n = nx; }
      quizSlot.replaceChildren(box);
    }
    notesEl.replaceChildren(...notes.childNodes);
    indexTranscript(ep.id, notesEl.textContent);
  } catch {
    notesEl.innerHTML = `<p>文稿走丢了(加载失败)。稍后重试。</p>`;
  }
}

/* ---------- 搜索 ---------- */
const searchIndex = new Map(); // epId → text

function indexTranscript(epId, text) {
  searchIndex.set(epId, text.replace(/\s+/g, " "));
}

async function ensureSearchIndex() {
  const jobs = allEps().filter(e => !searchIndex.has(e.id)).map(e => loadTranscriptForSearch(e));
  await Promise.all(jobs);
}

async function loadTranscriptForSearch(ep) {
  try {
    const res = await fetch(ep.transcript);
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, "text/html");
    indexTranscript(ep.id, doc.body.textContent.replace(/\s+/g, " "));
  } catch {}
}

function renderSearch(initialQ) {
  setBackVisible(true);
  document.title = "搜索 · 简听大学";
  app.innerHTML = `
    <div class="page-head">
      <a class="crumb plate" href="#/">‹ 简听大学</a>
      <h1>翻一翻</h1>
      <p class="sub">搜标题、拉丁名、考点,也搜全部文稿原文</p>
    </div>
    <div class="search-box">
      <input type="search" placeholder="试试:褐飞虱 · 越冬 · 冒穿…" value="${esc(initialQ)}" aria-label="搜索">
    </div>
    <div data-role="results"><p class="search-hint">输入想找的考点或虫名,回车或边打边搜。</p></div>
  `;
  const input = $(".search-box input", app);
  const results = $('[data-role="results"]', app);
  let timer = 0;
  const run = () => {
    const q = input.value.trim();
    history.replaceState(null, "", q ? `#/search?q=${encodeURIComponent(q)}` : "#/search");
    doSearch(q, results);
  };
  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 180); });
  input.addEventListener("change", run);
  input.focus({ preventScroll: true });
  if (initialQ) run();
}

async function doSearch(q, results) {
  q = q.trim();
  if (!q) { results.innerHTML = `<p class="search-hint">输入想找的考点或虫名。</p>`; return; }
  results.innerHTML = `<p class="search-hint">翻找文稿中…</p>`;
  await ensureSearchIndex();
  const ql = q.toLowerCase();
  const hits = [];
  for (const ep of allEps()) {
    const ch = chapterOf(ep);
    const meta = `${ep.title} ${ep.latin || ""} ${ep.subtitle || ""} ${ep.points || ""} ${ch ? ch.title : ""}`.toLowerCase();
    const text = searchIndex.get(ep.id) || "";
    const inMeta = meta.includes(ql);
    const at = text.toLowerCase().indexOf(ql);
    if (inMeta || at >= 0) {
      let snippet = "";
      if (at >= 0) {
        const start = Math.max(0, at - 26);
        snippet = (start > 0 ? "…" : "") + esc(text.slice(start, at)) +
          `<mark>${esc(text.slice(at, at + q.length))}</mark>` +
          esc(text.slice(at + q.length, at + q.length + 52)) + "…";
      }
      const count = text.toLowerCase().split(ql).length - 1;
      hits.push({ ep, snippet, count: Math.max(count, inMeta ? 1 : 0) });
    }
  }
  hits.sort((a, b) => b.count - a.count);
  results.innerHTML = hits.length
    ? hits.map(h => `
      <a class="result-card" href="#/episode/${h.ep.id}">
        <strong>${esc(h.ep.title)}</strong><span class="where">${esc(chapterOf(h.ep)?.title || "")} · ${h.count} 处</span>
        ${h.snippet ? `<p class="snippet">${h.snippet}</p>` : ""}
      </a>`).join("")
    : `<p class="search-hint">没翻到。换个说法试试,比如搜比喻里的话。</p>`;
}

/* ---------- 全局播放器 ---------- */
const S = {
  current: null, viewEp: null, audio: null, playing: false, lastSave: 0,
  /* 进度同步状态:拖动中不回写 UI;换源后等 loadedmetadata 再 seek;令牌防快速换集串位 */
  scrubbing: false, scrubSlider: null,
  pendingSeek: null, pendingSeekToken: 0, srcToken: 0,
};

function ensureAudio() {
  if (S.audio) return S.audio;
  const a = new Audio();
  a.preload = "metadata";
  a.addEventListener("timeupdate", onTime);
  a.addEventListener("ended", onEnded);
  a.addEventListener("play", () => { S.playing = true; updatePlayButtons(); setMediaSession(); });
  a.addEventListener("pause", () => { S.playing = false; updatePlayButtons(); saveLastPos(); });
  /* 元数据就绪:补打换源时挂起的 seek,并用真实时长校正 UI */
  a.addEventListener("loadedmetadata", () => { applyPendingSeek(); reconcileDuration(); refreshProgressUI(); });
  a.addEventListener("durationchange", reconcileDuration);
  /* seek / 缓冲各阶段都刷一遍 UI,补上 timeupdate 间隔期间的空洞 */
  a.addEventListener("seeking", refreshProgressUI);
  a.addEventListener("seeked", refreshProgressUI);
  a.addEventListener("waiting", refreshProgressUI);
  a.addEventListener("stalled", refreshProgressUI);
  a.addEventListener("canplay", refreshProgressUI);
  a.addEventListener("playing", refreshProgressUI);
  S.audio = a;
  return a;
}

function saveLastPos() {
  if (S.current && epById(S.current) && S.audio && isFinite(S.audio.currentTime)) {
    savePos(S.current, Math.floor(S.audio.currentTime));
    recentSet(epById(S.current), S.audio.currentTime);
  }
}

/* 当前集的"可信时长":音频元数据加载后以真实时长为准,JSON 里的 duration 只是兜底。
   两者不一致时,按 JSON 时长画的进度条会和声音错位——"声音与进度条不同步"的常见根因。 */
function durOf(id) {
  const a = S.audio;
  const real = (id && S.current === id && a && isFinite(a.duration) && a.duration > 0) ? a.duration : null;
  return real || epDur(id);
}

/* 换源 seek:src 刚赋值时同步设 currentTime 会被浏览器丢弃或落空(HAVE_NOTHING 时按规范
   转为"默认播放起点",还可能被后续 seek 覆盖),一律记成 pendingSeek:
   readyState 够了立即打,不够等 loadedmetadata;令牌防快速换集时旧 seek 串到新源上 */
function loadSource(a, url, seekToT) {
  S.srcToken++;
  a.src = url;
  S.pendingSeek = seekToT;
  S.pendingSeekToken = S.srcToken;
  applyPendingSeek();
}

function applyPendingSeek() {
  const a = S.audio;
  if (!a || S.pendingSeek == null || S.pendingSeekToken !== S.srcToken) { S.pendingSeek = null; return; }
  if (a.readyState >= 1) {
    let t = S.pendingSeek;
    if (isFinite(a.duration) && a.duration > 0) t = Math.max(0, Math.min(t, a.duration - 0.25));
    try { a.currentTime = t; } catch {}
    S.pendingSeek = null;
    refreshProgressUI();
  }
}

/* 站内统一 seek 入口:加载未就绪也能正确落位;save=true 同时写进度记忆 */
function seekTo(t, { save = false } = {}) {
  const a = S.audio;
  if (!a || !S.current) return;
  const dur = durOf(S.current);
  t = Math.max(0, Number(t) || 0);
  if (isFinite(dur) && dur > 0) t = Math.min(t, dur);
  if (a.readyState < 1) { S.pendingSeek = t; S.pendingSeekToken = S.srcToken; }
  else { try { a.currentTime = t; } catch {} }
  if (save) savePos(S.current, Math.floor(t));
  recentSet(epById(S.current), t);
  refreshProgressUI();
}

/* ---------- 拖动进度:显式状态代替 :active 探测 ----------
   :active 在触屏拖动、鼠标移出滑条松手等场景会失效或卡住,导致拖动中被回写、
   或拖完后进度条永远不再更新。拖动中只做预览,松手才真正 seek 一次。 */
function beginScrub(slider) { S.scrubbing = true; S.scrubSlider = slider; }
function endScrub() { S.scrubbing = false; S.scrubSlider = null; }

function commitScrub(slider) {
  if (!slider) return;
  const v = Number(slider.value);
  const target = slider.dataset.epId || S.current;
  if (!target) return;
  if (S.current !== target) playerLoad(target, { autoplay: S.audio && !S.audio.paused, seekTo: v });
  else seekTo(v, { save: true });
}

function bindSeekSlider(slider, epId) {
  if (!slider) return;
  slider.dataset.epId = epId || "";
  slider.addEventListener("pointerdown", () => beginScrub(slider));
  slider.addEventListener("keydown", () => beginScrub(slider));  // 键盘微调同样先停回写
  slider.addEventListener("input", () => {
    if (!S.scrubbing) beginScrub(slider);
    previewScrub(slider, Number(slider.value));
  });
  slider.addEventListener("change", () => commitScrub(slider));
}

/* 拖动预览:时间标签与迷你条即时跟随,不打 currentTime */
function previewScrub(slider, v) {
  const target = slider.dataset.epId || S.current;
  const dur = durOf(target);
  const pct = dur > 0 ? Math.min(100, Math.max(0, (v / dur) * 100)) : 0;
  const pbBar = $("#pb-progress"); if (pbBar) pbBar.style.width = pct + "%";
  if (slider.id === "sheet-slider") { const c = $("#sheet-cur"); if (c) c.textContent = fmtTime(v); }
  else if (S.viewEp === target) { const cur = $('[data-role="cur"]', app); if (cur) cur.textContent = fmtTime(v); }
}

/* 把当前播放位置同步到所有进度 UI(迷你条 / 单集页滑条 / 展开面板);
   正在被用户拖动的滑条不回写,避免拖动值和播放位置互相打架 */
function refreshProgressUI() {
  const a = S.audio;
  if (!a || !S.current) return;
  const id = S.current;
  const dur = durOf(id);
  const t = isFinite(a.currentTime) ? a.currentTime : 0;
  const pct = dur > 0 ? Math.min(100, Math.max(0, (t / dur) * 100)) : 0;
  const pbBar = $("#pb-progress"); if (pbBar) pbBar.style.width = pct + "%";
  const pbSub = $("#pb-sub");
  if (pbSub) pbSub.textContent = (a.readyState < 3 && !a.paused)
    ? `缓冲中… ${fmtTime(t)} / ${fmtTime(dur)}`
    : `听到 ${fmtTime(t)} / ${fmtTime(dur)}`;
  const pageSlider = $(".seek-slider", app);
  const pageScrubbed = S.scrubbing && S.scrubSlider === pageSlider;
  if (pageSlider && S.viewEp === id && !pageScrubbed) pageSlider.value = Math.floor(t);
  if (S.viewEp === id && !pageScrubbed) {
    const cur = $('[data-role="cur"]', app); if (cur) cur.textContent = fmtTime(t);
  }
  const sheetSlider = $("#sheet-slider");
  const sheetScrubbed = S.scrubbing && S.scrubSlider === sheetSlider;
  if (sheetSlider && !sheetScrubbed) sheetSlider.value = Math.floor(t);
  if (!sheetScrubbed) {
    const sheetCur = $("#sheet-cur"); if (sheetCur) sheetCur.textContent = fmtTime(t);
  }
}

/* JSON 里的 duration 与真实音频时长可能不一致 → 声音与进度条不同步。
   元数据一到就用真实时长校正当前 UI(单集页时长、滑条 max、面板总时长)。 */
function reconcileDuration() {
  const a = S.audio;
  if (!a || !S.current || !isFinite(a.duration) || a.duration <= 0) return;
  const real = Math.floor(a.duration);
  if (S.viewEp === S.current) {
    $$('[data-role="dur"]', app).forEach(el => el.textContent = fmtTime(a.duration));
    const slider = $(".seek-slider", app);
    if (slider && Number(slider.max) !== real) slider.max = real;
  }
  const sheetSlider = $("#sheet-slider");
  if (sheetSlider && Number(sheetSlider.max) !== real) sheetSlider.max = real;
  const sheetDur = $("#sheet-dur"); if (sheetDur) sheetDur.textContent = fmtTime(a.duration);
}

function playerLoad(id, { autoplay = true, seekTo: seekToT = null } = {}) {
  const ep = epById(id);
  if (!ep) return;
  const a = ensureAudio();
  if (S.current !== id) {
    /* 记住上一集的位置 */
    saveLastPos();
    S.current = id;
    a.playbackRate = speedGet();
    const start = seekToT ?? Math.min(posOf(id), Math.max(0, epDur(id) - 2));
    loadSource(a, curVoice(ep).audio, start);
    recentSet(ep, start);
    syncPlayerBar();
  } else if (seekToT != null) {
    seekTo(seekToT);
  }
  if (autoplay) a.play().catch(() => {});
}

/* 切换本集声音:偏好全局记住;正在播的这集无缝换源,进度留在同一秒 */
function switchVoice(epId, vId) {
  const ep = epById(epId);
  if (!ep || curVoice(ep).id === vId) return;
  const oldV = curVoice(ep);
  const pos = (S.current === epId && S.audio && isFinite(S.audio.currentTime)) ? Math.floor(S.audio.currentTime) : posOf(epId);
  LS.set(posKeyOf(epId, oldV.id), pos);
  voiceSet(vId);
  if (S.current === epId) {
    const nv = curVoice(ep);
    const a = S.audio;
    const wasPlaying = !a.paused;
    const seek = (pos > 0 && pos < Math.max(0, nv.duration - 2)) ? pos : 0;
    loadSource(a, nv.audio, seek);
    savePos(epId, seek);
    recentSet(ep, seek);
    if (wasPlaying) a.play().catch(() => {});
    syncPlayerBar();
  }
  if (S.viewEp === epId) render(); else updatePlayButtons();
}

function playerToggle(id) {
  const a = ensureAudio();
  if (S.current !== id) { playerLoad(id); return; }
  if (a.paused) a.play().catch(() => {}); else { a.pause(); saveLastPos(); }
}

function onTime() {
  const a = S.audio, id = S.current;
  if (!a || !id) return;
  const now = Date.now();
  if (now - S.lastSave > 5000) { S.lastSave = now; savePos(id, Math.floor(a.currentTime)); recentSet(epById(id), a.currentTime); }
  const dur = durOf(id);
  if (dur > 0 && a.currentTime >= dur * 0.95 && !LS.get(`senpod.done.${id}`, false)) LS.set(`senpod.done.${id}`, true);
  refreshProgressUI();
}

function onEnded() {
  const id = S.current;
  if (!id) return;
  savePos(id, 0);
  LS.set(`senpod.done.${id}`, true);
  recentSet(epById(id), 0);
  /* 自动播下一集 */
  const ep = epById(id);
  const { next } = epNeighbors(ep);
  updatePlayButtons();
  if (next) { playerLoad(next.id); }
  else refreshProgressUI();  // 最后一集播完:进度条归零,不再停在终点
}

function setSpeed(v) {
  LS.set("senpod.speed", v);
  if (S.audio) S.audio.playbackRate = v;
  $$(".pb-speed").forEach(b => b.textContent = fmtSpeed(v));
  const chip = $(".speed-chip", app);
  if (chip) { chip.dataset.speed = v; chip.textContent = fmtSpeed(v); }
}

function updatePlayButtons() {
  const playing = S.playing;
  const big = $(".big-play", app);
  if (big) {
    const activeHere = S.current === S.viewEp;
    big.innerHTML = playing && activeHere ? I.pause : I.play;
    big.classList.toggle("paused", !(playing && activeHere));
  }
  const pb = $("#pb-play");
  if (pb) pb.innerHTML = playing ? I.pause : I.play;
  const sm = $("#sheet-play");
  if (sm) sm.innerHTML = playing ? I.pause : I.play;
}

/* ---------- 迷你播放器 + 展开面板 ---------- */
function buildPlayerDom() {
  $("#player-root").innerHTML = `
    <div class="player-bar" id="player-bar" hidden>
      <div class="pb-progress" id="pb-progress"></div>
      <div class="pb-inner">
        <button class="stamp pb-stamp" id="pb-stamp" aria-label="展开播放面板"></button>
        <div class="pb-title" id="pb-title">
          <strong id="pb-name">—</strong>
          <small id="pb-sub">—</small>
        </div>
        <button class="pb-speed pb-speed" id="pb-speed" aria-label="切换倍速">1.0×</button>
        <button class="pb-btn ghost" id="pb-play" aria-label="播放或暂停"></button>
      </div>
    </div>
    <div class="sheet-backdrop" id="sheet-backdrop"></div>
    <div class="sheet" id="sheet" role="dialog" aria-label="播放面板">
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <span class="stamp" id="sheet-stamp"></span>
        <div style="min-width:0">
          <strong id="sheet-name">—</strong>
          <small id="sheet-sub">—</small>
        </div>
      </div>
      <input class="sheet-slider" id="sheet-slider" type="range" min="0" max="600" step="1" value="0" aria-label="播放进度">
      <div class="sheet-time"><span id="sheet-cur">00:00</span><span id="sheet-dur">00:00</span></div>
      <div class="sheet-controls">
        <button class="side" id="sheet-prev" aria-label="上一集">${I.prev}</button>
        <button class="side" id="sheet-back10" aria-label="后退10秒">${I.back10}</button>
        <button class="main" id="sheet-play" aria-label="播放或暂停"></button>
        <button class="side" id="sheet-fwd10" aria-label="前进10秒">${I.fwd10}</button>
        <button class="side" id="sheet-next" aria-label="下一集">${I.next}</button>
      </div>
      <div class="sheet-chips">
        <button class="chip speed-chip-sheet" id="sheet-speed">1.0×</button>
        <button class="chip" id="sheet-voice" hidden aria-label="切换声音"></button>
        <a class="chip" id="sheet-open-ep" href="#/">打开文稿</a>
      </div>
    </div>
  `;
  const bar = $("#player-bar");
  $("#pb-play").addEventListener("click", () => { if (S.current) playerToggle(S.current); });
  $("#pb-speed").addEventListener("click", () => {
    const cur = S.audio ? S.audio.playbackRate : speedGet();
    setSpeed(SPEEDS[(SPEEDS.indexOf(cur) + 1) % SPEEDS.length]);
  });
  $("#pb-stamp").addEventListener("click", openSheet);
  $("#pb-title").addEventListener("click", openSheet);
  $("#sheet-backdrop").addEventListener("click", closeSheet);
  $("#sheet-play").addEventListener("click", () => { if (S.current) playerToggle(S.current); });
  $("#sheet-speed").addEventListener("click", () => {
    const cur = S.audio ? S.audio.playbackRate : speedGet();
    setSpeed(SPEEDS[(SPEEDS.indexOf(cur) + 1) % SPEEDS.length]);
  });
  $("#sheet-voice").addEventListener("click", () => {
    if (!S.current) return;
    const ep = epById(S.current);
    const vs = voicesOf(ep);
    const next = vs[(vs.findIndex(v => v.id === curVoice(ep).id) + 1) % vs.length];
    switchVoice(S.current, next.id);
  });
  $("#sheet-back10").addEventListener("click", () => { if (S.audio) S.audio.currentTime = Math.max(0, S.audio.currentTime - 10); });
  $("#sheet-fwd10").addEventListener("click", () => { if (S.audio) S.audio.currentTime = Math.min(epDur(S.current), S.audio.currentTime + 10); });
  $("#sheet-prev").addEventListener("click", () => { const ep = epById(S.current); const p = epNeighbors(ep).prev; if (p) playerLoad(p.id); });
  $("#sheet-next").addEventListener("click", () => { const ep = epById(S.current); const n = epNeighbors(ep).next; if (n) playerLoad(n.id); });
  bindSeekSlider($("#sheet-slider"), null);  // 面板始终跟随 S.current
  /* 拖动结束的全局兜底:触屏/鼠标移出滑条松手时 change 可能缺失或滞后 */
  const scrubEnd = () => {
    if (!S.scrubbing) return;
    const slider = S.scrubSlider;
    endScrub();
    commitScrub(slider);
    setTimeout(refreshProgressUI, 0);
  };
  window.addEventListener("pointerup", scrubEnd);
  window.addEventListener("pointercancel", scrubEnd);
  bar.hidden = false;
  return bar;
}

function syncPlayerBar() {
  const bar = $("#player-bar") || buildPlayerDom();
  if (!S.current) { bar.classList.remove("show"); return; }
  const ep = epById(S.current);
  const ch = chapterOf(ep);
  const label = epWorldLabel(ep);
  /* 显示位置:换源挂起的 seek 优先;currentTime 为 0 时必须显示 0,不能回退到旧保存位置 */
  const t0 = (S.pendingSeek != null && S.pendingSeekToken === S.srcToken)
    ? S.pendingSeek
    : (S.audio && isFinite(S.audio.currentTime) ? S.audio.currentTime : posOf(ep.id));
  $("#pb-stamp").textContent = label;
  $("#pb-stamp").dataset.len = String([...label].length);
  $("#pb-name").textContent = ep.title;
  $("#pb-sub").textContent = `${ch ? ch.title + " · " : ""}听到 ${fmtTime(t0)} / ${fmtTime(durOf(S.current))}`;
  $("#sheet-stamp").textContent = label;
  $("#sheet-stamp").dataset.len = String([...label].length);
  $("#sheet-name").textContent = ep.title;
  $("#sheet-sub").textContent = `${ch ? ch.title + " · " : ""}${ep.points || ""}`;
  $("#sheet-open-ep").setAttribute("href", `#/episode/${ep.id}`);
  const slider = $("#sheet-slider");
  slider.max = Math.floor(durOf(S.current));
  slider.value = Math.floor(t0);
  $("#sheet-dur").textContent = fmtTime(durOf(S.current));
  const sv = $("#sheet-voice");
  const vs = voicesOf(ep);
  if (vs.length > 1) {
    sv.hidden = false;
    sv.innerHTML = `${I.mic.replace('width="24"', 'width="15" height="15"')} ${esc(curVoice(ep).label)}`;
  } else sv.hidden = true;
  $("#sheet-speed").textContent = fmtSpeed(S.audio ? S.audio.playbackRate : speedGet());
  $("#pb-speed").textContent = fmtSpeed(S.audio ? S.audio.playbackRate : speedGet());
  bar.classList.add("show");
  updatePlayButtons();
}

function openSheet() {
  if (!S.current) return;
  syncPlayerBar();
  $("#sheet").classList.add("show");
  $("#sheet-backdrop").classList.add("show");
}
function closeSheet() {
  $("#sheet").classList.remove("show");
  $("#sheet-backdrop").classList.remove("show");
}

/* ---------- 锁屏 / 耳机控制 ---------- */
function setMediaSession() {
  if (!("mediaSession" in navigator) || !S.current) return;
  const ep = epById(S.current);
  const ch = chapterOf(ep);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: ep.title,
    artist: ch ? ch.title : "简听大学",
    album: "简听大学 · " + course().title,
    artwork: [
      { src: "assets/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "assets/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  });
  try {
    navigator.mediaSession.setActionHandler("play", () => S.audio.play());
    navigator.mediaSession.setActionHandler("pause", () => S.audio.pause());
    navigator.mediaSession.setActionHandler("previoustrack", () => { const p = epNeighbors(ep).prev; if (p) playerLoad(p.id); });
    navigator.mediaSession.setActionHandler("nexttrack", () => { const n = epNeighbors(ep).next; if (n) playerLoad(n.id); });
    navigator.mediaSession.setActionHandler("seekbackward", () => { S.audio.currentTime = Math.max(0, S.audio.currentTime - 10); });
    navigator.mediaSession.setActionHandler("seekforward", () => { S.audio.currentTime = Math.min(epDur(S.current), S.audio.currentTime + 10); });
  } catch {}
}

/* ---------- 离线缓存 ---------- */
async function cacheAudio(ep, onProgress) {
  const res = await fetch(curVoice(ep).audio, { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const total = Number(res.headers.get("content-length")) || ep.duration * 20000;
  if (!res.body) { await res.blob(); onProgress(100); return; }
  const reader = res.body.getReader();
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    onProgress(Math.min(100, Math.round(received / total * 100)));
  }
  onProgress(100);
}

/* ---------- 启动 ---------- */
async function boot() {
  try {
    const res = await fetch("data/episodes.json");
    DATA = await res.json();
  } catch {
    app.innerHTML = `<div class="boot-note">目录加载失败——检查网络后刷新。</div>`;
    return;
  }
  /* 章名去掉「第X章」前缀:章序已由 WORLD 标签表达,
     否则会出现「WORLD 1 第一章 水稻病害」这种同一件事数两遍的排版 */
  (DATA.courses || []).forEach(c => (c.chapters || []).forEach(ch => {
    ch.title = String(ch.title || "").replace(/^第[〇零一二三四五六七八九十百\d]+\s*章[\s·、,，:：\-—]*/, "").trim() || ch.title;
  }));
  buildPlayerDom();
  /* 玻璃透明度滑条:45%~100%(再透小字就压不住插画),越透磨砂越强;选择记 localStorage */
  const gr = document.getElementById("glassRange");
  if (gr) {
    const gv = document.getElementById("glassVal");
    const applyGlass = () => {
      const v = Number(gr.value);
      const a = 0.45 + ((v - 45) / 55) * 0.55;
      const s = document.documentElement.style;
      s.setProperty("--glass", `rgba(255,255,255,${a.toFixed(2)})`);
      s.setProperty("--glass-blur", (1 + (1 - a) * 8).toFixed(1) + "px");
      if (gv) gv.textContent = Math.round(a * 100) + "%";
      LS.set("senpod.glass", v);
    };
    const saved = LS.get("senpod.glass");
    if (typeof saved === "number" && saved >= 45 && saved <= 100) gr.value = saved;
    gr.addEventListener("input", applyGlass);
    applyGlass();
  }
  window.addEventListener("hashchange", () => { render(); closeSheet(); });
  initBackButton();
  render();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

boot();
