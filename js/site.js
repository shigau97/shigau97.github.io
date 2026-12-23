(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text }, props);
  const plain = html => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim();

  /* Light / dark theme, remembered between visits */
  const root = document.documentElement;
  $('#theme').onclick = () => {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch {}
  };

  /* Menu button on phones */
  const menuButton = $('#menu-button');
  const setMenu = open => menuButton.setAttribute('aria-expanded', open);
  menuButton.onclick = () => setMenu(menuButton.getAttribute('aria-expanded') !== 'true');
  $('#menu').addEventListener('click', e => { if (e.target.closest('a, #open-search')) setMenu(false); });
  document.addEventListener('click', e => { if (!e.target.closest('.nav')) setMenu(false); });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && menuButton.getAttribute('aria-expanded') === 'true') { setMenu(false); menuButton.focus(); }
  });

  /* Highlight the current section in the navigation */
  const navLinks = $$('.nav a');
  const sections = navLinks.map(a => $(a.getAttribute('href')));
  const mark = () => {
    let now = 0;
    sections.forEach((s, i) => { if (s.getBoundingClientRect().top < 160) now = i; });
    if (innerHeight + scrollY >= root.scrollHeight - 4) now = sections.length - 1;
    navLinks.forEach((a, i) => i === now ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  };
  addEventListener('scroll', mark, { passive: true });
  mark();

  /* Back-to-top button, shown after scrolling down */
  const toTop = $('#to-top');
  const showTop = () => { toTop.hidden = scrollY < 400; };
  addEventListener('scroll', showTop, { passive: true });
  showTop();
  toTop.onclick = () => scrollTo({ top: 0 });

  /* Citation counts, from gs_data.json (refreshed by the GitHub Action) */
  const scholar = id => 'https://scholar.google.com/citations?view_op=view_citation&hl=en&user=93eurFsAAAAJ&citation_for_view=' + encodeURIComponent(id);
  const key = t => (t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  fetch('gs_data.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(data => {
    const updated = new Date(String(data.updated).slice(0, 10) + 'T12:00');
    const asOf = isNaN(updated) ? '' : ` (${updated.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })})`;
    if (data.citedby) $('#citations').textContent = `Cited ${data.citedby} times on Google Scholar${asOf}.`;
    for (const [id, pub] of Object.entries(data.publications || {})) {
      let item = $$('#papers .item, #press .item').find(n => n.dataset.scholar === id || key($('h3', n).textContent) === key(pub.bib?.title));
      if (!item) { // a new paper on Scholar that is not in index.html yet
        item = el('article', '', { className: 'item' });
        const h = el('h3', '');
        h.append(el('a', pub.bib?.title || 'Untitled', { href: scholar(id) }));
        item.append(h, el('span', pub.bib?.pub_year || '', { className: 'when' }));
        $('#paper-list').prepend(item);
      }
      const n = Number(pub.num_citations);
      if (n > 0) {
        const p = el('p', `Cited ${n} ${n === 1 ? 'time' : 'times'}`);
        const actions = $('.actions', item);
        actions ? actions.append(el('span', p.textContent)) : item.append(p);
      }
    }
  }).catch(e => console.warn('Citation data unavailable:', e));

  /* Latest blog posts. What is already in index.html stays if a feed fails or is empty. */
  const showPosts = (list, posts) => {
    if (!posts.length) return;
    $(list).replaceChildren(...posts.map(({ title, link, date, text }) => {
      const item = el('article', '', { className: 'item' });
      const h = el('h3', '');
      const a = el('a', title);
      if (/^https:\/\//.test(link)) a.href = link;
      h.append(a);
      const when = new Date(date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      item.append(h, el('time', when, { dateTime: date }));
      if (text) item.append(el('p', text.length > 220 ? text.slice(0, 220).replace(/\s\S*$/, '') + '…' : text));
      return item;
    }));
  };
  const getJSON = url => fetch(url).then(r => r.ok ? r.json() : Promise.reject(r.status));

  // Technical: Medium. Browsers cannot read Medium's feed directly, so rss2json.com converts it.
  const medium = 'https://medium.com/feed/@shigau97';
  getJSON('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(medium))
    .then(data => showPosts('#medium-list', (data.items || []).slice(0, 5).map(post => {
      const body = new DOMParser().parseFromString(post.description || '', 'text/html');
      const text = $$('p', body).map(p => p.textContent.trim()).filter(Boolean).join(' ');
      return { title: plain(post.title), link: post.link.split('?')[0], date: post.pubDate.replace(' ', 'T') + 'Z', text };
    }))).catch(e => console.warn('Medium posts unavailable:', e));

  // Life & experiences: WordPress
  getJSON('https://public-api.wordpress.com/wp/v2/sites/shigau97.wordpress.com/posts?per_page=5&_fields=date,link,title,excerpt')
    .then(posts => showPosts('#post-list', posts.map(post => ({
      title: plain(post.title.rendered), link: post.link, date: post.date,
      text: plain(post.excerpt.rendered).replace(/\s*\[…\]$/, '…')
    })))).catch(e => console.warn('WordPress posts unavailable:', e));

  /* Search */
  const box = $('#search'), input = $('#query'), results = $('#results');
  const search = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = $$('main .item').filter(i => words.every(w => i.textContent.toLowerCase().includes(w)));
    results.replaceChildren(...hits.map(i => {
      const a = el('a', $('h3', i).textContent.trim(), { href: '#' });
      a.append(el('small', $('h2', i.closest('section')).textContent));
      a.onclick = e => { e.preventDefault(); box.close(); i.scrollIntoView({ block: 'center' }); };
      return a;
    }));
    if (!hits.length) results.append(el('p', 'Nothing found.'));
  };
  const open = () => { if (!box.open) { input.value = ''; search(); box.showModal(); input.focus(); } };
  $('#open-search').onclick = open;
  input.oninput = search;
  $('form', box).onsubmit = e => { e.preventDefault(); $('a', results)?.click(); };
  $('#close-search').onclick = () => box.close();
  box.onclick = e => { if (e.target === box) box.close(); };
  addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); }
  });
  if (!/Mac|iPhone|iPad/.test(navigator.platform)) $('.nav kbd').textContent = 'Ctrl K';
})();
