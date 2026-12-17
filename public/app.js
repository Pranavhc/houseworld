const elements = {
  globe: document.querySelector("#globe"),
  loadingScreen: document.querySelector("#loading-screen"),
  themeToggle: document.querySelector("#theme-toggle"),
  clusterMenu: document.querySelector("#station-cluster-menu"),
  clusterCount: document.querySelector("#station-cluster-count"),
  clusterList: document.querySelector("#station-cluster-list"),
  clusterClose: document.querySelector("#station-cluster-close"),
  fallback: document.querySelector("#globe-fallback"),
  directoryTrigger: document.querySelector("#directory-trigger"),
  directory: document.querySelector("#station-directory"),
  directoryClose: document.querySelector("#directory-close"),
  directorySearch: document.querySelector("#directory-search"),
  directoryCountry: document.querySelector("#directory-country"),
  directoryCountryValue: document.querySelector("#directory-country-value"),
  directoryCountryOptions: document.querySelector("#directory-country-options"),
  directoryResults: document.querySelector("#directory-results"),
  directoryList: document.querySelector("#directory-list"),
  retryStation: document.querySelector("#retry-station"),
  nextStation: document.querySelector("#next-station"),
  playbackRecovery: document.querySelector("#playback-recovery"),
  announcer: document.querySelector("#announcer"),
  stationLocation: document.querySelector("#station-location"),
  stationName: document.querySelector("#station-name"),
  localTime: document.querySelector("#local-time"),
  trackTitle: document.querySelector("#track-title"),
  whoKnows: document.querySelector("#who-knows"),
  tune: document.querySelector("#tune-button"),
  locate: document.querySelector("#locate-button"),
  save: document.querySelector("#save-button"),
  volume: document.querySelector("#volume-slider"),
  volumeValue: document.querySelector("#volume-value"),
  savedStations: document.querySelector("#saved-stations"),
  savedSummaryCurrent: document.querySelector("#saved-summary-current"),
  savedCount: document.querySelector("#saved-count"),
  savedList: document.querySelector("#saved-list"),
  notice: document.querySelector("#notice"),
  audio: document.querySelector("#audio"),
  ambient: document.querySelector("#ambient-field"),
  playerState: document.querySelector("#player-state"),
  signalCoordinate: document.querySelector("#signal-coordinate"),
  stationTotal: document.querySelector("#station-total"),
};

let stations = [];
let directoryStations = [];
let directoryCountryOptions = [];
let selectedDirectoryCountry = "";
let countryTypeahead = "";
let countryTypeaheadTimer = null;
let savedStations = [];
let activeStation = null;
let globe = null;
let themeColors = {};
let metadataTimer = null;
let metadataGeneration = 0;
let streamWatchdog = null;
let streamGeneration = 0;
let playbackBlocked = false;
let bufferingAnnounced = false;
let lastAnnouncedTrack = "";
let localTimeTimer = null;
let densityFrame = null;
let lastDensityCellSize = null;
let currentStationPointRadius = 0.45;
let visibleStationPoints = [];
const handledStationClickEvents = new WeakSet();
let lastStationPointerAction = null;
let vantaEffect = null;
const savedStationsKey = "houseworld:saved-stations";
const themeStorageKey = "houseworld:theme";

