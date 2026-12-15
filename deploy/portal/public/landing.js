// Animaciones de la página pública: reloj en vivo, revelado al hacer scroll, contadores y cola sin conexión.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Reloj con la hora real
const hands = { h: document.getElementById('h-hour'), m: document.getElementById('h-min'), s: document.getElementById('h-sec') };
function tick() {
  const now = new Date();
  const s = now.getSeconds() + now.getMilliseconds() / 1000;
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  hands.s?.setAttribute('transform', `rotate(${Math.floor(s) * 6} 100 100)`);
  hands.m?.setAttribute('transform', `rotate(${m * 6} 100 100)`);
  hands.h?.setAttribute('transform', `rotate(${h * 30} 100 100)`);
  const time = document.getElementById('t-time');
  if (time) time.textContent = now.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
  const date = document.getElementById('t-date');
  if (date) date.textContent = now.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '');
}
tick();
setInterval(tick, 1000);

// Revelado al hacer scroll
const seen = new IntersectionObserver((entries) => {
  for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add('in'); seen.unobserve(entry.target); }
}, { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach((el) => seen.observe(el));
const steps = document.getElementById('steps');
if (steps) seen.observe(steps);

// Contadores
function count(el) {
  const target = Number(el.dataset.count);
  if (reduce || target === 0) { el.textContent = target; return; }
  const start = performance.now();
  const frame = (t) => {
    const p = Math.min(1, (t - start) / 1400);
    el.textContent = Math.round(target * (1 - (1 - p) ** 3));
    if (p < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
const counters = new IntersectionObserver((entries) => {
  for (const entry of entries) if (entry.isIntersecting) { count(entry.target); counters.unobserve(entry.target); }
}, { threshold: 0.6 });
document.querySelectorAll('[data-count]').forEach((el) => counters.observe(el));

// Cola sin conexión: se vacía sola cuando "vuelve" la señal, y se repite
const queue = document.getElementById('queue');
if (queue && !reduce) {
  const items = [...queue.querySelectorAll('.q-item')];
  const dot = document.getElementById('q-dot');
  const label = document.getElementById('q-state');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let running = false;
  async function cycle() {
    if (running) return; running = true;
    for (;;) {
      items.forEach((i) => { i.classList.remove('ok'); i.querySelector('.st').textContent = 'en espera'; });
      dot.classList.remove('on'); label.textContent = 'Sin conexión';
      await wait(2200);
      dot.classList.add('on'); label.textContent = 'Conexión de vuelta';
      for (const item of items) { await wait(700); item.classList.add('ok'); item.querySelector('.st').textContent = 'enviada ✓'; }
      await wait(3200);
    }
  }
  new IntersectionObserver((entries, obs) => { if (entries[0].isIntersecting) { cycle(); obs.disconnect(); } }, { threshold: 0.4 }).observe(queue);
}
