/* FCIT Student Hub — Team A3 Student Clubs
 Public pages: club directory (index.html) and club profile (club.html).
 Shared helpers here are also used by manage.js.
 All data comes from ../../api/clubs.php with fetch() + JSON.
 Text from the database is always inserted with textContent (never innerHTML)
 so club names/posts cannot inject HTML.
 */
'use strict';

const CLUBS_API = '../../api/clubs.php';
const ME_API = '../../api/auth/me.php';

/* ------------------------------------------------------------------ */
/* Shared helpers                                                      */
/* ------------------------------------------------------------------ */

/** GET the clubs API and return `data`, or throw an Error with the server message. */
async function apiGet(params, signal) {
  const url = CLUBS_API + '?' + new URLSearchParams(params).toString();
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });
  let body;
  try {
    body = await response.json();
  } catch (e) {
    throw new Error('The server returned an invalid response.');
  }
  if (!body.success) {
    const error = new Error(body.message || 'Request failed.');
    error.status = response.status;
    throw error;
  }
  return body.data;
}

/** POST a JSON action to the clubs API with the CSRF token. Throws an Error (with .status) on failure. */
async function apiPost(payload, csrfToken) {
  const response = await fetch(CLUBS_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify(payload),
  });
  let body;
  try {
    body = await response.json();
  } catch (e) {
    const error = new Error('The server returned an invalid response.');
    error.status = response.status;
    throw error;
  }
  if (!body.success) {
    const error = new Error(body.message || 'Request failed.');
    error.status = response.status;
    throw error;
  }
  return body;
}

/** Current signed-in user + CSRF token, or null for visitors. */
async function getSession() {
  try {
    const response = await fetch(ME_API, { credentials: 'same-origin' });
    if (!response.ok) return null;
    const body = await response.json();
    return body.success ? body.data : null;
  } catch (e) {
    return null;
  }
}

/** Small DOM builder: el('a', {href: '#', class: 'x'}, ['text', otherNode]) */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function initials(name) {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
}

function formatDate(value) {
  const date = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Only allow http(s) links in href attributes. */
function safeUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch (e) {
    return null;
  }
}