function motionAllowed() {
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getStationPointColor(station) {
  return station.id === activeStation?.id || station.clusterCount > 1
    ? themeColors.globeActive
    : themeColors.globeInactive;
}

function createGlobeMaterial() {
  return new window.THREE.MeshPhongMaterial({
    color: themeColors.globeSurface,
    emissive: themeColors.globeSurface,
    emissiveIntensity: 0.06,
    shininess: 0,
  });
}

function initializeVanta() {
  if (!motionAllowed() || !window.VANTA?.NET || !window.THREE) return;

  try {
    vantaEffect = window.VANTA.NET({
      el: elements.ambient,
      THREE: window.THREE,
      color: Number.parseInt(themeColors.vantaColor.slice(1), 16),
      backgroundColor: Number.parseInt(themeColors.vantaBackground.slice(1), 16),
      points: window.innerWidth < 700 ? 5 : 8,
      maxDistance: 19,
      spacing: 23,
      showDots: false,
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      scale: 0.55,
      scaleMobile: 0.4,
    });
  } catch (error) {
    console.warn("Ambient motion could not be initialized:", error);
  }
}

function updateThemeColors() {
  const styles = getComputedStyle(document.documentElement);
  themeColors = {
    globeBackground: styles.getPropertyValue("--globe-background").trim(),
    globeSurface: styles.getPropertyValue("--globe-surface").trim(),
    globeAtmosphere: styles.getPropertyValue("--globe-atmosphere").trim(),
    globeActive: styles.getPropertyValue("--globe-active").trim(),
    globeInactive: styles.getPropertyValue("--globe-inactive").trim(),
    globeBorderCap: styles.getPropertyValue("--globe-border-cap").trim(),
    globeBorderSide: styles.getPropertyValue("--globe-border-side").trim(),
    globeBorderStroke: styles.getPropertyValue("--globe-border-stroke").trim(),
    vantaColor: styles.getPropertyValue("--vanta-color").trim(),
    vantaBackground: styles.getPropertyValue("--vanta-background").trim(),
  };

  if (globe) {
    const previousMaterial = globe.globeMaterial();
    globe.globeMaterial(createGlobeMaterial());
    previousMaterial?.dispose();
    globe
      .backgroundColor(themeColors.globeBackground)
      .atmosphereColor(themeColors.globeAtmosphere)
      .pointColor(getStationPointColor)
      .polygonCapColor(() => themeColors.globeBorderCap)
      .polygonSideColor(() => themeColors.globeBorderSide)
      .polygonStrokeColor(() => themeColors.globeBorderStroke);
  }

  if (vantaEffect) {
    vantaEffect.destroy();
    vantaEffect = null;
    initializeVanta();
  }
}

function setTheme(theme, persist = false) {
  document.documentElement.dataset.theme = theme;
  const nextTheme = theme === "dark" ? "light" : "dark";
  elements.themeToggle.firstElementChild.textContent = theme === "dark" ? "☼" : "☾";
  elements.themeToggle.setAttribute("aria-label", `Switch to ${nextTheme} mode`);
  elements.themeToggle.title = `Switch to ${nextTheme} mode`;
  document.querySelector('meta[name="theme-color"]').content =
    theme === "dark" ? "#050607" : "#ffffff";
  updateThemeColors();

  if (persist) {
    try {
      localStorage.setItem(themeStorageKey, theme);
    } catch (error) {
      console.warn("Theme preference could not be saved:", error);
      announce("Theme changed, but the preference could not be saved.");
    }
  }
}

function initializeTheme() {
  let savedTheme = null;
  try {
    const storedTheme = localStorage.getItem(themeStorageKey);
    if (storedTheme === "dark" || storedTheme === "light") savedTheme = storedTheme;
  } catch (error) {
    console.warn("Theme preference could not be loaded:", error);
  }
  const systemTheme = window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
  setTheme(savedTheme || systemTheme);

  elements.themeToggle.addEventListener("click", () => {
    const nextTheme =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    setTheme(nextTheme, true);
  });
}

function animateTuneChange() {
  if (!motionAllowed() || !window.gsap) return;
  const { gsap } = window;
  gsap.fromTo(
    [elements.stationLocation, elements.stationName, elements.localTime, elements.trackTitle],
    { autoAlpha: 0.35, y: 8 },
    { autoAlpha: 1, y: 0, duration: 0.42, stagger: 0.045, ease: "power2.out", overwrite: true },
  );
}

function initializeMotion() {
  initializeVanta();

  if (motionAllowed() && window.gsap) {
    window.gsap.fromTo(
      [".brand", ".topbar-center", ".status", ".globe-caption", ".globe-scale"],
      { autoAlpha: 0, y: -8 },
      { autoAlpha: 1, y: 0, duration: 0.75, stagger: 0.08, ease: "power2.out", delay: 0.15 },
    );
    window.gsap.fromTo(
      [".player", ".saved-stations", ".dashboard-foot"],
      { autoAlpha: 0, y: 16 },
      { autoAlpha: 1, y: 0, duration: 0.7, stagger: 0.1, ease: "power3.out", delay: 0.35 },
    );
  }
}

function announce(message, visibleMessage = message) {
  elements.notice.textContent = visibleMessage;
  elements.announcer.textContent = "";
  requestAnimationFrame(() => {
    elements.announcer.textContent = message;
  });
}

function clearLegacyHypeData() {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key === "houseworld:hype-user" || key?.startsWith("houseworld:hyped:")) {
        localStorage.removeItem(key);
      }
    }
  } catch (error) {
    console.warn("Legacy hype data could not be removed:", error);
  }
}

function formatTime(station) {
  try {
    return new Intl.DateTimeFormat([], {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: station.timezone,
    }).format(new Date());
  } catch {
    return "Local time unavailable";
  }
}

function stationLabel(station) {
  return [station.city, station.country].filter(Boolean).join(", ");
}

function updateLocalTime() {
  if (activeStation) {
    elements.localTime.textContent = formatTime(activeStation);
  }
}

