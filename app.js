"use strict";
// Review page for a finished mp4 (HTML5 video player).
// Mirrors the main channel's preview page UX: frame-accurate position
// display, +-1f / +-10f stepping, seek-bar comment markers, comments in
// localStorage, export as "[m:ss.s / fN] text" lines for pasting into chat.
// Config (video file, fps, total frames, label, localStorage key,
// segment list) lives in config.js.

const CFG = window.PV_CONFIG || {};
const FPS = CFG.fps || 24;
const TOTAL = CFG.totalFrames || 1;
const LABEL = CFG.label || "";
const LS_KEY = CFG.lsKey || "pv-ep1-comments";
const SEGS = (Array.isArray(CFG.segments) ? CFG.segments : []).map((s) => {
  if (Array.isArray(s)) return s;
  if (s && typeof s === "object") return [(s.start || 0) / FPS, s.label || ""];
  return [0, ""];
});

const $ = (id) => document.getElementById(id);
const video = $("player");

const fmtTime = (frame) => {
  const totalSec = Math.max(0, frame) / FPS;
  const m = Math.floor(totalSec / 60);
  const s = totalSec - m * 60;
  const sStr = s < 10 ? `0${s.toFixed(1)}` : s.toFixed(1);
  return `${m}:${sStr}`;
};
const clampFrame = (f) => Math.min(TOTAL - 1, Math.max(0, Math.round(f)));

// ---- header ----
$("header-sub").textContent = `${LABEL}（${TOTAL}フレーム / ${fmtTime(TOTAL)}）`;
$("pos-total").textContent = `（全体 ${fmtTime(TOTAL - 1)} / f${TOTAL - 1}）`;
const seek = $("seek");
seek.max = String(TOTAL - 1);

// ---- frame tracking ----
// While playing, the displayed frame comes from the video clock. After a
// programmatic seek/step we know the exact target frame, so pin it until
// playback resumes (mp4 currentTime reporting can be off by a fraction of
// a frame depending on the browser).
let pinnedFrame = null;
let shownFrame = 0;

const frameFromClock = () =>
  clampFrame(Math.floor(video.currentTime * FPS + 1e-3));

const renderPosition = () => {
  const f = pinnedFrame !== null ? pinnedFrame : frameFromClock();
  if (f !== shownFrame) {
    shownFrame = f;
    $("pos-cur").textContent = `${fmtTime(f)} / f${f}`;
    if (document.activeElement !== seek) seek.value = String(f);
    renderSegs();
  }
};

if (typeof video.requestVideoFrameCallback === "function") {
  const onFrame = () => {
    renderPosition();
    video.requestVideoFrameCallback(onFrame);
  };
  video.requestVideoFrameCallback(onFrame);
} else {
  const loop = () => {
    renderPosition();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  video.addEventListener("seeked", renderPosition);
  video.addEventListener("timeupdate", renderPosition);
}

const seekTo = (f, pause) => {
  const target = clampFrame(f);
  if (pause) video.pause();
  pinnedFrame = target;
  // Seek to the middle of the target frame so the browser lands on it.
  video.currentTime = (target + 0.5) / FPS;
  shownFrame = -1;
  renderPosition();
};

const currentFrame = () =>
  pinnedFrame !== null ? pinnedFrame : frameFromClock();

// ---- transport controls ----
const btnPlay = $("btn-play");
const syncPlayBtn = () => {
  btnPlay.textContent = video.paused ? "▶ 再生" : "⏸ 一時停止";
};
video.addEventListener("play", () => {
  pinnedFrame = null;
  syncPlayBtn();
});
video.addEventListener("pause", syncPlayBtn);
video.addEventListener("ended", syncPlayBtn);
video.addEventListener("canplay", () => {
  $("video-loading").style.display = "none";
});

const togglePlay = () => {
  if (video.paused) video.play();
  else video.pause();
};
btnPlay.addEventListener("click", togglePlay);
video.addEventListener("click", togglePlay);
video.addEventListener("dblclick", () => {
  if (video.requestFullscreen) video.requestFullscreen();
});
document.addEventListener("keydown", (e) => {
  const t = e.target;
  if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.tagName === "SELECT")) return;
  if (e.code === "Space") {
    e.preventDefault();
    togglePlay();
  }
});

const step = (d) => seekTo(currentFrame() + d, true);
$("btn-m10").addEventListener("click", () => step(-10));
$("btn-m1").addEventListener("click", () => step(-1));
$("btn-p1").addEventListener("click", () => step(1));
$("btn-p10").addEventListener("click", () => step(10));
$("btn-top").addEventListener("click", () => seekTo(0, true));

const btnMute = $("btn-mute");
btnMute.addEventListener("click", () => {
  video.muted = !video.muted;
  btnMute.textContent = video.muted ? "🔇 解除" : "🔊 音声";
});
$("rate").addEventListener("change", (e) => {
  video.playbackRate = Number(e.target.value);
});
seek.addEventListener("input", () => seekTo(Number(seek.value), false));

