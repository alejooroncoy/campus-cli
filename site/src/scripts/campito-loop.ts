// Compartido por Astro y React. Sin src en el HTML: una espera breve no descarga video.
class CampitoLoop extends HTMLElement {
  private motion = matchMedia('(prefers-reduced-motion: reduce)');
  private video = document.createElement('video');
  private timer?: number;
  private visible = false;
  private observer = new IntersectionObserver(([entry]) => {
    this.visible = entry.isIntersecting;
    this.update();
  });

  constructor() {
    super();
    const video = this.video;
    video.loop = video.muted = video.playsInline = true;
    video.disablePictureInPicture = true;
    video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;visibility:hidden';
    this.attachShadow({ mode: 'open' }).append(video);
    video.onplaying = () => {
      video.style.visibility = 'visible';
      this.style.backgroundImage = 'none';
    };
    video.onerror = () => this.still();
  }

  private get path() {
    const scene = this.getAttribute('scene') || 'load';
    return '/assets/campu/load/' + (['load','check','write','hello'].includes(scene) ? scene : 'load');
  }

  private still() {
    this.video.style.visibility = 'hidden';
    this.style.backgroundImage = `url("${this.path}.webp")`;
  }

  private update = () => {
    clearTimeout(this.timer);
    const video = this.video;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!this.visible || document.hidden || !this.isConnected) {
      video.pause();
      return;
    }
    if (this.motion.matches || connection?.saveData) {
      video.pause();
      this.still();
      return;
    }
    if (!video.src) this.still();
    this.timer = window.setTimeout(() => {
      if (!video.src) {
        // HEVC con alfa en Safari, VP9 con alfa en los demás navegadores compatibles.
        if (video.canPlayType('video/quicktime; codecs="hvc1"')) video.src = this.path + '.mov';
        else if (video.canPlayType('video/webm; codecs="vp9"')) video.src = this.path + '.webm';
        else return;
      }
      void video.play().catch(() => this.still());
    }, video.src ? 0 : 350);
  };

  connectedCallback() {
    this.observer.observe(this);
    this.motion.addEventListener('change', this.update);
    document.addEventListener('visibilitychange', this.update);
  }

  disconnectedCallback() {
    this.observer.disconnect();
    this.motion.removeEventListener('change', this.update);
    document.removeEventListener('visibilitychange', this.update);
    clearTimeout(this.timer);
    this.visible = false;
    this.video.pause();
  }
}

if (!customElements.get('campito-loop')) customElements.define('campito-loop', CampitoLoop);
