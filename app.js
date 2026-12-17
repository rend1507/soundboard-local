const boardEl = document.getElementById("board");
const categoryBar = document.getElementById("categoryBar");
const categorySuggestions = document.getElementById("categorySuggestions");
const nameInput = document.getElementById("soundName");
const fileInput = document.getElementById("soundFile");
const categoryInput = document.getElementById("soundCategory");
const hotkeyInput = document.getElementById("soundHotkey");
const colorInput = document.getElementById("soundColor");
const filePicker = document.getElementById("filePicker");
const addBtn = document.getElementById("addBtn");
const stopAllBtn = document.getElementById("stopAllBtn");
const saveConfigBtn = document.getElementById("saveConfigBtn");
const playModeSelect = document.getElementById("playMode");
const masterVolumeInput = document.getElementById("masterVolume");
const masterMuteBtn = document.getElementById("masterMuteBtn");
const masterVolLabel = document.getElementById("masterVolLabel");

// Load global settings from sounds.js
let settings = {
  playMode: window.SOUNDBOARD_SETTINGS?.playMode === "wait" ? "wait" : "overlap",
  masterVolume: typeof window.SOUNDBOARD_SETTINGS?.masterVolume === "number"
    ? Math.min(1, Math.max(0, window.SOUNDBOARD_SETTINGS.masterVolume))
    : 1,
  masterMuted: Boolean(window.SOUNDBOARD_SETTINGS?.masterMuted)
};

// Load initial sounds from sounds.js
let sounds = Array.isArray(window.SOUNDBOARD_DATA)
  ? window.SOUNDBOARD_DATA.map((s) => ({
      name: s.name || "Untitled",
      file: s.file || "",
      hotkey: s.hotkey || "",
      loop: Boolean(s.loop),
      volume: typeof s.volume === "number" ? Math.min(1, Math.max(0, s.volume)) : 1,
      muted: Boolean(s.muted),
      category: (s.category || "").trim() || "General",
      color: s.color || "#00d4ff"
    }))
  : [];

let activeAudios = new Map(); // audio -> padIndex
let recordingIndex = null;
let recordingAddInput = false;
let activeCategory = "All";

// Sync master UI
function syncMasterUI() {
  playModeSelect.value = settings.playMode;
  masterVolumeInput.value = settings.masterVolume;
  masterVolLabel.textContent = settings.masterMuted
    ? "Mute"
    : `${Math.round(settings.masterVolume * 100)}%`;
  masterMuteBtn.textContent = settings.masterMuted || settings.masterVolume === 0 ? "🔇" : "🔊";
  masterMuteBtn.classList.toggle("muted", settings.masterMuted);
}

function getEffectiveVolume(sound) {
  if (settings.masterMuted || sound.muted) return 0;
  return Math.min(1, Math.max(0, sound.volume * settings.masterVolume));
}

function refreshActiveVolumes() {
  activeAudios.forEach((padIdx, audio) => {
    const s = sounds[padIdx];
    if (s) audio.volume = getEffectiveVolume(s);
  });
}

playModeSelect.addEventListener("change", () => {
  settings.playMode = playModeSelect.value;
});

masterVolumeInput.addEventListener("input", () => {
  settings.masterVolume = parseFloat(masterVolumeInput.value);
  if (settings.masterVolume > 0 && settings.masterMuted) {
    settings.masterMuted = false;
  }
  syncMasterUI();
  refreshActiveVolumes();
});

masterMuteBtn.addEventListener("click", () => {
  settings.masterMuted = !settings.masterMuted;
  syncMasterUI();
  refreshActiveVolumes();
});

function formatHotkey(e) {
  const ignoredKeys = new Set(["Control", "Meta", "Alt", "Shift"]);
  if (ignoredKeys.has(e.key)) return null;

  const parts = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.metaKey) parts.push("Cmd");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey && e.key.length > 1) {
    parts.push("Shift");
  } else if (e.shiftKey && /^[a-zA-Z]$/.test(e.key) && (e.ctrlKey || e.metaKey || e.altKey)) {
    parts.push("Shift");
  }

  let keyName = e.key;
  if (keyName === " ") keyName = "Space";
  else if (keyName.length === 1) keyName = keyName.toUpperCase();

  parts.push(keyName);
  return parts.join("+");
}

function renderCategories() {
  const categories = [...new Set(sounds.map((s) => s.category || "General"))].sort();

  // Keep datalist updated for easy adding
  categorySuggestions.innerHTML = "";
  categories.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat;
    categorySuggestions.appendChild(opt);
  });

  if (activeCategory !== "All" && !categories.includes(activeCategory)) {
    activeCategory = "All";
  }

  categoryBar.innerHTML = "";
  ["All", ...categories].forEach((cat) => {
    const btn = document.createElement("button");
    btn.className = "cat-tab" + (activeCategory === cat ? " active" : "");
    const count = cat === "All"
      ? sounds.length
      : sounds.filter((s) => (s.category || "General") === cat).length;
    btn.textContent = `${cat} (${count})`;
    btn.addEventListener("click", () => {
      activeCategory = cat;
      renderBoard();
    });
    categoryBar.appendChild(btn);
  });
}

