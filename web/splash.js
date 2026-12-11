(() => {
  const SESSION_KEY = "ciclovias_poa_splash_seen";
  const VIDEO_SRC = "./public/videos/ciclovias-poa-intro.mp4";
  const PLAYBACK_RATE = 2.15;
  const END_HOLD_MS = 260;
  const FADE_DURATION_MS = 480;
  const SAFETY_TIMEOUT_MS = 8500;

  const ICON_MUTED = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`;
  const ICON_SOUND = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>`;
  const ICON_SKIP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>`;

  function isHomePage() {
    const path = window.location.pathname;
    return path === "/" || path.endsWith("/") || path.endsWith("/index.html");
  }

  function getNavigationType() {
    try {
      const entries = performance.getEntriesByType("navigation");
      if (entries && entries.length > 0) return entries[0].type;
    } catch {
      // Fallback silencioso
    }
    return "navigate";
  }

  function hasForcedQuery() {
    const params = new URLSearchParams(window.location.search);
    return params.get("intro") === "1" || params.get("splash") === "1";
  }

  function shouldShowSplash() {
    if (hasForcedQuery()) return true;
    try {
      const alreadySeen = sessionStorage.getItem(SESSION_KEY) === "1";
      if (!alreadySeen) return true;
      if (isHomePage() && getNavigationType() === "reload") return true;
    } catch {
      return isHomePage();
    }
    return false;
  }

  function markSplashSeen() {
    try {
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Ignora em ambientes sem sessionStorage
    }
  }

  let activeOverlay = null;
  let dismissTimer = null;
  let safetyTimer = null;

  function clearTimers() {
    if (dismissTimer) {
      window.clearTimeout(dismissTimer);
      dismissTimer = null;
    }
    if (safetyTimer) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
  }

  function mountSplash({ manual = false } = {}) {
    if (activeOverlay) return;

    const root = document.documentElement;
    root.classList.remove("splash-pending");
    root.classList.add("splash-active");

    const overlay = document.createElement("div");
    overlay.id = "splashScreen";
    overlay.className = "splash-screen";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Abertura Ciclovias POA");

    overlay.innerHTML = `
      <div class="splash-stage">
        <video
          class="splash-video"
          src="${VIDEO_SRC}"
          autoplay
          muted
          playsinline
          preload="auto"
          aria-label="Animação de abertura Ciclovias POA"
        ></video>
      </div>
      <div class="splash-meta" aria-hidden="true">
        <span class="splash-meta-dot"></span>
        <span>Porto Alegre · Inteligência Cicloviária</span>
      </div>
      <div class="splash-controls">
        <button type="button" class="splash-btn splash-btn-sound" aria-pressed="false" aria-label="Ativar som da abertura">
          ${ICON_MUTED}
          <span>Ativar som</span>
        </button>
        <button type="button" class="splash-btn splash-btn-skip" aria-label="Pular introdução">
          <span>Pular intro</span>
          ${ICON_SKIP}
          <span class="splash-kbd" aria-hidden="true">ESC</span>
        </button>
      </div>
      <div class="splash-progress-track" aria-hidden="true">
        <div class="splash-progress-fill"></div>
      </div>
    `;

    const video = overlay.querySelector(".splash-video");
    const soundButton = overlay.querySelector(".splash-btn-sound");
    const skipButton = overlay.querySelector(".splash-btn-skip");
    const progressFill = overlay.querySelector(".splash-progress-fill");

    let dismissed = false;

    function handleKeydown(event) {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        dismiss();
      }
    }

    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      clearTimers();
      markSplashSeen();
      window.removeEventListener("keydown", handleKeydown);

      overlay.classList.add("is-leaving");
      root.classList.remove("splash-active");
      root.classList.remove("splash-pending");

      window.setTimeout(() => {
        try {
          video.pause();
        } catch {
          // Ignora
        }
        overlay.remove();
        activeOverlay = null;
        window.dispatchEvent(new Event("resize"));
        window.dispatchEvent(new CustomEvent("ciclovias:splash-ended"));
      }, FADE_DURATION_MS);
    }

    function updateSoundButton() {
      const isMuted = video.muted;
      soundButton.setAttribute("aria-pressed", String(!isMuted));
      soundButton.setAttribute(
        "aria-label",
        isMuted ? "Ativar som da abertura" : "Silenciar abertura",
      );
      soundButton.innerHTML = `${isMuted ? ICON_MUTED : ICON_SOUND}<span>${
        isMuted ? "Ativar som" : "Som ativo"
      }</span>`;
    }

    soundButton.addEventListener("click", () => {
      video.muted = !video.muted;
      if (!video.muted && video.paused) {
        video.play().catch(() => {});
      }
      updateSoundButton();
    });

    skipButton.addEventListener("click", () => dismiss());
    window.addEventListener("keydown", handleKeydown);

    function applyPlaybackRate() {
      video.defaultPlaybackRate = PLAYBACK_RATE;
      video.playbackRate = PLAYBACK_RATE;
    }

    applyPlaybackRate();

    video.addEventListener("loadedmetadata", applyPlaybackRate);

    video.addEventListener("loadeddata", () => {
      applyPlaybackRate();
      video.classList.add("is-ready");
    });

    video.addEventListener("playing", () => {
      applyPlaybackRate();
      video.classList.add("is-ready");
    });

    video.addEventListener("timeupdate", () => {
      if (video.duration && Number.isFinite(video.duration)) {
        const pct = Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100));
        progressFill.style.width = `${pct.toFixed(1)}%`;
      }
    });

    video.addEventListener("ended", () => {
      progressFill.style.width = "100%";
      dismissTimer = window.setTimeout(() => dismiss(), END_HOLD_MS);
    });

    video.addEventListener("error", () => {
      dismiss();
    });

    document.body.append(overlay);
    activeOverlay = overlay;

    // Força muted para garantir autoplay em todos os navegadores; se manual, tenta com som e faz fallback
    video.muted = !manual;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        video.muted = true;
        updateSoundButton();
        video.play().catch(() => {
          dismissTimer = window.setTimeout(() => dismiss(), 1400);
        });
      });
    }
    updateSoundButton();

    safetyTimer = window.setTimeout(() => dismiss(), SAFETY_TIMEOUT_MS);
  }

  function bindReplayTriggers() {
    document.querySelectorAll("[data-replay-splash]").forEach((trigger) => {
      trigger.addEventListener("click", () => {
        mountSplash({ manual: true });
      });
    });
  }

  // Decide imediatamente (antes do DOMContentLoaded) para evitar qualquer flash do conteúdo
  const willShow = shouldShowSplash();
  if (willShow) {
    document.documentElement.classList.add("splash-pending");
  }

  window.CicloviasSplash = {
    replay: () => mountSplash({ manual: true }),
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bindReplayTriggers();
      if (willShow) mountSplash({ manual: false });
    });
  } else {
    bindReplayTriggers();
    if (willShow) mountSplash({ manual: false });
  }
})();