function updateVolume() {
  const volume = Number(elements.volume.value);
  const percentage = Math.round(volume * 100);
  elements.audio.volume = volume;
  elements.volumeValue.textContent = `${percentage}%`;
  elements.volume.style.setProperty("--volume-fill", `${percentage}%`);
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

function setActiveStation(station) {
  hideStationClusterMenu();
  activeStation = station;
  playbackBlocked = false;
  bufferingAnnounced = false;
  lastAnnouncedTrack = "";
  elements.playbackRecovery.hidden = true;
  elements.stationLocation.textContent = stationLabel(station);
  elements.stationName.textContent = station.name;
  elements.localTime.textContent = formatTime(station);
  elements.trackTitle.textContent = "Listening for track info...";
  elements.playerState.textContent = "CONNECTING TO STREAM";
  elements.signalCoordinate.textContent =
    `${Math.abs(station.latitude).toFixed(2)}°${station.latitude >= 0 ? "N" : "S"}  ·  ` +
    `${Math.abs(station.longitude).toFixed(2)}°${station.longitude >= 0 ? "E" : "W"}`;
  elements.locate.disabled = false;
  elements.save.disabled = false;
  renderSavedStations();
  elements.whoKnows.hidden = true;
  announce(`Connecting to ${station.name}.`);

  globe.pointOfView(
    { lat: station.latitude, lng: station.longitude, altitude: 1.7 },
    850,
  );
  lastDensityCellSize = null;
  applyStationDensity();

  elements.audio.src = `/api/stream/${encodeURIComponent(station.id)}`;
  const playbackGeneration = ++streamGeneration;
  startPlayback(playbackGeneration);
  scheduleStreamWatchdog(playbackGeneration);
  clearTimeout(metadataTimer);
  clearInterval(localTimeTimer);
  const generation = ++metadataGeneration;
  animateTuneChange();
  updateMetadata(generation);
  updateLocalTime();
  localTimeTimer = setInterval(updateLocalTime, 30000);
}

function startPlayback(generation) {
  elements.audio.play().catch((error) => {
    if (generation !== streamGeneration) return;

    if (error.name === "NotAllowedError") {
      playbackBlocked = true;
      elements.playerState.textContent = "PLAYBACK NEEDS A TAP";
      elements.retryStation.textContent = "Start playback";
      elements.playbackRecovery.hidden = false;
      announce(
        "Playback is waiting for your permission. Choose Start playback.",
        "Playback needs permission. Choose Start playback.",
      );
      return;
    }

    handleStreamFailure(generation);
  });
}

function scheduleStreamWatchdog(generation) {
  clearTimeout(streamWatchdog);
  streamWatchdog = setTimeout(() => {
    if (
      generation === streamGeneration &&
      !elements.audio.paused &&
      elements.audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
    ) {
      handleStreamFailure(generation);
    }
  }, 20000);
}

function handleStreamFailure(generation) {
  if (generation !== streamGeneration) return;
  if (!elements.playbackRecovery.hidden && !playbackBlocked) return;

  clearTimeout(streamWatchdog);
  bufferingAnnounced = false;
  playbackBlocked = false;
  elements.playerState.textContent = "STREAM UNAVAILABLE";
  elements.playbackRecovery.hidden = false;
  elements.retryStation.textContent = "Retry station";
  announce(
    `${activeStation?.name || "This station"} could not start. Retry it or try another station.`,
    "Stream unavailable. Retry or choose another station.",
  );
}

function retryPlayback() {
  if (!activeStation) return;
  if (!playbackBlocked) {
    setActiveStation(activeStation);
    return;
  }

  const generation = streamGeneration;
  startPlayback(generation);
  scheduleStreamWatchdog(generation);
}

function populateStationDirectory() {
  directoryStations = [...stations].sort((a, b) => {
    const countryOrder = (a.country || "Location unknown").localeCompare(
      b.country || "Location unknown",
    );
    if (countryOrder) return countryOrder;
    const cityOrder = (a.city || "").localeCompare(b.city || "");
    return cityOrder || (a.name || "").localeCompare(b.name || "");
  });

  const countries = [...new Set(directoryStations.map((station) => station.country).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const fragment = document.createDocumentFragment();
  directoryCountryOptions = [];
  addDirectoryCountryOption("", "All countries", fragment);
  for (const country of countries) {
    addDirectoryCountryOption(country, country, fragment);
  }
  elements.directoryCountryOptions.replaceChildren(fragment);
  updateDirectoryCountrySelection();
}

function addDirectoryCountryOption(value, label, fragment) {
  const option = document.createElement("div");
  option.className = "country-picker-option";
  option.id = `directory-country-option-${directoryCountryOptions.length}`;
  option.setAttribute("role", "option");
  option.setAttribute("aria-selected", "false");
  option.tabIndex = -1;
  option.textContent = label;
  option.addEventListener("click", () => selectDirectoryCountry(value));
  directoryCountryOptions.push({ value, label, element: option });
  fragment.append(option);
}

function updateDirectoryCountrySelection() {
  const selected = directoryCountryOptions.find(
    (option) => option.value === selectedDirectoryCountry,
  );
  elements.directoryCountryValue.textContent = selected?.label || "All countries";
  for (const option of directoryCountryOptions) {
    option.element.setAttribute(
      "aria-selected",
      String(option.value === selectedDirectoryCountry),
    );
  }
}

function selectDirectoryCountry(country) {
  selectedDirectoryCountry = country;
  updateDirectoryCountrySelection();
  closeDirectoryCountryPicker();
  renderStationDirectory();
  elements.directoryCountry.focus();
}

function openDirectoryCountryPicker() {
  elements.directoryCountryOptions.hidden = false;
  elements.directoryCountry.setAttribute("aria-expanded", "true");
  const triggerBounds = elements.directoryCountry.getBoundingClientRect();
  const gap = 6;
  const viewportPadding = 16;
  const spaceBelow =
    window.innerHeight - triggerBounds.bottom - viewportPadding - gap;
  const spaceAbove = triggerBounds.top - viewportPadding - gap;
  const preferredHeight = Math.min(280, window.innerHeight * 0.42);
  const opensAbove = spaceBelow < preferredHeight && spaceAbove > spaceBelow;
  const availableSpace = opensAbove ? spaceAbove : spaceBelow;
  elements.directoryCountryOptions.dataset.placement = opensAbove
    ? "above"
    : "below";
  elements.directoryCountryOptions.style.maxHeight = `${Math.max(
    0,
    Math.min(preferredHeight, availableSpace),
  )}px`;
  const selectedIndex = directoryCountryOptions.findIndex(
    (option) => option.value === selectedDirectoryCountry,
  );
  focusDirectoryCountryOption(Math.max(0, selectedIndex));
}

function closeDirectoryCountryPicker(restoreFocus = false) {
  elements.directoryCountryOptions.hidden = true;
  elements.directoryCountry.setAttribute("aria-expanded", "false");
  delete elements.directoryCountryOptions.dataset.placement;
  elements.directoryCountryOptions.style.removeProperty("max-height");
  if (restoreFocus) elements.directoryCountry.focus();
}

function focusDirectoryCountryOption(index) {
  const option = directoryCountryOptions[index];
  if (!option) return;
  option.element.focus();
  option.element.scrollIntoView({ block: "nearest" });
}

function findDirectoryCountryOption(prefix, startIndex = -1) {
  const normalizedPrefix = prefix.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  for (let offset = 1; offset <= directoryCountryOptions.length; offset += 1) {
    const index = (startIndex + offset) % directoryCountryOptions.length;
    const option = directoryCountryOptions[index];
    const normalizedLabel = option.label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase();
    if (normalizedLabel.startsWith(normalizedPrefix)) return index;
  }
  return -1;
}

function handleDirectoryCountryTypeahead(key) {
  countryTypeahead += key;
  clearTimeout(countryTypeaheadTimer);
  countryTypeaheadTimer = setTimeout(() => {
    countryTypeahead = "";
  }, 700);
  const currentIndex = directoryCountryOptions.findIndex(
    (option) => option.element === document.activeElement,
  );
  const match = findDirectoryCountryOption(countryTypeahead, currentIndex);
  if (match !== -1) focusDirectoryCountryOption(match);
}

function handleDirectoryCountryKeydown(event) {
  const currentIndex = directoryCountryOptions.findIndex(
    (option) => option.element === document.activeElement,
  );

  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeDirectoryCountryPicker(true);
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex =
      currentIndex === -1
        ? step > 0
          ? 0
          : directoryCountryOptions.length - 1
        : (currentIndex + step + directoryCountryOptions.length) %
          directoryCountryOptions.length;
    focusDirectoryCountryOption(nextIndex);
  } else if (event.key === "Home" || event.key === "End") {
    event.preventDefault();
    focusDirectoryCountryOption(
      event.key === "Home" ? 0 : directoryCountryOptions.length - 1,
    );
  } else if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    if (currentIndex !== -1) {
      selectDirectoryCountry(directoryCountryOptions[currentIndex].value);
    }
  } else if (
    event.key.length === 1 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    handleDirectoryCountryTypeahead(event.key);
  }
}

function handleDirectoryCountryTriggerKeydown(event) {
  if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
    event.preventDefault();
    if (elements.directoryCountryOptions.hidden) openDirectoryCountryPicker();
    return;
  }

  if (
    event.key.length === 1 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey
  ) {
    event.preventDefault();
    if (elements.directoryCountryOptions.hidden) {
      elements.directoryCountryOptions.hidden = false;
      elements.directoryCountry.setAttribute("aria-expanded", "true");
    }
    handleDirectoryCountryTypeahead(event.key);
  }
}