function updatePadPlayingState(index) {
  const padEl = boardEl.querySelector(`.pad[data-index="${index}"]`);
  if (!padEl) return;
  const isPlaying = [...activeAudios.values()].includes(index);
  padEl.classList.toggle("playing", isPlaying);
}

function renderBoard() {
  renderCategories();
  boardEl.innerHTML = "";

  const visible = sounds
    .map((sound, index) => ({ sound, index }))
    .filter(({ sound }) => activeCategory === "All" || (sound.category || "General") === activeCategory);

  if (visible.length === 0) {
    boardEl.innerHTML = `<div class="empty">No sounds in this category. Add one above or switch tabs.</div>`;
    return;
  }

  visible.forEach(({ sound, index }) => {
    const pad = document.createElement("div");
    pad.className = "pad" + (sound.muted ? " muted-pad" : "");
    pad.dataset.index = index;
    pad.style.setProperty("--pad-color", sound.color || "#00d4ff");

    if ([...activeAudios.values()].includes(index)) {
      pad.classList.add("playing");
    }

    // Hotkey Badge
    const hotkeyBtn = document.createElement("button");
    const isListening = recordingIndex === index;
    hotkeyBtn.className =
      "pad-hotkey" +
      (isListening ? " listening" : !sound.hotkey ? " unset" : "");
    hotkeyBtn.title = "Click to change hotkey";
    hotkeyBtn.textContent = isListening
      ? "Press key..."
      : sound.hotkey || "+ Key";
    hotkeyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      recordingAddInput = false;
      hotkeyInput.classList.remove("recording");
      recordingIndex = recordingIndex === index ? null : index;
      renderBoard();
    });

    // Top-right: Color picker dot + Remove button
    const topRight = document.createElement("div");
    topRight.className = "pad-top-right";

    const colorDot = document.createElement("input");
    colorDot.type = "color";
    colorDot.className = "pad-color-dot";
    colorDot.value = sound.color || "#00d4ff";
    colorDot.title = "Change pad color tag";
    colorDot.addEventListener("click", (e) => e.stopPropagation());
    colorDot.addEventListener("input", (e) => {
      sound.color = e.target.value;
      pad.style.setProperty("--pad-color", sound.color);
    });

    const removeBtn = document.createElement("button");
    removeBtn.className = "pad-remove";
    removeBtn.title = "Remove sound";
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      stopPad(index);
      if (recordingIndex === index) recordingIndex = null;
      sounds.splice(index, 1);
      renderBoard();
    });

    topRight.append(colorDot, removeBtn);

    const catTag = document.createElement("div");
    catTag.className = "pad-cat";
    catTag.textContent = sound.category || "General";

    const title = document.createElement("div");
    title.className = "pad-name";
    title.textContent = sound.name;

    const path = document.createElement("div");
    path.className = "pad-file";
    path.textContent = sound.file;

    // Controls: Volume slider, Mute toggle & Loop toggle
    const controls = document.createElement("div");
    controls.className = "pad-controls";
    controls.addEventListener("click", (e) => e.stopPropagation());

    const volRow = document.createElement("div");
    volRow.className = "pad-vol-row";

    const muteBtn = document.createElement("button");
    muteBtn.className = "icon-btn" + (sound.muted ? " muted" : "");
    muteBtn.title = "Mute/Unmute this pad";
    muteBtn.textContent = sound.muted || sound.volume === 0 ? "🔇" : "🔊";

    const volSlider = document.createElement("input");
    volSlider.type = "range";
    volSlider.min = "0";
    volSlider.max = "1";
    volSlider.step = "0.01";
    volSlider.value = sound.volume;

    const volPct = document.createElement("span");
    volPct.className = "pad-vol-pct";
    volPct.textContent = sound.muted ? "0%" : `${Math.round(sound.volume * 100)}%`;

    const syncPadVolUI = () => {
      muteBtn.textContent = sound.muted || sound.volume === 0 ? "🔇" : "🔊";
      muteBtn.classList.toggle("muted", sound.muted);
      pad.classList.toggle("muted-pad", sound.muted);
      volPct.textContent = sound.muted ? "0%" : `${Math.round(sound.volume * 100)}%`;
      activeAudios.forEach((padIdx, audio) => {
        if (padIdx === index) audio.volume = getEffectiveVolume(sound);
      });
    };

    muteBtn.addEventListener("click", () => {
      sound.muted = !sound.muted;
      syncPadVolUI();
    });

    volSlider.addEventListener("input", () => {
      sound.volume = parseFloat(volSlider.value);
      if (sound.volume > 0 && sound.muted) sound.muted = false;
      syncPadVolUI();
    });

    volRow.append(muteBtn, volSlider, volPct);

    const loopBtn = document.createElement("button");
    loopBtn.className = "pad-loop" + (sound.loop ? " active" : "");
    loopBtn.title = "Toggle loop for this sound";
    loopBtn.textContent = sound.loop ? "Loop: ON" : "Loop: OFF";
    loopBtn.addEventListener("click", () => {
      sound.loop = !sound.loop;
      loopBtn.classList.toggle("active", sound.loop);
      loopBtn.textContent = sound.loop ? "Loop: ON" : "Loop: OFF";
      activeAudios.forEach((padIdx, audio) => {
        if (padIdx === index) audio.loop = sound.loop;
      });
    });

    controls.append(volRow, loopBtn);

    pad.addEventListener("click", () => playSound(index));

    pad.append(hotkeyBtn, topRight, catTag, title, path, controls);
    boardEl.appendChild(pad);
  });
}

