// El cielo cambia con la hora. ?dia=1 lo muestra acelerado (un día en 30 s) con un reloj; ?hora=17.5 lo fija.
(function () {
  if (window.campusSky) return;
  window.campusSky = true;
  var params = new URLSearchParams(location.search), demo = params.get("dia") === "1", fixed = params.get("hora");
  // hora, color de arriba, color de abajo
  // Con texto oscuro (de 6 a 18) el cielo se queda claro y con texto claro se queda oscuro: un tono medio no deja leer ninguno.
  // Por eso a las 6 y a las 18 hay dos colores para la misma hora y el paso es corto.
  var KEYS = [[0, "#07142b", "#123059"], [4.5, "#0b1d3a", "#1f3f6e"], [6, "#2e2e66", "#643a68"], [6, "#c9d2f6", "#ffd6b4"], [8, "#8fd6f8", "#d8f2fd"],
    [15, "#8fd6f8", "#d8f2fd"], [16.5, "#b4daf6", "#ffe6bd"], [18, "#d6c8f3", "#ffc79c"], [18, "#2e2a62", "#643a68"],
    [19.5, "#132a55", "#45477f"], [20.5, "#07142b", "#123059"], [24, "#07142b", "#123059"]];
  function mix(a, b, t) {
    return "rgb(" + [1, 3, 5].map(function (i) { var x = parseInt(a.substr(i, 2), 16), y = parseInt(b.substr(i, 2), 16); return Math.round(x + (y - x) * t); }) + ")";
  }
  function clamp(v) { return Math.max(0, Math.min(1, v)); }
  var sky = document.createElement("div");
  sky.className = "sky"; sky.setAttribute("aria-hidden", "true");
  sky.innerHTML = '<i class="sky__stars"></i><i class="sky__sun"></i><i class="sky__moon"></i>' + '<i class="sky__cloud"></i>'.repeat(4);
  document.body.prepend(sky);
  document.documentElement.classList.add("sky-live");
  var clock, label;
  // El cambio de claro a oscuro es corto: si dura más, texto y fondo pasan a la vez por el mismo gris y no se lee.
  // No se usa una transición de vista: congela la pantalla, y el sol y las estrellas se detienen y saltan.
  var shown, fading;
  function theme(night) {
    if (night === shown && document.documentElement.classList.contains("night") === night) return;
    var first = shown === undefined, root = document.documentElement;
    shown = night;
    if (!first && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.add("sky-fading");
      void root.offsetWidth;
      clearTimeout(fading);
      fading = setTimeout(function () { root.classList.remove("sky-fading"); }, 700);
    }
    root.classList.toggle("night", night);
  }
  function paint(hour) {
    last_hour = hour;
    var i = 1;
    while (i < KEYS.length - 1 && hour >= KEYS[i][0]) i++;
    var a = KEYS[i - 1], b = KEYS[i], t = clamp((hour - a[0]) / (b[0] - a[0] || 1)), style = sky.style;
    var night = hour >= 18 || hour < 6;
    theme(night);
    style.setProperty("--sky-top", mix(a[1], b[1], t));
    style.setProperty("--sky-low", mix(a[2], b[2], t));
    // De noche las nubes casi no se ven: detrás del texto claro le quitan contraste.
    // Sol y luna van en los extremos de una misma rueda con el centro abajo: a las 6 sale el sol por la izquierda,
    // al mediodía está arriba y a las 6 p. m. se esconde por la derecha mientras sube la luna.
    var turn = (hour - 6) * Math.PI / 12, x = 44 * Math.cos(turn), y = 90 * Math.sin(turn);
    style.setProperty("--sun-x", 50 - x + "%");
    style.setProperty("--sun-y", 100 - y + "%");
    style.setProperty("--moon-x", 50 + x + "%");
    style.setProperty("--moon-y", 100 + y + "%");
    style.setProperty("--stars", clamp(hour >= 12 ? (hour - 18) / 1.5 : (6 - hour) / 1.5));
    style.setProperty("--clouds", night ? 0.12 : 0.85);
    if (clock) {
      var h = Math.floor(hour), m = Math.floor((hour - h) * 6) * 10;
      clock.firstChild.textContent = ((h % 12) || 12) + ":" + String(m).padStart(2, "0") + (h < 12 ? " a. m." : " p. m.");
      label.textContent = night ? "Noche" : hour < 12 ? "Mañana" : "Tarde";
    }
  }
  // Al cambiar de página la app reemplaza el contenido: se vuelve a poner el mismo cielo.
  var last_hour = 0;
  document.addEventListener("astro:after-swap", function () {
    document.body.prepend(sky);
    document.documentElement.classList.add("sky-live");
    if (clock) document.body.append(clock);
    shown = undefined;
    paint(last_hour);
  });
  function now() { var d = new Date(); return d.getHours() + d.getMinutes() / 60; }
  if (!demo) {
    var still = function () { paint(fixed === null ? now() : Number(fixed) % 24 || 0); };
    still();
    if (fixed === null) setInterval(still, 60000);
    return;
  }
  clock = document.createElement("button");
  clock.type = "button"; clock.className = "sky-clock"; clock.setAttribute("aria-label", "Pausar o seguir el reloj");
  clock.innerHTML = "<span></span><small></small>"; label = clock.lastChild;
  document.body.append(clock);
  var hour = 6, last, paused = false;
  clock.addEventListener("click", function () { paused = !paused; });
  requestAnimationFrame(function tick(time) {
    if (last && !paused) hour = (hour + Math.min(time - last, 100) * 24 / 30000) % 24;
    last = time; paint(hour); requestAnimationFrame(tick);
  });
})();
