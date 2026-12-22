// js/tierlist.js
import { CLONE_META } from "./clone-meta.js";

/* ============================================================
   Constants & State
   ============================================================ */
const STORAGE_KEY = "bbmeta_tierlist";
const TIERS = ["S", "A", "B", "C", "D"];
const CLONE_IDS = Object.keys(CLONE_META);

/** @type {Record<string, string>} cloneId -> tier | 'unranked' */
let state = {};
let currentTab = "my"; // 'my' | 'community'
let draggedId = null;
let selectedCloneId = null;
let communityMap = null;
let communityRequest = null;
const cloneElements = new Map();

/* ============================================================
   DOM References
   ============================================================ */
const dropzones = [...document.querySelectorAll(".tier-dropzone")];
const dropzoneByTier = new Map(
  dropzones.map((dropzone) => [dropzone.dataset.tier, dropzone]),
);
const pool = document.getElementById("clonePool");
const submitBtn = document.getElementById("submitBtn");
const resetBtn = document.getElementById("resetBtn");
const tabs = [...document.querySelectorAll(".tier-tab")];
const container = document.getElementById("tierlistContainer");
const notification = document.getElementById("notification-container");
let notificationTimer;

/* ============================================================
   Helpers
   ============================================================ */
function showNotification(msg, duration = 2800) {
  if (!notification) return;
  notification.textContent = msg;
  notification.classList.add("show");
  clearTimeout(notificationTimer);
  notificationTimer = setTimeout(
    () => notification.classList.remove("show"),
    duration,
  );
}

function getCloneImage(id) {
  const meta = CLONE_META[id];
  return meta && meta.file ? `assets/clones/${meta.file}` : "";
}

function createCloneElement(cloneId) {
  const meta = CLONE_META[cloneId];
  const el = document.createElement("div");
  el.className = "clone-item";
  el.dataset.cloneId = cloneId;
  el.draggable = currentTab !== "community";
  el.title = meta?.name || meta?.file || cloneId;

  const img = document.createElement("img");
  img.src = getCloneImage(cloneId);
  img.alt = meta?.name || cloneId;
  img.loading = "lazy";
  img.decoding = "async";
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
  renderTierMap(state);
}

function renderTierMap(tierMap) {
  const fragments = new Map(
    [...dropzoneByTier.keys(), "unranked"].map((tier) => [
      tier,
      document.createDocumentFragment(),
    ]),
  );

  for (const id of CLONE_IDS) {
    let el = cloneElements.get(id);
    if (!el) {
      el = createCloneElement(id);
      cloneElements.set(id, el);
    }
    el.draggable = currentTab !== "community";
    const tier = fragments.has(tierMap[id]) ? tierMap[id] : "unranked";
    fragments.get(tier).appendChild(el);
  }

  for (const [tier, dropzone] of dropzoneByTier) {
    dropzone.replaceChildren(fragments.get(tier));
  }
  pool.replaceChildren(fragments.get("unranked"));
  clearSelection();
}

function clearSelection() {
  if (selectedCloneId) {
    cloneElements.get(selectedCloneId)?.classList.remove("selected");
  }
  selectedCloneId = null;
}

function moveClone(cloneId, dropzone) {
  const el = cloneElements.get(cloneId);
  if (!el || !dropzone) return;

  state[cloneId] = dropzone.dataset.tier || "unranked";
  dropzone.appendChild(el);
  clearSelection();
  saveState();
}

/* ============================================================
   localStorage
   ============================================================ */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const stored = raw ? JSON.parse(raw) : {};
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      state = {};
      return;
    }
    const cloneIds = new Set(CLONE_IDS);
    state = Object.fromEntries(
      Object.entries(stored).filter(
        ([id, tier]) =>
          cloneIds.has(id) && (tier === "unranked" || TIERS.includes(tier)),
      ),
    );
  } catch {
    state = {};
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function resetState() {
  state = {};
  clearSelection();
  saveState();
  renderFromState();
  showNotification("Tier list reset.");
}

/* ============================================================
   Drag & Drop and tap interactions
   ============================================================ */
function setupDropzones() {
  const targets = [...dropzones, pool];
  for (const dropzone of targets) {
    dropzone.addEventListener("dragover", (event) => {
      if (currentTab === "community") return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      dropzone.classList.add("drag-over");
    });

    dropzone.addEventListener("dragleave", () =>
      dropzone.classList.remove("drag-over"),
    );

    dropzone.addEventListener("drop", (event) => {
      if (currentTab === "community") return;
      event.preventDefault();
      dropzone.classList.remove("drag-over");
      const cloneId = event.dataTransfer.getData("text/plain") || draggedId;
      if (cloneId) moveClone(cloneId, dropzone);
    });
  }

  const handleDragStart = (event) => {
    const item = event.target.closest(".clone-item");
    if (!item || currentTab === "community") {
      event.preventDefault();
      return;
    }
    draggedId = item.dataset.cloneId;
    item.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggedId);
    event.dataTransfer.setDragImage(
      item,
      Math.round(item.offsetWidth / 2),
      Math.round(item.offsetHeight / 2),
    );
  };
  const handleDragEnd = (event) => {
    event.target.closest(".clone-item")?.classList.remove("dragging");
    draggedId = null;
    for (const dropzone of targets) {
      dropzone.classList.remove("drag-over");
    }
  };

  for (const root of [container, pool]) {
    root.addEventListener("dragstart", handleDragStart);
    root.addEventListener("dragend", handleDragEnd);
    root.addEventListener("click", (event) => {
      if (currentTab === "community") return;
      const item = event.target.closest(".clone-item");
      if (item && root.contains(item)) {
        const id = item.dataset.cloneId;
        if (selectedCloneId === id) {
          clearSelection();
        } else {
          clearSelection();
          selectedCloneId = id;
          item.classList.add("selected");
        }
        return;
      }

      const dropzone =
        root === pool ? pool : event.target.closest(".tier-dropzone");
      if (dropzone && root.contains(dropzone) && selectedCloneId) {
        moveClone(selectedCloneId, dropzone);
      }
    });
  }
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
    clearSelection();

    if (currentTab === "community") {
      container.classList.add("community-mode");
      void loadCommunity();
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
  if (communityMap) {
    if (currentTab === "community") renderTierMap(communityMap);
    return;
  }
  if (communityRequest) return communityRequest;

  communityRequest = (async () => {
    try {
      const res = await fetch("/api/tierlist");
      if (!res.ok) throw new Error("Network error");
      const data = await res.json();
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("Invalid community tier list");
      }
      communityMap = data;
      if (currentTab === "community") renderTierMap(communityMap);
    } catch (err) {
      console.error("Failed to load community tier list:", err);
      showNotification("Could not load community consensus. Try again later.");
    } finally {
      communityRequest = null;
    }
  })();
  return communityRequest;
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
    communityMap = null;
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