function renderStationDirectory() {
  const normalizeSearchText = (value) =>
    value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  const query = normalizeSearchText(elements.directorySearch.value.trim());
  const country = selectedDirectoryCountry;
  elements.directoryList.replaceChildren();

  if (!country && query.length < 2) {
    elements.directoryResults.textContent = query
      ? "Type at least 2 characters or choose a country."
      : "Choose a country or search for a station.";
    return;
  }

  const matches = directoryStations.filter((station) => {
    if (country && station.country !== country) return false;
    if (!query) return true;
    return [station.name, station.city, station.country]
      .filter(Boolean)
      .some((value) => normalizeSearchText(value).includes(query));
  });
  const visible = matches.slice(0, 100);
  const groups = new Map();
  for (const station of visible) {
    const groupName = station.country || "Location unknown";
    const group = groups.get(groupName) || [];
    group.push(station);
    groups.set(groupName, group);
  }

  const fragment = document.createDocumentFragment();
  for (const [groupName, group] of groups) {
    const heading = document.createElement("h3");
    heading.className = "directory-group-title";
    heading.textContent = groupName;
    fragment.append(heading);

    for (const station of group) {
      const option = document.createElement("button");
      option.className = "directory-station";
      option.type = "button";

      const name = document.createElement("strong");
      name.textContent = station.name;
      const location = document.createElement("small");
      location.textContent = stationLabel(station) || "Location unknown";
      option.append(name, location);
      option.addEventListener("click", () => {
        elements.directory.close();
        setActiveStation(station);
      });
      fragment.append(option);
    }
  }
  elements.directoryList.replaceChildren(fragment);

  if (!matches.length) {
    elements.directoryResults.textContent = "No stations match. Try another name, city, or country.";
  } else if (matches.length > visible.length) {
    elements.directoryResults.textContent =
      `Showing ${visible.length} of ${matches.length} stations. Refine your search to see more.`;
  } else {
    elements.directoryResults.textContent =
      `${matches.length} station${matches.length === 1 ? "" : "s"} found.`;
  }
}

