/* Muted playback starts on entry and resumes after loading or tab restoration. */
(() => {
  const videos = [...document.querySelectorAll('video')];
  const toggle = document.querySelector('#motion-toggle');
  const starts = [...document.querySelectorAll('[data-film-start]')];
  const startFor = video => starts.find(button => button.dataset.filmStart === video.id);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let userPaused = reduced.matches;

  function isVisible(video) {
    const rect = video.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.bottom > 0 &&
      rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
  }

  function shouldPlay(video) {
    return !userPaused && !document.hidden && isVisible(video);
  }

  function updateControls() {
    const playing = videos.some(video => !video.paused && !video.ended);
    if (toggle) toggle.textContent = playing ? 'Pause video' : 'Play video';
    videos.forEach(video => {
      const start = startFor(video);
      if (!video.paused && start) start.hidden = true;
    });
  }

  function sync() {
    videos.forEach(video => {
      if (!shouldPlay(video)) {
        if (!video.paused) video.pause();
        return;
      }
      if (!video.paused) return;
      // Keep both the HTML default and the live media property muted.
      video.defaultMuted = true;
      video.muted = true;
      const attempt = video.play();
      if (attempt) attempt.then(updateControls).catch(error => {
        // Leaving the viewport can legitimately cancel a pending start.
        if (!shouldPlay(video) || error.name === 'AbortError') return;
        const start = startFor(video);
        if (start) start.hidden = false;
        updateControls();
        if (error.name !== 'NotAllowedError') console.warn('Video playback:', error);
      });
    });
    updateControls();
  }

  function resume(video = videos.find(isVisible) || videos[0]) {
    userPaused = false;
    if (video && !isVisible(video)) {
      video.scrollIntoView({block: 'center', behavior: reduced.matches ? 'auto' : 'smooth'});
    }
    sync();
  }

  videos.forEach(video => {
    video.defaultMuted = true;
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    video.preload = 'auto';
    video.autoplay = !userPaused;
    for (const event of ['loadedmetadata', 'loadeddata', 'canplay']) {
      video.addEventListener(event, sync);
    }
    video.addEventListener('playing', updateControls);
    video.addEventListener('pause', updateControls);
    video.addEventListener('error', () => {
      const start = startFor(video);
      if (start) start.hidden = false;
      updateControls();
    });
  });

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(sync, {threshold: 0});
    videos.forEach(video => observer.observe(video));
  } else {
    window.addEventListener('scroll', sync, {passive: true});
  }
  window.addEventListener('resize', sync, {passive: true});
  window.addEventListener('pageshow', sync);
  window.addEventListener('focus', sync);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', event => {
    userPaused = event.matches;
    if (userPaused) starts.forEach(button => { button.hidden = false; });
    sync();
  });
  if (toggle) toggle.addEventListener('click', () => {
    if (videos.some(video => !video.paused && !video.ended)) {
      userPaused = true;
      starts.forEach(button => { button.hidden = false; });
      sync();
    } else resume();
  });
  starts.forEach(button => button.addEventListener('click', () => {
    resume(videos.find(video => video.id === button.dataset.filmStart));
  }));
  if (userPaused) starts.forEach(button => { button.hidden = false; });
  sync();
})();

/* The chapter bar follows the reader, including direct links to subsections. */
(() => {
  const header = document.querySelector('.masthead');
  const chapters = Array.from(header.querySelectorAll('.page-nav a'), link => ({
    link,
    section: document.getElementById(link.hash.slice(1)),
  }));
  let scheduled = false;

  function updateChapter() {
    scheduled = false;
    const readingLine = header.offsetHeight + Math.min(window.innerHeight * .22, 132);
    let current;
    for (const chapter of chapters) {
      if (chapter.section.getBoundingClientRect().top <= readingLine) current = chapter;
    }
    const pageBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    if (pageBottom) current = chapters.at(-1);
    for (const chapter of chapters) {
      if (chapter === current) chapter.link.setAttribute('aria-current', 'location');
      else chapter.link.removeAttribute('aria-current');
    }
  }

  function onScroll() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateChapter);
  }

  window.addEventListener('scroll', onScroll, {passive: true});
  window.addEventListener('resize', onScroll);
  window.addEventListener('pageshow', onScroll);
  updateChapter();
})();