/** Fill a banner element: focus-area gradient, plus the club's image when it loads. */
function fillBanner(container, club) {
  container.replaceChildren();
  container.dataset.category = club.category || '';
  container.classList.remove('has-image');
  const src = safeUrl(club.banner_url);
  if (!src || !src.startsWith('https://')) return;
  const img = el('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.addEventListener('load', () => container.classList.add('has-image'));
  img.addEventListener('error', () => img.remove()); // broken link: keep the gradient banner
  container.append(img);
}

/** Return a fragment where matches of `query` are wrapped in <mark> (safe: text nodes only). */
function highlight(text, query) {
  const fragment = document.createDocumentFragment();
  const source = String(text);
  const q = query.trim().toLowerCase();
  if (!q) {
    fragment.append(source);
    return fragment;
  }
  let index = 0;
  const lower = source.toLowerCase();
  let found = lower.indexOf(q, index);
  while (found !== -1) {
    fragment.append(source.slice(index, found));
    fragment.append(el('mark', { text: source.slice(found, found + q.length) }));
    index = found + q.length;
    found = lower.indexOf(q, index);
  }
  fragment.append(source.slice(index));
  return fragment;
}

/** POST-based sign out (the shared logout.php requires POST + CSRF). */
function signOutButton(csrfToken) {
  const form = el('form', { method: 'post', action: '../../auth/logout.php', class: 'inline-form' }, [
    el('input', { type: 'hidden', name: 'csrf_token', value: csrfToken }),
    el('button', { type: 'submit', class: 'button ghost small', text: 'Sign out' }),
  ]);
  form.style.display = 'inline';
  return form;
}

function canManageClubs(user) {
  const roles = (user && user.roles) || [];
  return roles.includes('club_coordinator') || roles.includes('admin');
}

/** Fill the account bar shown under the page title. */
async function renderAccountBar(container) {
  if (!container) return null;
  const session = await getSession();
  container.replaceChildren();
  if (!session) {
    container.append(
      el('span', { text: 'Browsing as a visitor.' }),
      el('a', { href: '../../auth/login.php', class: 'button soft small', text: 'Sign in' })
    );
    return null;
  }
  container.append(el('span', {}, ['Signed in as ', el('strong', { text: session.user.name })]));
  if (canManageClubs(session.user)) {
    container.append(el('a', { href: 'manage.php', class: 'button solid small', text: 'Manage my club' }));
  }
  container.append(signOutButton(session.csrf_token));
  return session;
}

/* ------------------------------------------------------------------ */
/* Directory page                                                      */
/* ------------------------------------------------------------------ */

function initDirectory() {
  const form = document.getElementById('filterForm');
  const searchInput = document.getElementById('searchInput');
  const searchError = document.getElementById('searchError');
  const categorySelect = document.getElementById('categorySelect');
  const chipRow = document.getElementById('categoryChips');
  const clearButton = document.getElementById('clearFilters');
  const grid = document.getElementById('clubGrid');
  const resultCount = document.getElementById('resultCount');
  const emptyState = document.getElementById('emptyState');
  const errorState = document.getElementById('errorState');

  let debounceTimer = null;
  let currentRequest = null;

  // Restore filters from the URL so refresh/back keeps the same results.
  const urlParams = new URLSearchParams(window.location.search);
  searchInput.value = urlParams.get('q') || '';
  const initialCategory = urlParams.get('category') || '';

  function validateSearch() {
    const value = searchInput.value.trim();
    if (value.length > 100) {
      searchError.textContent = 'Search text must be 100 characters or less.';
      searchInput.classList.add('invalid');
      return false;
    }
    searchError.textContent = '';
    searchInput.classList.remove('invalid');
    return true;
  }

  function updateUrl(q, category) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (category) params.set('category', category);
    const query = params.toString();
    history.replaceState(null, '', query ? '?' + query : window.location.pathname);
  }

  function syncChips() {
    for (const chip of chipRow.querySelectorAll('.chip')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.value === categorySelect.value));
    }
  }

  function showSkeleton() {
    grid.replaceChildren(...Array.from({ length: 3 }, () => el('div', { class: 'skeleton', 'aria-hidden': 'true' })));
    grid.setAttribute('aria-busy', 'true');
  }

  function clubCard(club, query) {
    const postLabel = club.post_count === 1 ? '1 update' : club.post_count + ' updates';
    const banner = el('div', { class: 'club-banner card-banner', 'aria-hidden': 'true' });
    fillBanner(banner, club);
    return el('a', { class: 'module-card club-card', href: 'club.html?id=' + encodeURIComponent(club.id) }, [
      banner,
      el('div', { class: 'card-top' }, [
        el('span', { class: 'club-avatar', 'aria-hidden': 'true', text: initials(club.name) }),
        el('span', { class: 'badge' }, [highlight(club.category, query)]),
      ]),
      el('h3', {}, [highlight(club.name, query)]),
      el('p', { text: club.description }),
      el('div', { class: 'card-foot' }, [
        el('span', { text: postLabel }),
        el('span', { class: 'card-link', text: 'View profile →' }),
      ]),
    ]);
  }

  async function loadClubs() {
    if (!validateSearch()) return;
    const q = searchInput.value.trim();
    const category = categorySelect.value;
    updateUrl(q, category);
    syncChips();

    if (currentRequest) currentRequest.abort();
    currentRequest = new AbortController();

    errorState.hidden = true;
    emptyState.hidden = true;
    resultCount.textContent = 'Loading clubs…';
    showSkeleton();

    try {
      const params = { action: 'list' };
      if (q) params.q = q;
      if (category) params.category = category;
      const clubs = await apiGet(params, currentRequest.signal);

      grid.replaceChildren(...clubs.map((club) => clubCard(club, q)));
      grid.setAttribute('aria-busy', 'false');
      emptyState.hidden = clubs.length > 0;

      const filters = [];
      if (q) filters.push('“' + q + '”');
      if (category) filters.push(category);
      resultCount.textContent =
        (clubs.length === 1 ? '1 club' : clubs.length + ' clubs') +
        (filters.length ? ' matching ' + filters.join(' in ') : ' in the directory');
    } catch (error) {
      if (error.name === 'AbortError') return; // a newer search replaced this one
      grid.replaceChildren();
      grid.setAttribute('aria-busy', 'false');
      resultCount.textContent = '';
      errorState.textContent = 'Could not load clubs: ' + error.message;
      errorState.hidden = false;
    }
  }

  async function loadCategories() {
    let categories = [];
    try {
      categories = await apiGet({ action: 'categories' });
    } catch (error) {
      categories = [];
    }
    for (const name of categories) {
      categorySelect.append(el('option', { value: name, text: name }));
    }
    const allChip = el('button', { type: 'button', class: 'chip', 'data-value': '', text: 'All' });
    chipRow.append(allChip, ...categories.map((name) =>
      el('button', { type: 'button', class: 'chip', 'data-value': name, text: name })
    ));
    if (categories.includes(initialCategory)) categorySelect.value = initialCategory;
  }

  // ---- Events ----
  searchInput.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(loadClubs, 300); // live search while typing
  });
  categorySelect.addEventListener('change', loadClubs);
  chipRow.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    categorySelect.value = chip.dataset.value;
    loadClubs();
  });
  clearButton.addEventListener('click', () => {
    searchInput.value = '';
    categorySelect.value = '';
    loadClubs();
    searchInput.focus();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(debounceTimer);
    loadClubs();
  });

  renderAccountBar(document.getElementById('accountBar'));
  loadCategories().then(loadClubs);
}