async function updateMetadata(generation) {
  const station = activeStation;
  if (!station || generation !== metadataGeneration) return;

  try {
    const { title } = await fetchJson(
      `/api/metadata/${encodeURIComponent(station.id)}`,
    );
    if (generation !== metadataGeneration || activeStation?.id !== station.id) return;

    if (!title) {
      elements.trackTitle.textContent = "No track title sent by this station";
      elements.whoKnows.hidden = true;
    } else {
      elements.trackTitle.textContent = title;
      elements.whoKnows.href = `https://www.google.com/search?q=${encodeURIComponent(title)}`;
      elements.whoKnows.hidden = false;
      if (title !== lastAnnouncedTrack) {
        lastAnnouncedTrack = title;
        announce(`Now playing on ${station.name}: ${title}.`);
      }
    }
  } catch {
    if (generation === metadataGeneration && activeStation?.id === station.id) {
      elements.trackTitle.textContent = "Track info unavailable";
    }
  } finally {
    if (generation === metadataGeneration && activeStation?.id === station.id) {
      metadataTimer = setTimeout(() => updateMetadata(generation), 10000);
    }
  }
}

function tuneRandom() {
  if (!stations.length) {
    announce("Stations are still loading.");
    return;
  }

  const candidates = stations.filter((station) => station.id !== activeStation?.id);
  setActiveStation(candidates[Math.floor(Math.random() * candidates.length)] || stations[0]);
}

function loadSavedStations() {
  try {
    const stored = JSON.parse(localStorage.getItem(savedStationsKey) || "[]");
    if (!Array.isArray(stored)) throw new TypeError("Saved station data must be an array");
    return stored.filter((station) => station && typeof station.id === "string");
  } catch (error) {
    console.warn("Saved stations could not be loaded:", error);
    announce("Saved stations could not be loaded from this browser.");
    return [];
  }
}

function persistSavedStations(nextStations) {
  try {
    localStorage.setItem(savedStationsKey, JSON.stringify(nextStations));
    return true;
  } catch (error) {
    console.error("Saved stations could not be stored:", error);
    announce("This station could not be saved in this browser.");
    return false;
  }
}

function renderSavedStations() {
  const activeIsSaved = savedStations.some((station) => station.id === activeStation?.id);
  elements.savedSummaryCurrent.textContent = activeIsSaved
    ? activeStation.name
    : savedStations.length
      ? "Select a station to tune in again"
      : "Save stations to revisit them";
  elements.savedCount.textContent = String(savedStations.length).padStart(2, "0");
  elements.savedCount.setAttribute(
    "aria-label",
    `${savedStations.length} saved station${savedStations.length === 1 ? "" : "s"}`,
  );
  elements.savedList.replaceChildren();

  if (!savedStations.length) {
    const empty = document.createElement("p");
    empty.className = "saved-empty";
    empty.textContent = "Save a station from the player to build your list.";
    elements.savedList.append(empty);
    return;
  }

  for (const saved of savedStations) {
    const availableStation = stations.find((station) => station.id === saved.id);
    const isCurrent = activeStation?.id === saved.id;
    const row = document.createElement("div");
    row.className = "saved-station-row";
    row.classList.toggle("is-current", isCurrent);

    const tune = document.createElement("button");
    tune.className = "saved-station-tune";
    tune.type = "button";
    tune.dataset.tuneSaved = saved.id;
    tune.disabled = !availableStation;
    tune.setAttribute("aria-pressed", String(isCurrent));

    const playIcon = document.createElement("span");
    playIcon.className = "saved-play-icon";
    playIcon.setAttribute("aria-hidden", "true");
    playIcon.textContent = isCurrent ? "●" : "▶";

    const copy = document.createElement("span");
    copy.className = "saved-station-copy";
    const name = document.createElement("strong");
    name.textContent = saved.name || "Untitled station";
    const location = document.createElement("small");
    location.textContent = availableStation
      ? stationLabel(saved) || "Location unknown"
      : "Unavailable in live catalog";
    copy.append(name, location);

    const state = document.createElement("span");
    state.className = "saved-station-state";
    state.textContent = isCurrent ? "ON AIR" : "TUNE";
    tune.append(playIcon, copy, state);

    const remove = document.createElement("button");
    remove.className = "saved-remove";
    remove.type = "button";
    remove.dataset.removeSaved = saved.id;
    remove.setAttribute("aria-label", `Remove ${saved.name || "station"} from saved stations`);
    remove.title = "Remove saved station";
    remove.textContent = "×";

    row.append(tune, remove);
    elements.savedList.append(row);
  }
}

function saveCurrentStation() {
  if (!activeStation) return;

  if (savedStations.some((station) => station.id === activeStation.id)) {
    elements.savedStations.open = true;
    announce("This station is already saved.");
    return;
  }

  const stationToSave = {
    id: activeStation.id,
    name: activeStation.name,
    city: activeStation.city,
    country: activeStation.country,
    latitude: activeStation.latitude,
    longitude: activeStation.longitude,
    timezone: activeStation.timezone,
  };
  const nextStations = [...savedStations, stationToSave];
  if (!persistSavedStations(nextStations)) return;

  savedStations = nextStations;
  renderSavedStations();
  elements.savedStations.open = true;
  announce("Station saved on this device.");
}

function removeSavedStation(stationId) {
  if (!stationId) return;

  const nextStations = savedStations.filter((station) => station.id !== stationId);
  if (!persistSavedStations(nextStations)) return;

  savedStations = nextStations;
  renderSavedStations();
  announce("Saved station removed.");
}

