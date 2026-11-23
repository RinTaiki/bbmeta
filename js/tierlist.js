// js/tierlist.js
import { CLONE_META } from "./clone-meta.js";

/* ============================================================
   Constants & State
   ============================================================ */
const STORAGE_KEY = "bbmeta_tierlist";
const TIERS = ["S", "A", "B", "C", "D"];

/** @type {Record<string, string>} cloneId -> tier | 'unranked' */
let state = {};
let currentTab = "my"; // 'my' | 'community'
let draggedId = null;
let selectedCloneId = null;

/* ============================================================
   DOM References
   ============================================================ */
const dropzones = document.querySelectorAll(".tier-dropzone");
const pool = document.getElementById("clonePool");
const submitBtn = document.getElementById("submitBtn");
const resetBtn = document.getElementById("resetBtn");
const tabs = document.querySelectorAll(".tier-tab");
const container = document.getElementById("tierlistContainer");

/* ============================================================
   Helpers
   ============================================================ */
function showNotification(msg, duration = 2800) {
  const el = document.getElementById("notification-container");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showNotification._t);
  showNotification._t = setTimeout(() => el.classList.remove("show"), duration);
}

function getCloneIds() {
  return Object.keys(CLONE_META || {});
}

function getCloneImage(id) {
  const meta = CLONE_META[id];
  return meta && meta.file ? `assets/clones/${meta.file}` : "";
}

function createCloneElement(cloneId) {
  const el = document.createElement("div");
  el.className = "clone-item";
  el.dataset.cloneId = cloneId;
  el.draggable = true;
  el.title = CLONE_META[cloneId]?.file || cloneId;

  const img = document.createElement("img");
  img.src = getCloneImage(cloneId);
  img.alt = cloneId;
  img.loading = "lazy";
  img.onerror = () => {
    img.style.display = "none";
    el.textContent = cloneId.slice(0, 2).toUpperCase();
    el.style.fontSize = "0.7rem";
    el.style.color = "var(--color-text-muted)";
    el.style.fontWeight = "700";
  };

  el.appendChild(img);
  return el;
}

/* ============================================================
   Rendering
   ============================================================ */
function renderFromState() {
  dropzones.forEach((dz) => (dz.innerHTML = ""));
  pool.innerHTML = "";

  getCloneIds().forEach((id) => {
    const tier = state[id] || "unranked";
    const el = createCloneElement(id);

    if (tier === "unranked") {
      pool.appendChild(el);
    } else {
      const dz = document.querySelector(`.tier-dropzone[data-tier="${tier}"]`);
      if (dz) dz.appendChild(el);
    }
  });

  attachDragListeners();
  attachTouchListeners();
}

/* ============================================================
   localStorage
   ============================================================ */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    state = raw ? JSON.parse(raw) : {};
  } catch {
    state = {};
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function resetState() {
  state = {};
  saveState();
  renderFromState();
  showNotification("Tier list reset.");
}

/* ============================================================
   Drag & Drop (HTML5)
   ============================================================ */
function attachDragListeners() {
  document.querySelectorAll(".clone-item").forEach((item) => {
    if (item._dragBound) return;
    item._dragBound = true;

    item.addEventListener("dragstart", (e) => {
      if (currentTab === "community") {
        e.preventDefault();
        return;
      }
      draggedId = item.dataset.cloneId;
      item.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", draggedId);
    });

    item.addEventListener("dragend", () => {
      item.classList.remove("dragging");
      draggedId = null;
      document.querySelectorAll(".drag-over").forEach((el) => el.classList.remove("drag-over"));
    });
  });
}

function setupDropzones() {
  [...dropzones, pool].forEach((dz) => {
    if (dz._dropBound) return;
    dz._dropBound = true;

    dz.addEventListener("dragover", (e) => {
      if (currentTab === "community") return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      dz.classList.add("drag-over");
    });

    dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));

    dz.addEventListener("drop", (e) => {
      if (currentTab === "community") return;
      e.preventDefault();
      dz.classList.remove("drag-over");

      const cloneId = e.dataTransfer.getData("text/plain") || draggedId;
      if (!cloneId) return;

      state[cloneId] = dz.dataset.tier || "unranked";
      saveState();
      renderFromState();
    });
  });
}

/* ============================================================
   Touch / Tap Support
   ============================================================ */
function attachTouchListeners() {
  document.querySelectorAll(".clone-item").forEach((item) => {
    if (item._tapBound) return;
    item._tapBound = true;

    item.addEventListener("click", () => {
      if (currentTab === "community") return;
      const id = item.dataset.cloneId;

      if (selectedCloneId === id) {
        item.classList.remove("selected");
        selectedCloneId = null;
        return;
      }

      document.querySelectorAll(".clone-item.selected").forEach((el) => el.classList.remove("selected"));
      selectedCloneId = id;
      item.classList.add("selected");
    });
  });

  [...dropzones, pool].forEach((dz) => {
    if (dz._tapBound) return;
    dz._tapBound = true;

    dz.addEventListener("click", (e) => {
      if (currentTab === "community") return;
      if (!selectedCloneId) return;
      if (e.target.closest(".clone-item")) return;

      state[selectedCloneId] = dz.dataset.tier || "unranked";
      saveState();
      selectedCloneId = null;
      renderFromState();
    });
  });
}

/* ============================================================
   Tabs
   ============================================================ */
tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const target = tab.dataset.tab;
    if (target === currentTab) return;

    tabs.forEach((t) => t.classList.toggle("active", t === tab));
    currentTab = target;

    if (currentTab === "community") {
      container.classList.add("community-mode");
      loadCommunity();
    } else {
      container.classList.remove("community-mode");
      renderFromState();
    }
  });
});

/* ============================================================
   Community Consensus
   ============================================================ */
async function loadCommunity() {
  try {
    const res = await fetch("/api/tierlist");
    if (!res.ok) throw new Error("Network error");
    const communityMap = await res.json();

    dropzones.forEach((dz) => (dz.innerHTML = ""));
    pool.innerHTML = "";

    getCloneIds().forEach((id) => {
      const tier = communityMap[id] || "unranked";
      const el = createCloneElement(id);

      if (tier === "unranked") {
        pool.appendChild(el);
      } else {
        const dz = document.querySelector(`.tier-dropzone[data-tier="${tier}"]`);
        if (dz) dz.appendChild(el);
      }
    });
  } catch (err) {
    console.error("Failed to load community tier list:", err);
    showNotification("Could not load community consensus. Try again later.");
  }
}

/* ============================================================
   Submit
   ============================================================ */
async function submitVotes() {
  const votes = Object.entries(state)
    .filter(([, tier]) => tier !== "unranked")
    .map(([cloneId, tier]) => ({ cloneId, tier }));

  if (votes.length === 0) {
    showNotification("Rank at least one clone before submitting.");
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Submitting…";

  try {
    const res = await fetch("/api/tierlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ votes }),
    });

    if (!res.ok) throw new Error("Submit failed");
    showNotification("✅ Votes submitted! Thanks for contributing.");
  } catch (err) {
    console.error(err);
    showNotification("❌ Submission failed. Please try again.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Submit to Community";
  }
}

/* ============================================================
   Init
   ============================================================ */
function init() {
  loadState();
  renderFromState();
  setupDropzones();

  submitBtn.addEventListener("click", submitVotes);
  resetBtn.addEventListener("click", resetState);
}

init();