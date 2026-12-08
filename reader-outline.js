(() => {
  if (window.parent === window) return;

  let sections = [];
  let activeId;
  let pendingScrollUpdate = false;
  const post = message => window.parent.postMessage(message, '*');
  const labelOf = element => element.textContent.replace(/\s+/g, ' ').trim();

  function linkTarget(link) {
    const hash = link.getAttribute('href').slice(1);
    try { return document.getElementById(decodeURIComponent(hash)); }
    catch { return document.getElementById(hash); }
  }

  function collectSections() {
    const outlines = [...document.querySelectorAll('#toc, nav, [role="doc-toc"]')];
    const toc = outlines.find(element => element.id === 'toc' || element.getAttribute('role') === 'doc-toc' ||
      /daftar isi|table of contents/i.test(element.getAttribute('aria-label') || labelOf(element.querySelector('h2, strong') || element)));
    const links = [...(toc?.querySelectorAll('a[href^="#"]') || [])];
    const linked = new Map();
    for (const link of links) {
      const target = linkTarget(link);
      const label = labelOf(link);
      if (target?.id && label && !linked.has(target.id)) linked.set(target.id, { target, label });
    }
    if (linked.size) return [...linked.values()];

    const headings = [...document.querySelectorAll('h2, h3')];
    const nested = headings.some(heading => heading.localName === 'h2');
    let nextId = 1;
    return headings.filter(heading => labelOf(heading) && (!toc || !toc.contains(heading))).map(target => {
      if (!target.id) {
        while (document.getElementById(`study-heading-${nextId}`)) nextId++;
        target.id = `study-heading-${nextId++}`;
      }
      return { target, label: labelOf(target), nested: nested && target.localName === 'h3' };
    });
  }

  function updateActive() {
    pendingScrollUpdate = false;
    let active = sections[0];
    for (const section of sections) {
      if (section.target.getBoundingClientRect().top <= 72) active = section;
    }
    if (active && active.target.id !== activeId) {
      activeId = active.target.id;
      post({ type: 'lab:outline-active', id: activeId });
    }
  }

  window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    if (event.data?.type === 'lab:outline-request') {
      sections = collectSections();
      post({ type: 'lab:outline', sections: sections.map(({ target, label, nested }) => ({ id: target.id, label, nested })) });
      activeId = undefined;
      updateActive();
    }
    if (event.data?.type === 'lab:outline-jump') {
      const section = sections.find(({ target }) => target.id === event.data.id);
      section?.target.scrollIntoView({ block: 'start' });
    }
  });

  window.addEventListener('scroll', () => {
    if (pendingScrollUpdate || !sections.length) return;
    pendingScrollUpdate = true;
    requestAnimationFrame(updateActive);
  }, { passive: true });
})();
