/* about.js — the About section shows one part at a time and moves on every 15s.
   Without this script all parts simply show, one under the other.            */
(() => {
  const box = document.querySelector('.about');
  if (!box) return;
  const slides = [...box.querySelectorAll('.about-slide')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EVERY_MS = 15000;

  const bar = document.createElement('div');
  bar.className = 'about-tabs';
  const button = (text, onClick) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = text;
    el.addEventListener('click', onClick);
    bar.append(el);
    return el;
  };

  let current = 0, timer = 0;
  let paused = calm, hovering = false, inView = false;

  function show(next, animate) {
    current = next;
    slides.forEach((slide, i) => slide.classList.toggle('on', i === next));
    tabs.forEach((tab, i) => tab.setAttribute('aria-pressed', String(i === next)));
    if (animate && !calm && window.gsap) {
      gsap.fromTo(slides[next], { opacity: 0, x: 40 }, { opacity: 1, x: 0, duration: 0.6, ease: 'power3.out' });
    }
  }

  // Counts down only while someone could be reading it and has not stopped it.
  function schedule() {
    clearTimeout(timer);
    if (paused || hovering || !inView || document.hidden) return;
    timer = setTimeout(() => { show((current + 1) % slides.length, true); schedule(); }, EVERY_MS);
  }

  const setPaused = value => {
    paused = value;
    toggle.textContent = paused ? 'Play' : 'Pause';
    schedule();
  };

  const tabs = slides.map((slide, i) => button(slide.querySelector('h3').textContent, () => { show(i, true); setPaused(true); }));
  const toggle = button('Pause', () => setPaused(!paused));
  toggle.className = 'about-toggle';
  toggle.hidden = calm;

  box.prepend(bar);
  box.classList.add('rotating');
  show(0, false);
  setPaused(paused);

  box.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { hovering = true; schedule(); } });
  box.addEventListener('pointerleave', () => { hovering = false; schedule(); });
  document.addEventListener('visibilitychange', schedule);
  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; schedule(); }, { threshold: 0.3 }).observe(box);
})();