function stopPad(index) {
  for (const [audio, padIdx] of activeAudios.entries()) {
    if (padIdx === index) {
      audio.pause();
      audio.currentTime = 0;
      activeAudios.delete(audio);
    }
  }
  updatePadPlayingState(index);
}

function playSound(index) {
  const sound = sounds[index];
  if (!sound) return;

  // Toggle off if looping pad is already playing
  if (sound.loop && [...activeAudios.values()].includes(index)) {
    stopPad(index);
    return;
  }

  // Global "Wait until end" mode
  if (settings.playMode === "wait" && activeAudios.size > 0) {
    return;
  }

  const audio = new Audio(sound.file);
  audio.loop = sound.loop;
  audio.volume = getEffectiveVolume(sound);
  activeAudios.set(audio, index);
  updatePadPlayingState(index);

  const cleanup = () => {
    activeAudios.delete(audio);
    updatePadPlayingState(index);
  };

  audio.addEventListener("ended", cleanup);
  audio.addEventListener("error", () => {
    cleanup();
    alert(`Could not load audio file:\n${sound.file}\n\nMake sure the file exists inside your folder.`);
  });

  audio.play().catch(cleanup);
}

stopAllBtn.addEventListener("click", () => {
  activeAudios.forEach((_, audio) => {
    audio.pause();
    audio.currentTime = 0;
  });
  activeAudios.clear();
  document.querySelectorAll(".pad.playing").forEach((el) => el.classList.remove("playing"));
});

hotkeyInput.addEventListener("click", () => {
  recordingIndex = null;
  recordingAddInput = true;
  hotkeyInput.classList.add("recording");
  hotkeyInput.placeholder = "Press any key...";
  renderBoard();
});

hotkeyInput.addEventListener("blur", () => {
  recordingAddInput = false;
  hotkeyInput.classList.remove("recording");
  hotkeyInput.placeholder = "Hotkey (click & press)";
});

document.addEventListener("keydown", (e) => {
  if (recordingIndex !== null) {
    e.preventDefault();
    if (e.key === "Escape") {
      recordingIndex = null;
      renderBoard();
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      sounds[recordingIndex].hotkey = "";
      recordingIndex = null;
      renderBoard();
      return;
    }
    const combo = formatHotkey(e);
    if (!combo) return;

    sounds[recordingIndex].hotkey = combo;
    recordingIndex = null;
    renderBoard();
    return;
  }

  if (recordingAddInput) {
    e.preventDefault();
    if (e.key === "Escape") {
      hotkeyInput.blur();
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      hotkeyInput.value = "";
      hotkeyInput.blur();
      return;
    }
    const combo = formatHotkey(e);
    if (!combo) return;

    hotkeyInput.value = combo;
    hotkeyInput.blur();
    return;
  }

  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

  const pressed = formatHotkey(e);
  if (!pressed) return;

  const matchIndex = sounds.findIndex(
    (s) => s.hotkey && s.hotkey.toLowerCase() === pressed.toLowerCase()
  );

  if (matchIndex !== -1) {
    e.preventDefault();
    playSound(matchIndex);
  }
});

filePicker.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;

  if (!nameInput.value.trim()) {
    nameInput.value = file.name.replace(/\.[^/.]+$/, "");
  }
  fileInput.value = `sounds/${file.name}`;
  filePicker.value = "";
});

addBtn.addEventListener("click", () => {
  const name = nameInput.value.trim();
  const file = fileInput.value.trim();
  const category = categoryInput.value.trim() || "General";
  const hotkey = hotkeyInput.value.trim();
  const color = colorInput.value || "#00d4ff";

  if (!name || !file) {
    alert("Please enter both a button name and a file path.");
    return;
  }

  sounds.push({
    name,
    file,
    hotkey,
    loop: false,
    volume: 1,
    muted: false,
    category,
    color
  });

  nameInput.value = "";
  fileInput.value = "";
  hotkeyInput.value = "";
  renderBoard();
});

// Saves global settings and all sound pads into sounds.js
saveConfigBtn.addEventListener("click", () => {
  const content =
    "window.SOUNDBOARD_SETTINGS = " +
    JSON.stringify(settings, null, 2) +
    ";\n\n" +
    "window.SOUNDBOARD_DATA = " +
    JSON.stringify(sounds, null, 2) +
    ";\n";

  const blob = new Blob([content], { type: "application/javascript" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = "sounds.js";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
});

syncMasterUI();
renderBoard();