function tuneSavedStation(stationId) {
  if (!stationId) return;

  const station = stations.find((item) => item.id === stationId);
  if (!station) {
    announce("This station is no longer in the live catalog. Remove it or save another station.");
    return;
  }

  elements.savedStations.open = false;
  setActiveStation(station);
}

function handleSavedStationAction(event) {
  if (!(event.target instanceof Element)) return;

  const removeButton = event.target.closest("[data-remove-saved]");
  if (removeButton) {
    removeSavedStation(removeButton.dataset.removeSaved);
    return;
  }

  const tuneButton = event.target.closest("[data-tune-saved]");
  if (tuneButton) {
    tuneSavedStation(tuneButton.dataset.tuneSaved);
  }
}

function getClusterCellSize(altitude) {
  const scale = window.matchMedia("(max-width: 520px)").matches ? 1.75 : 1;
  if (altitude > 1.5) return 2 * scale;
  if (altitude > 1) return 1.5 * scale;
  if (altitude > 0.55) return scale;
  if (altitude > 0.28) return 0.5 * scale;
  if (altitude > 0.14) return 0.25 * scale;
  return 0.125 * scale;
}

function getStationPointRadius(altitude) {
  if (altitude > 1.5) return 0.45;
  if (altitude > 1) return 0.36;
  if (altitude > 0.55) return 0.28;
  if (altitude > 0.28) return 0.22;
  if (altitude > 0.14) return 0.16;
  return 0.12;
}

function clusterStations(stationList, altitude) {
  const cellSize = getClusterCellSize(altitude);
  const groups = new Map();

  for (const station of stationList) {
    const latBucket = Math.floor((station.latitude + 90) / cellSize);
    const lngBucket = Math.floor((station.longitude + 180) / cellSize);
    const key = `${latBucket}:${lngBucket}`;
    const group = groups.get(key) || [];
    group.push(station);
    groups.set(key, group);
  }

  let clustered = [...groups.values()].map((group) => {
    const representative = group[0];
    if (group.length === 1) return representative;

    return {
      ...representative,
      latitude: group.reduce((sum, station) => sum + station.latitude, 0) / group.length,
      longitude: group.reduce((sum, station) => sum + station.longitude, 0) / group.length,
      clusterCount: group.length,
      clusterStations: group,
    };
  });

  if (activeStation) {
    clustered = clustered.filter(
      (station) =>
        station.id === activeStation.id ||
        !station.clusterStations?.some((member) => member.id === activeStation.id),
    );
    if (!clustered.some((station) => station.id === activeStation.id)) {
      clustered.push(activeStation);
    }
  }
  return clustered;
}

function applyStationDensity() {
  if (!globe) return;
  const { altitude = 2.1 } = globe.pointOfView();
  const cellSize = getClusterCellSize(altitude);
  if (lastDensityCellSize === cellSize) return;
  lastDensityCellSize = cellSize;
  currentStationPointRadius = getStationPointRadius(altitude);
  visibleStationPoints = clusterStations(stations, altitude);
  globe.pointsData(visibleStationPoints);
}

function handleStationPoint(point, event) {
  if (wasStationPointerActionHandled(event)) return;
  markStationPointerActionHandled(event);

  if (point.clusterCount > 1) {
    showStationClusterMenu(point, event);
    return;
  }
  setActiveStation(point);
}

function wasStationPointerActionHandled(event) {
  if (event && handledStationClickEvents.has(event)) return true;
  if (!event || !lastStationPointerAction) return false;

  const elapsed = performance.now() - lastStationPointerAction.time;
  const distance = Math.hypot(
    event.clientX - lastStationPointerAction.x,
    event.clientY - lastStationPointerAction.y,
  );
  return elapsed < 250 && distance < 3;
}

function markStationPointerActionHandled(event) {
  if (!event) return;
  handledStationClickEvents.add(event);
  lastStationPointerAction = {
    time: performance.now(),
    x: event.clientX,
    y: event.clientY,
  };
}

function hideStationClusterMenu() {
  elements.clusterMenu.hidden = true;
  elements.clusterList.replaceChildren();
}

function showStationClusterMenu(point, event) {
  const clusterStations = point.clusterStations || [];
  elements.clusterCount.textContent = `${clusterStations.length} LIVE STATIONS`;
  const fragment = document.createDocumentFragment();

  for (const station of clusterStations) {
    const option = document.createElement("button");
    option.className = "station-cluster-option";
    option.type = "button";

    const copy = document.createElement("span");
    copy.className = "station-cluster-copy";
    const name = document.createElement("strong");
    name.textContent = station.name;
    const location = document.createElement("small");
    location.textContent = stationLabel(station);
    copy.append(name, location);

    const action = document.createElement("span");
    action.className = "station-cluster-action";
    action.textContent = "TUNE";
    option.append(copy, action);
    option.addEventListener("click", () => setActiveStation(station));
    fragment.append(option);
  }

  elements.clusterList.replaceChildren(fragment);
  elements.clusterMenu.hidden = false;

  const bounds = elements.globe.getBoundingClientRect();
  const menuWidth = elements.clusterMenu.offsetWidth;
  const menuHeight = elements.clusterMenu.offsetHeight;
  const clickX = (event?.clientX ?? bounds.left + bounds.width / 2) - bounds.left;
  const clickY = (event?.clientY ?? bounds.top + bounds.height / 2) - bounds.top;
  const maxLeft = Math.max(12, bounds.width - menuWidth - 12);
  const maxTop = Math.max(12, bounds.height - menuHeight - 12);
  let left = clickX + 16;
  let top = clickY + 16;

  if (left > maxLeft) left = clickX - menuWidth - 16;
  if (top > maxTop) top = clickY - menuHeight - 16;
  elements.clusterMenu.style.left = `${Math.max(12, Math.min(maxLeft, left))}px`;
  elements.clusterMenu.style.top = `${Math.max(12, Math.min(maxTop, top))}px`;
}