// ---- segments (jump list; times in seconds in config.js) ----
const segBtns = [];
const renderSegs = () => {
  if (!segBtns.length) return;
  let active = -1;
  for (let i = 0; i < SEGS.length; i++) {
    if (shownFrame >= Math.round(SEGS[i][0] * FPS)) active = i;
  }
  segBtns.forEach((b, i) => b.classList.toggle("active", i === active));
};
{
  const wrap = $("segs");
  if (wrap && SEGS.length) {
    for (const [sec, name] of SEGS) {
      const b = document.createElement("button");
      b.className = "btn seg";
      const t = document.createElement("span");
      t.className = "seg-t";
      t.textContent = fmtTime(Math.round(sec * FPS));
      const n = document.createElement("span");
      n.textContent = name;
      b.append(t, n);
      b.addEventListener("click", () => seekTo(Math.round(sec * FPS), true));
      wrap.appendChild(b);
      segBtns.push(b);
    }
    renderSegs();
  }
}

// ---- comments (localStorage, same model as the main channel page) ----
const loadComments = () => {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c) => c && typeof c.frame === "number" && typeof c.text === "string"
    );
  } catch {
    return [];
  }
};
let comments = loadComments();
let pendingFrame = null;

const saveComments = () => {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(comments));
  } catch {
    /* storage full / private mode: keep in-memory only */
  }
};
const sortedComments = () =>
  [...comments].sort((a, b) => a.frame - b.frame || a.createdAt - b.createdAt);

const renderComments = () => {
  const sorted = sortedComments();
  const list = $("comment-list");
  list.textContent = "";
  for (const c of sorted) {
    const li = document.createElement("li");
    li.className = "comment-item";
    const stamp = document.createElement("button");
    stamp.className = "stamp";
    stamp.textContent = `${fmtTime(c.frame)} / f${c.frame}`;
    stamp.title = "この位置へジャンプ";
    stamp.addEventListener("click", () => seekTo(c.frame, true));
    const text = document.createElement("span");
    text.className = "comment-text";
    text.textContent = c.text;
    const del = document.createElement("button");
    del.className = "btn tiny danger";
    del.textContent = "削除";
    del.addEventListener("click", () => {
      comments = comments.filter((x) => x.id !== c.id);
      saveComments();
      renderComments();
    });
    li.append(stamp, text, del);
    list.appendChild(li);
  }
  $("comments-empty").style.display = sorted.length ? "none" : "";
  $("export-row").hidden = sorted.length === 0;

  const markers = $("seek-markers");
  markers.textContent = "";
  for (const c of sorted) {
    const b = document.createElement("button");
    b.className = "marker";
    b.style.left = `${(c.frame / (TOTAL - 1)) * 100}%`;
    b.title = `${fmtTime(c.frame)} / f${c.frame}: ${c.text}`;
    b.addEventListener("click", () => seekTo(c.frame, true));
    markers.appendChild(b);
  }
};

const draft = $("draft");
const btnAdd = $("btn-add");
draft.addEventListener("input", () => {
  btnAdd.disabled = !draft.value.trim();
});

$("btn-mark").addEventListener("click", () => {
  pendingFrame = currentFrame();
  $("pending-pos").textContent = `${fmtTime(pendingFrame)} / f${pendingFrame}`;
  $("pending").hidden = false;
  draft.focus();
});
$("btn-unmark").addEventListener("click", () => {
  pendingFrame = null;
  $("pending").hidden = true;
});
btnAdd.addEventListener("click", () => {
  const text = draft.value.trim();
  if (!text) return;
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    frame: clampFrame(pendingFrame !== null ? pendingFrame : currentFrame()),
    text,
    createdAt: Date.now(),
  };
  comments = [...comments, item];
  saveComments();
  renderComments();
  draft.value = "";
  btnAdd.disabled = true;
  pendingFrame = null;
  $("pending").hidden = true;
});

const exportText = () => {
  const sorted = sortedComments();
  const lines = sorted.map((c) => `[${fmtTime(c.frame)} / f${c.frame}] ${c.text}`);
  return [`確認コメント ${LABEL}（全${sorted.length}件）`, ...lines].join("\n");
};

const btnCopy = $("btn-copy");
btnCopy.addEventListener("click", async () => {
  const text = exportText();
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
  btnCopy.textContent = "コピーしました";
  window.setTimeout(() => {
    btnCopy.textContent = "全件コピー";
  }, 2000);
});
$("btn-download").addEventListener("click", () => {
  const blob = new Blob([exportText()], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `preview-comments-${LABEL}.txt`;
  a.click();
  URL.revokeObjectURL(url);
});
$("btn-clear").addEventListener("click", () => {
  if (window.confirm("コメントを全部消しますか？")) {
    comments = [];
    saveComments();
    renderComments();
  }
});

renderComments();
syncPlayBtn();