/* ------------------------------------------------------------------ */
/* Profile page                                                        */
/* ------------------------------------------------------------------ */

function initProfile() {
  const errorState = document.getElementById('errorState');
  const body = document.getElementById('profileBody');
  const interestPanel = document.getElementById('interestPanel');
  const interestBody = document.getElementById('interestBody');
  const interestCount = document.getElementById('interestCount');
  const id = new URLSearchParams(window.location.search).get('id');

  let club = null;
  let session = null;
  let interestTotal = 0;

  function showError(message) {
    document.getElementById('clubName').textContent = 'Club not available';
    document.getElementById('clubAvatar').textContent = '!';
    errorState.replaceChildren(
      el('b', { text: message }),
      el('a', { href: 'index.html', text: '← Back to all clubs' })
    );
    errorState.hidden = false;
    body.hidden = true;
  }

  if (!/^[1-9]\d*$/.test(id || '')) {
    showError('No valid club was selected.');
    return;
  }

  function postCard(post) {
    return el('article', { class: 'post-card' }, [
      el('h3', { text: post.title }),
      el('div', { class: 'post-meta', text: formatDate(post.created_at) + ' · ' + post.author_name }),
      el('p', { text: post.body }),
    ]);
  }

  /* ---------- Membership interest ---------- */

  function renderInterestCount() {
    interestCount.textContent = interestTotal === 0
      ? 'Be the first to show interest.'
      : interestTotal === 1 ? '1 student is interested.' : interestTotal + ' students are interested.';
  }

  function notice(text, tone = '') {
    return el('div', { class: 'interest-notice ' + tone, role: 'status', text });
  }

  function renderInterestForm(errorText = '') {
    const textarea = el('textarea', {
      id: 'interestMessage', name: 'message', rows: '3', maxlength: '300',
      placeholder: 'Optional: tell the club what you are interested in',
    });
    const counter = el('span', { text: '0' });
    const error = el('small', { class: 'field-error', role: 'alert', text: errorText });
    const button = el('button', { type: 'submit', class: 'button solid', text: 'I’m interested' });
    const form = el('form', { class: 'interest-form', novalidate: true }, [
      el('div', { class: 'field' }, [
        el('label', { for: 'interestMessage', text: 'Message to the coordinator' }),
        textarea,
        el('div', { class: 'field-foot' }, [error, el('small', { class: 'field-hint' }, [counter, '/300'])]),
      ]),
      button,
    ]);

    textarea.addEventListener('input', () => {
      counter.textContent = String(textarea.value.length);
      error.textContent = '';
      textarea.classList.remove('invalid');
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const message = textarea.value.trim();
      if (message.length > 300) {
        error.textContent = 'Message must be 300 characters or less.';
        textarea.classList.add('invalid');
        textarea.focus();
        return;
      }
      button.disabled = true;
      button.textContent = 'Sending…';
      try {
        const result = await apiPost({ action: 'submit_interest', club_id: club.id, message }, session.csrf_token);
        interestTotal += 1;
        renderInterestCount();
        renderInterestStatus(result.data.interest, result.message);
      } catch (err) {
        button.disabled = false;
        button.textContent = 'I’m interested';
        error.textContent = err.status === 401 ? 'Your session ended. Please sign in again.' : err.message;
      }
    });

    interestBody.replaceChildren(form);
  }

  function renderInterestStatus(interest, flash = '') {
    const nodes = [];
    if (flash) nodes.push(notice(flash, 'success'));

    if (interest.status === 'new') {
      nodes.push(el('p', { class: 'interest-state' }, [
        el('strong', { text: 'Interest sent' }),
        ' on ' + formatDate(interest.created_at) + '. The coordinator will contact you.',
      ]));
    } else if (interest.status === 'contacted') {
      nodes.push(el('p', { class: 'interest-state' }, [
        el('strong', { text: 'The club has contacted you' }),
        ' about joining. Check your demo email.',
      ]));
    } else if (interest.status === 'archived') {
      nodes.push(el('p', { class: 'interest-state', text: 'Your request was closed by the club.' }));
    }
    if (interest.message) {
      nodes.push(el('blockquote', { class: 'interest-message', text: interest.message }));
    }

    if (interest.status === 'new' || interest.status === 'contacted') {
      const withdraw = el('button', { type: 'button', class: 'button ghost small', text: 'Withdraw interest' });
      withdraw.addEventListener('click', async () => {
        if (!window.confirm('Withdraw your interest in ' + club.name + '?')) return;
        withdraw.disabled = true;
        try {
          const result = await apiPost({ action: 'withdraw_interest', club_id: club.id }, session.csrf_token);
          interestTotal = Math.max(0, interestTotal - 1);
          renderInterestCount();
          renderInterestForm();
          interestBody.prepend(notice(result.message));
        } catch (err) {
          withdraw.disabled = false;
          interestBody.prepend(notice(err.message, 'error'));
        }
      });
      nodes.push(withdraw);
    }
    interestBody.replaceChildren(...nodes);
  }

  async function loadInterestPanel(data) {
    interestTotal = data.club.interest_count || 0;
    renderInterestCount();

    if (club.status !== 'active') {
      interestPanel.hidden = true;
      return;
    }
    interestPanel.hidden = false;

    session = await getSession();
    if (!session) {
      interestBody.replaceChildren(
        el('p', { class: 'interest-state', text: 'Sign in with your demo account to tell this club you want to join.' }),
        el('a', { href: '../../auth/login.php', class: 'button soft', text: 'Sign in to join' })
      );
      return;
    }
    if (data.is_owner) {
      interestBody.replaceChildren(
        el('p', { class: 'interest-state', text: 'You coordinate this club. Interested students appear on your management page.' }),
        el('a', { href: 'manage.php?club_id=' + encodeURIComponent(club.id), class: 'button soft', text: 'View interested students' })
      );
      return;
    }
    try {
      const result = await apiGet({ action: 'my_interest', club_id: club.id });
      const interest = result.interest;
      if (interest && interest.status !== 'withdrawn') renderInterestStatus(interest);
      else renderInterestForm();
    } catch (err) {
      interestBody.replaceChildren(notice(err.message, 'error'));
    }
  }

  /* ---------- Load profile ---------- */

  async function loadProfile() {
    try {
      const data = await apiGet({ action: 'detail', id });
      club = data.club;

      document.title = club.name + ' | FCIT Student Hub';
      document.getElementById('crumbName').textContent = club.name;
      document.getElementById('clubAvatar').textContent = initials(club.name);
      document.getElementById('clubName').textContent = club.name;
      document.getElementById('clubCategory').textContent = club.category;
      document.getElementById('clubArchived').hidden = club.status !== 'archived';
      document.getElementById('clubMeta').textContent =
        'Coordinator: ' + club.owner_name + ' · On the hub since ' + formatDate(club.created_at);
      document.getElementById('clubDescription').textContent = club.description;
      fillBanner(document.getElementById('clubBanner'), club);

      const contact = document.getElementById('clubContact');
      const actions = document.getElementById('profileActions');
      const link = safeUrl(club.contact_url);
      contact.replaceChildren();
      actions.replaceChildren();
      if (link) {
        contact.append(el('a', { href: link, target: '_blank', rel: 'noopener noreferrer', text: link }));
        actions.append(el('a', {
          href: link, target: '_blank', rel: 'noopener noreferrer',
          class: 'button soft', text: 'Contact the club ↗',
        }));
      } else {
        contact.textContent = 'No contact link provided.';
      }
      if (data.can_manage) {
        actions.append(el('a', {
          href: 'manage.php?club_id=' + encodeURIComponent(club.id),
          class: 'button solid', text: 'Manage this club',
        }));
      }

      const list = document.getElementById('postList');
      list.replaceChildren(...data.posts.map(postCard));
      document.getElementById('postsEmpty').hidden = data.posts.length > 0;
      document.getElementById('postCount').textContent =
        data.posts.length === 1 ? '1 post' : data.posts.length + ' posts';

      body.hidden = false;
      loadInterestPanel(data);
    } catch (error) {
      showError(error.message === 'Club not found.' ? 'This club was not found or is archived.' : error.message);
    }
  }

  loadProfile();
}

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */

document.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'directory') initDirectory();
  if (page === 'profile') initProfile();
});