const SCENE_SECONDS = 7;
const PLAY = 'M8 5v14l12-7z';
const PAUSE = 'M9 5v14m6-14v14';
const REPLAY = 'M3 11a9 9 0 1 1 2.5 7M3 5v6h6';

function clock(seconds: number): string {
  return `0:${String(Math.floor(seconds)).padStart(2, '0')}`;
}

export function setupHomeFilm(film: HTMLElement): () => void {
  const scenes = Array.from(film.querySelectorAll<HTMLElement>('[data-film-scene]'));
  const chapters = Array.from(film.querySelectorAll<HTMLButtonElement>('[data-film-chapter]'));
  const play = film.querySelector<HTMLButtonElement>('[data-film-play]');
  const icon = play?.querySelector('[data-film-icon]');
  const seek = film.querySelector<HTMLInputElement>('[data-film-seek]');
  const time = film.querySelector<HTMLElement>('[data-film-clock]');
  if (!scenes.length || !play || !icon || !seek || !time) return () => {};

  const controls = { play, icon, seek, time };
  const duration = SCENE_SECONDS * scenes.length;
  const events = new AbortController();
  let position = 0;
  let activeScene = -1;
  let frame = 0;
  let start = 0;
  let playing = false;
  let displayedTime = -1;
  let displayedPosition = -1;
  seek.max = String(duration);
  film.dataset.ready = 'true';

  function update(animate = false) {
    const nextScene = Math.min(Math.floor(position / SCENE_SECONDS), scenes.length - 1);
    if (nextScene !== activeScene) {
      activeScene = nextScene;
      scenes.forEach((scene, index) => {
        scene.hidden = index !== nextScene;
        scene.toggleAttribute('data-film-entering', animate && index === nextScene);
      });
      chapters.forEach((chapter, index) => chapter.setAttribute('aria-pressed', String(index === nextScene)));
    }

    const tenth = Math.floor(position * 10) / 10;
    if (tenth !== displayedPosition) {
      displayedPosition = tenth;
      controls.seek.value = String(tenth);
      controls.seek.style.setProperty('--film-progress', `${(tenth / duration) * 100}%`);
    }
    const second = Math.floor(position);
    if (second !== displayedTime) {
      displayedTime = second;
      controls.time.textContent = `${clock(position)} / ${clock(duration)}`;
      controls.seek.setAttribute('aria-valuetext', `${clock(position)} de ${clock(duration)}`);
    }
  }

  function updateButton() {
    const replay = position >= duration;
    controls.play.setAttribute('aria-label', playing ? 'Pausar demo' : replay ? 'Volver a reproducir demo' : 'Reproducir demo');
    controls.icon.setAttribute('d', playing ? PAUSE : replay ? REPLAY : PLAY);
  }

  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    film.dataset.playing = 'false';
    scenes[activeScene]?.removeAttribute('data-film-entering');
    updateButton();
  }

  function tick(now: number) {
    position = Math.min((now - start) / 1000, duration);
    update(true);
    if (position === duration) pause();
    else frame = requestAnimationFrame(tick);
  }

  function jump(seconds: number) {
    position = seconds;
    start = performance.now() - position * 1000;
    if (position >= duration && playing) pause();
    update();
    updateButton();
  }

  function showLinkedScene() {
    const index = scenes.findIndex(scene => `#${scene.id}` === location.hash);
    if (index >= 0) jump(index * SCENE_SECONDS);
  }

  play.addEventListener('click', () => {
    if (playing) { pause(); return; }
    if (position >= duration) jump(0);
    playing = true;
    start = performance.now() - position * 1000;
    film.dataset.playing = 'true';
    updateButton();
    frame = requestAnimationFrame(tick);
  }, { signal: events.signal });
  seek.addEventListener('input', () => jump(seek.valueAsNumber), { signal: events.signal });
  chapters.forEach((chapter, index) => chapter.addEventListener('click', () => {
    pause();
    jump(index * SCENE_SECONDS);
  }, { signal: events.signal }));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) pause();
  }, { signal: events.signal });
  window.addEventListener('hashchange', showLinkedScene, { signal: events.signal });
  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && playing) pause();
  }) : null;
  observer?.observe(film);

  showLinkedScene();
  update();
  updateButton();
  film.querySelectorAll<HTMLElement>('[data-film-controls]').forEach(control => { control.hidden = false; });

  return () => {
    pause();
    observer?.disconnect();
    events.abort();
    delete film.dataset.ready;
  };
}