function angularDistanceDegrees(latA, lngA, latB, lngB) {
  const radians = Math.PI / 180;
  const deltaLat = (latB - latA) * radians;
  const deltaLng = (lngB - lngA) * radians;
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(latA * radians) * Math.cos(latB * radians) * Math.sin(deltaLng / 2) ** 2;
  return (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))) / radians;
}

function isPointerOverGlobe(event) {
  const bounds = elements.globe.getBoundingClientRect();
  const altitude = globe.pointOfView().altitude;
  const maxRadius = Math.min(bounds.width, bounds.height) * 0.49;
  const radius = Math.min(
    maxRadius,
    (Math.min(bounds.width, bounds.height) * 1.207) / (1 + altitude),
  );
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height / 2;
  return Math.hypot(event.clientX - centerX, event.clientY - centerY) <= radius;
}

function handleGlobeSurfaceClick(coordinates, event) {
  if (wasStationPointerActionHandled(event)) return;
  if (!Number.isFinite(coordinates?.lat) || !Number.isFinite(coordinates?.lng)) return;

  const altitude = globe.pointOfView().altitude;
  const { width, height } = elements.globe.getBoundingClientRect();
  const globeRadiusPixels = (Math.min(width, height) * 1.207) / (1 + altitude);
  const hitRadiusPixels = window.matchMedia("(max-width: 520px)").matches ? 28 : 22;
  const angularTolerance = (hitRadiusPixels / globeRadiusPixels) * (180 / Math.PI);
  let nearestPoint = null;
  let nearestDistance = Infinity;

  for (const point of visibleStationPoints) {
    const distance = angularDistanceDegrees(
      coordinates.lat,
      coordinates.lng,
      point.latitude,
      point.longitude,
    );
    if (distance < nearestDistance) {
      nearestPoint = point;
      nearestDistance = distance;
    }
  }

  if (nearestPoint && nearestDistance <= angularTolerance) {
    handleStationPoint(nearestPoint, event);
  } else {
    hideStationClusterMenu();
  }
}

async function loadCountryBorders() {
  if (!window.topojson) return;

  try {
    const response = await fetch("/vendor/countries-110m.json");
    if (!response.ok) throw new Error("Country borders unavailable");
    const countries = await response.json();
    globe
      .polygonsData(topojson.feature(countries, countries.objects.countries).features)
      .polygonAltitude(0.012)
      .polygonCapColor(() => themeColors.globeBorderCap)
      .polygonSideColor(() => themeColors.globeBorderSide)
      .polygonStrokeColor(() => themeColors.globeBorderStroke)
      .polygonLabel(() => "");
  } catch {
    console.warn("Country borders could not be loaded.");
  }
}

function hideLoadingScreen() {
  elements.loadingScreen.classList.add("is-hiding");
  setTimeout(() => {
    elements.loadingScreen.hidden = true;
  }, 400);
}

function initGlobe() {
  if (!window.Globe) {
    elements.fallback.textContent = "The globe could not load. Check your connection.";
    return;
  }

  globe = window
    .Globe()(elements.globe)
    .backgroundColor(themeColors.globeBackground)
    .globeMaterial(createGlobeMaterial())
    .showAtmosphere(true)
    .atmosphereColor(themeColors.globeAtmosphere)
    .atmosphereAltitude(0.12)
    .pointLat("latitude")
    .pointLng("longitude")
    .pointColor(getStationPointColor)
    .pointAltitude((station) =>
      station.clusterCount > 1
        ? 0.018
        : 0.012,
    )
    .pointRadius((station) =>
      station.clusterCount > 1
        ? Math.min(
            currentStationPointRadius * 1.15,
            currentStationPointRadius + Math.log2(station.clusterCount) * 0.03,
          )
        : currentStationPointRadius,
    )
    .pointResolution(window.matchMedia("(max-width: 520px)").matches ? 4 : 6)
    .pointLabel((station) =>
      station.clusterCount > 1
        ? `<b>${station.clusterCount} live stations</b><br>Click to choose a station`
        : `<b>${station.name}</b><br>${stationLabel(station)}`,
    )
    .onPointClick(handleStationPoint)
    .onGlobeClick(handleGlobeSurfaceClick)
    .pointsTransitionDuration(0);

  globe.controls().autoRotate = true;
  globe.controls().autoRotateSpeed = 0.18;
  globe.controls().enableDamping = true;
  const controls = globe.controls();
  const canvas = elements.globe.querySelector("canvas");
  let pointerDown = false;
  let pointerStartedOnSphere = false;
  const updateAutoRotate = (event) => {
    if (event.pointerType === "touch" && !pointerDown) {
      controls.autoRotate = true;
      return;
    }

    const overGlobe = isPointerOverGlobe(event);
    controls.autoRotate = !(overGlobe || (pointerDown && pointerStartedOnSphere));
  };
  canvas?.addEventListener("pointermove", updateAutoRotate);
  canvas?.addEventListener("pointerdown", (event) => {
    pointerDown = true;
    pointerStartedOnSphere = isPointerOverGlobe(event);
    updateAutoRotate(event);
  });
  canvas?.addEventListener("pointerup", (event) => {
    pointerDown = false;
    pointerStartedOnSphere = false;
    updateAutoRotate(event);
  });
  canvas?.addEventListener("pointercancel", () => {
    pointerDown = false;
    pointerStartedOnSphere = false;
    controls.autoRotate = true;
  });
  canvas?.addEventListener("pointerleave", () => {
    if (!pointerDown) controls.autoRotate = true;
  });
  globe.controls().addEventListener("change", () => {
    if (densityFrame) cancelAnimationFrame(densityFrame);
    densityFrame = requestAnimationFrame(applyStationDensity);
  });
  globe.pointOfView({ lat: 20, lng: 15, altitude: 2.1 });
  elements.fallback.hidden = true;
  applyStationDensity();
  loadCountryBorders();
}

