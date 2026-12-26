'use strict';

// One topic at a time, chosen by the address (/help#upkeep). Without this file
// every guide is simply on the page, one after another.
(() => {
  const main = document.getElementById('helpMain');
  const menu = document.getElementById('helpMenu');
  const search = document.getElementById('helpSearch');
  const none = document.getElementById('helpNone');
  const topics = [...main.querySelectorAll('.help-topic')];
  const links = [...menu.querySelectorAll('a[data-topic]')];
  const groups = [...menu.querySelectorAll('nav details')];
  const phone = window.matchMedia('(max-width: 800px)');

  function show() {
    const target = document.getElementById(location.hash.slice(1));
    const current = target?.closest('.help-topic') ?? topics[0];
    for (const topic of topics) topic.hidden = topic !== current;
    for (const link of links) {
      const active = link.dataset.topic === current.id;
      if (active) {
        link.setAttribute('aria-current', 'page');
        link.closest('details').open = true;
      } else link.removeAttribute('aria-current');
    }
    if (phone.matches) menu.open = false;
    // The topic was hidden when the browser looked for the anchor.
    if (target && target !== current) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }

  const opened = new Map(groups.map(group => [group, group.open]));
  search.addEventListener('input', () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let found = 0;
    for (const link of links) {
      const text = document.getElementById(link.dataset.topic).textContent.toLowerCase();
      const match = words.every(word => text.includes(word));
      link.parentElement.hidden = !match;
      if (match) found++;
    }
    for (const group of groups) {
      group.hidden = !group.querySelector('li:not([hidden])');
      group.open = words.length ? true : opened.get(group);
    }
    if (words.length) menu.open = true;
    none.hidden = found > 0;
  });

  // Tapping the topic already shown should still close the menu on a phone.
  menu.addEventListener('click', (event) => {
    if (phone.matches && event.target.closest('a')) menu.open = false;
  });
  window.addEventListener('hashchange', show);
  show();
})();