async function initialize() {
  initializeTheme();
  initializeMotion();
  clearLegacyHypeData();
  savedStations = loadSavedStations();
  renderSavedStations();
  elements.tune.addEventListener("click", tuneRandom);
  elements.directoryTrigger.addEventListener("click", () => {
    elements.directory.showModal();
    elements.directorySearch.focus();
  });
  elements.directoryClose.addEventListener("click", () => elements.directory.close());
  elements.directory.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      elements.directory.close();
    }
  });
  elements.directory.addEventListener("close", () => {
    closeDirectoryCountryPicker();
    elements.directoryTrigger.focus();
  });
  elements.directory.addEventListener("pointerdown", (event) => {
    if (
      !elements.directoryCountryOptions.hidden &&
      event.target instanceof Node &&
      !elements.directoryCountryOptions.contains(event.target) &&
      !elements.directoryCountry.contains(event.target)
    ) {
      closeDirectoryCountryPicker();
    }
  });
  elements.directorySearch.addEventListener("input", () => {
    if (elements.directorySearch.value.trim() && selectedDirectoryCountry) {
      selectedDirectoryCountry = "";
      updateDirectoryCountrySelection();
    }
    renderStationDirectory();
  });
  elements.directoryCountry.addEventListener("click", () => {
    if (elements.directoryCountryOptions.hidden) {
      openDirectoryCountryPicker();
    } else {
      closeDirectoryCountryPicker();
    }
  });
  elements.directoryCountry.addEventListener("keydown", handleDirectoryCountryTriggerKeydown);
  elements.directoryCountryOptions.addEventListener("keydown", handleDirectoryCountryKeydown);
  elements.retryStation.addEventListener("click", retryPlayback);
  elements.nextStation.addEventListener("click", tuneRandom);
  elements.clusterClose.addEventListener("click", hideStationClusterMenu);
  document.addEventListener("pointerdown", (event) => {
    if (
      !elements.clusterMenu.hidden &&
      event.target instanceof Node &&
      !elements.clusterMenu.contains(event.target) &&
      !elements.globe.contains(event.target)
    ) {
      hideStationClusterMenu();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !elements.clusterMenu.hidden) {
      hideStationClusterMenu();
    }
  });
  elements.locate.addEventListener("click", () => {
    if (!activeStation) return;
    globe.pointOfView(
      { lat: activeStation.latitude, lng: activeStation.longitude, altitude: 1.7 },
      850,
    );
    announce("Back to the live station.");
  });
  elements.save.addEventListener("click", saveCurrentStation);
  elements.volume.addEventListener("input", updateVolume);
  updateVolume();
  elements.savedList.addEventListener("click", handleSavedStationAction);
  elements.audio.addEventListener("playing", () => {
    clearTimeout(streamWatchdog);
    playbackBlocked = false;
    bufferingAnnounced = false;
    elements.playbackRecovery.hidden = true;
    elements.playerState.textContent = "LIVE SIGNAL LOCKED";
    announce(`Live radio from ${activeStation?.name || "this station"}.`);
  });
  const handleBuffering = () => {
    if (!activeStation || elements.audio.paused) return;
    if (!bufferingAnnounced) {
      bufferingAnnounced = true;
      announce(`Buffering ${activeStation.name}.`);
    }
    scheduleStreamWatchdog(streamGeneration);
  };
  elements.audio.addEventListener("waiting", handleBuffering);
  elements.audio.addEventListener("stalled", handleBuffering);
  elements.audio.addEventListener("error", () => handleStreamFailure(streamGeneration));

  initGlobe();
  hideLoadingScreen();

  fetchJson("/api/stations")
    .then((data) => {
      stations = data;
      elements.stationTotal.textContent = `${stations.length.toLocaleString()} LIVE STATIONS`;
      populateStationDirectory();
      renderSavedStations();
      applyStationDensity();
      if (!stations.length) announce("No live stations were found. Try again shortly.");
    })
    .catch(() => {
      elements.fallback.textContent = "Radio data is unavailable. Try again shortly.";
      announce("Radio data is unavailable.");
    });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              worker.postMessage("SKIP_WAITING");
            }
          });
        });
      })
      .catch(() => {});
  }
}

initialize();
