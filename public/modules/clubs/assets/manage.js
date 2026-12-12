/* FCIT Student Hub — Team A3: club management page (manage.php).
 * Loaded AFTER clubs.js and reuses its helpers: apiGet, el, initials, formatDate, safeUrl, CLUBS_API.
 * Every change is sent with fetch() as JSON + the CSRF token. The PHP API checks
 * permission and club ownership again, so hiding buttons here is only for usability.
 */
'use strict';

const CSRF_TOKEN = document.querySelector('meta[name="csrf-token"]')?.content || '';

/** POST a JSON action to the clubs API. Throws an Error (with .status) on failure. */
async function apiPost(payload) {
  const response = await fetch(CLUBS_API, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRF-Token': CSRF_TOKEN,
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

function initManage() {
  const isAdmin = document.body.dataset.isAdmin === '1';

  // ---- Elements ----
  const toastBox = document.getElementById('toast');
  const clubList = document.getElementById('clubList');
  const newClubBtn = document.getElementById('newClubBtn');
  const noClubs = document.getElementById('noClubs');

  const clubPanel = document.getElementById('clubPanel');
  const clubForm = document.getElementById('clubForm');
  const clubFormMode = document.getElementById('clubFormMode');
  const clubFormTitle = document.getElementById('clubFormTitle');
  const clubStatus = document.getElementById('clubStatus');
  const viewPublic = document.getElementById('viewPublic');
  const clubName = document.getElementById('clubName');
  const clubCategory = document.getElementById('clubCategory');
  const clubDescription = document.getElementById('clubDescription');
  const clubContact = document.getElementById('clubContact');
  const clubSaveBtn = document.getElementById('clubSaveBtn');
  const clubCancelBtn = document.getElementById('clubCancelBtn');
  const clubArchiveBtn = document.getElementById('clubArchiveBtn');

  const postsPanel = document.getElementById('postsPanel');
  const postSummary = document.getElementById('postSummary');
  const postForm = document.getElementById('postForm');
  const postFormTitle = document.getElementById('postFormTitle');
  const postTitle = document.getElementById('postTitle');
  const postBody = document.getElementById('postBody');
  const postSaveBtn = document.getElementById('postSaveBtn');
  const postCancelBtn = document.getElementById('postCancelBtn');
  const postFilter = document.querySelector('.post-filter');
  const postList = document.getElementById('managePostList');
  const noPosts = document.getElementById('noPosts');

  // ---- State ----
  let clubs = [];
  let selectedClub = null;   // null while creating a new club
  let posts = [];
  let statusFilter = 'all';
  let editingPostId = null;
  let toastTimer = null;

  // ---- Small UI helpers ----
  function toast(message, isError = false) {
    toastBox.textContent = message;
    toastBox.classList.toggle('error', isError);
    toastBox.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.hidden = true; }, isError ? 6000 : 3500);
  }

  function handleError(error) {
    if (error.status === 401) {
      toast('Your session has ended. Please sign in again.', true);
      setTimeout(() => { window.location.href = '../../auth/login.php'; }, 1500);
      return;
    }
    toast(error.message, true);
  }

  function setBusy(button, busy, busyText) {
    if (busy) {
      button.dataset.label = button.textContent;
      button.textContent = busyText;
      button.disabled = true;
    } else {
      button.textContent = button.dataset.label || button.textContent;
      button.disabled = false;
    }
  }

  function setFieldError(input, message) {
    const slot = document.querySelector('.field-error[data-for="' + input.id + '"]');
    if (slot) slot.textContent = message || '';
    input.classList.toggle('invalid', Boolean(message));
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function clearErrors(form) {
    for (const input of form.querySelectorAll('input, select, textarea')) setFieldError(input, '');
  }

  function updateCounter(input) {
    const counter = document.querySelector('[data-count-for="' + input.id + '"]');
    if (counter) counter.textContent = String(input.value.length);
  }

  for (const input of [clubDescription, postTitle, postBody]) {
    input.addEventListener('input', () => updateCounter(input));
  }
  // Clear a field's error as soon as the user fixes it.
  for (const input of document.querySelectorAll('#clubForm input, #clubForm select, #clubForm textarea, #postForm input, #postForm textarea')) {
    input.addEventListener('input', () => setFieldError(input, ''));
  }

  // ---- Client-side validation (mirrors the PHP rules) ----
  function validateClubForm() {
    clearErrors(clubForm);
    const data = {
      name: clubName.value.trim(),
      category: clubCategory.value,
      description: clubDescription.value.trim(),
      contact_url: clubContact.value.trim(),
    };
    let firstInvalid = null;
    const fail = (input, message) => {
      setFieldError(input, message);
      if (!firstInvalid) firstInvalid = input;
    };

    if (data.name.length < 3 || data.name.length > 120) fail(clubName, 'Club name must be 3–120 characters.');
    if (!data.category) fail(clubCategory, 'Please choose a focus area.');
    if (data.description.length < 10 || data.description.length > 2000) {
      fail(clubDescription, 'Introduction must be 10–2000 characters.');
    }
    if (data.contact_url && !safeUrl(data.contact_url)) {
      fail(clubContact, 'Enter a full link starting with http:// or https://');
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return null;
    }
    return data;
  }

  function validatePostForm() {
    clearErrors(postForm);
    const data = { title: postTitle.value.trim(), body: postBody.value.trim() };
    let firstInvalid = null;
    if (data.title.length < 3 || data.title.length > 150) {
      setFieldError(postTitle, 'Title must be 3–150 characters.');
      firstInvalid = postTitle;
    }
    if (data.body.length < 5 || data.body.length > 3000) {
      setFieldError(postBody, 'Post must be 5–3000 characters.');
      firstInvalid = firstInvalid || postBody;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return null;
    }
    return data;
  }

  // ---- Club list (sidebar) ----
  function renderClubList() {
    clubList.replaceChildren();
    if (clubs.length === 0) {
      clubList.append(el('li', { class: 'muted', text: 'No clubs yet.' }));
      return;
    }
    for (const club of clubs) {
      const statusText = club.status === 'archived' ? 'Archived' : club.category;
      const button = el('button', {
        type: 'button',
        'aria-current': selectedClub && selectedClub.id === club.id ? 'true' : 'false',
      }, [
        el('span', { class: 'club-avatar', 'aria-hidden': 'true', text: initials(club.name) }),
        el('span', { class: 'pick-text' }, [
          el('strong', { text: club.name }),
          el('small', { class: club.status === 'archived' ? 'archived' : '', text: statusText }),
        ]),
      ]);
      button.addEventListener('click', () => selectClub(club.id));
      clubList.append(el('li', {}, [button]));
    }
  }

  async function loadClubs(selectId) {
    try {
      const data = await apiGet({ action: 'my_clubs' });
      clubs = data.clubs;
      noClubs.hidden = clubs.length > 0;
      const fromUrl = Number(new URLSearchParams(window.location.search).get('club_id'));
      const wanted = selectId || fromUrl;
      const target = clubs.find((c) => c.id === wanted) || clubs[0];
      if (target) {
        await selectClub(target.id);
      } else {
        clubPanel.hidden = true;
        postsPanel.hidden = true;
        renderClubList();
      }
    } catch (error) {
      clubList.replaceChildren(el('li', { class: 'muted', text: 'Could not load clubs.' }));
      handleError(error);
    }
  }

  // ---- Club form: edit / create ----
  function fillClubForm(club) {
    clearErrors(clubForm);
    clubName.value = club ? club.name : '';
    clubCategory.value = club ? club.category : '';
    clubDescription.value = club ? club.description : '';
    clubContact.value = club && club.contact_url ? club.contact_url : '';
    updateCounter(clubDescription);
  }

  async function selectClub(id) {
    const club = clubs.find((c) => c.id === id);
    if (!club) return;
    selectedClub = club;
    history.replaceState(null, '', '?club_id=' + club.id);

    clubPanel.hidden = false;
    noClubs.hidden = true;
    clubFormMode.textContent = 'Club profile';
    clubFormTitle.textContent = club.name;
    clubStatus.textContent = club.status === 'archived' ? 'Archived' : 'Active';
    clubStatus.className = 'badge status-badge ' + club.status;
    viewPublic.hidden = false;
    viewPublic.href = 'club.html?id=' + encodeURIComponent(club.id);
    clubSaveBtn.textContent = 'Save changes';
    clubCancelBtn.hidden = true;
    clubArchiveBtn.hidden = false;
    clubArchiveBtn.textContent = club.status === 'archived' ? 'Restore club' : 'Archive club';
    clubArchiveBtn.className = club.status === 'archived' ? 'button soft' : 'button danger';
    fillClubForm(club);
    renderClubList();

    resetPostForm();
    statusFilter = 'all';
    postForm.hidden = club.status === 'archived';
    postsPanel.hidden = false;
    await loadPosts();
  }

  function startCreate() {
    selectedClub = null;
    history.replaceState(null, '', window.location.pathname);
    clubPanel.hidden = false;
    postsPanel.hidden = true;
    noClubs.hidden = true;
    clubFormMode.textContent = 'New club';
    clubFormTitle.textContent = 'Create a club profile';
    clubStatus.textContent = 'New';
    clubStatus.className = 'badge status-badge new';
    viewPublic.hidden = true;
    clubSaveBtn.textContent = 'Create club';
    clubCancelBtn.hidden = clubs.length === 0;
    clubArchiveBtn.hidden = true;
    fillClubForm(null);
    renderClubList();
    clubName.focus();
  }

  clubForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = validateClubForm();
    if (!data) return;
    const creating = selectedClub === null;
    setBusy(clubSaveBtn, true, creating ? 'Creating…' : 'Saving…');
    try {
      const payload = creating
        ? { action: 'create_club', ...data }
        : { action: 'update_club', id: selectedClub.id, ...data };
      const result = await apiPost(payload);
      toast(result.message);
      setBusy(clubSaveBtn, false);
      await loadClubs(result.data.id);
    } catch (error) {
      setBusy(clubSaveBtn, false);
      handleError(error);
    }
  });

  clubCancelBtn.addEventListener('click', () => {
    if (clubs.length) selectClub(clubs[0].id);
  });

  clubArchiveBtn.addEventListener('click', async () => {
    if (!selectedClub) return;
    const archiving = selectedClub.status !== 'archived';
    const question = archiving
      ? 'Archive "' + selectedClub.name + '"? It will be hidden from the public directory (you can restore it later).'
      : 'Restore "' + selectedClub.name + '" to the public directory?';
    if (!window.confirm(question)) return;
    setBusy(clubArchiveBtn, true, archiving ? 'Archiving…' : 'Restoring…');
    try {
      const result = await apiPost({ action: archiving ? 'archive_club' : 'restore_club', id: selectedClub.id });
      toast(result.message);
      setBusy(clubArchiveBtn, false);
      await loadClubs(selectedClub.id);
    } catch (error) {
      setBusy(clubArchiveBtn, false);
      handleError(error);
    }
  });

  newClubBtn.addEventListener('click', startCreate);

  // ---- Posts ----
  function resetPostForm() {
    editingPostId = null;
    postForm.reset();
    clearErrors(postForm);
    updateCounter(postTitle);
    updateCounter(postBody);
    postForm.classList.remove('editing');
    postFormTitle.textContent = 'Publish a new post';
    postSaveBtn.textContent = 'Publish post';
    postCancelBtn.hidden = true;
  }

  function startEditPost(post) {
    editingPostId = post.id;
    postForm.hidden = false;
    clearErrors(postForm);
    postTitle.value = post.title;
    postBody.value = post.body;
    updateCounter(postTitle);
    updateCounter(postBody);
    postForm.classList.add('editing');
    postFormTitle.textContent = 'Editing: ' + post.title;
    postSaveBtn.textContent = 'Save post';
    postCancelBtn.hidden = false;
    postForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    postTitle.focus();
  }

  function renderPosts() {
    const published = posts.filter((p) => p.status === 'published').length;
    postSummary.textContent = published + ' published · ' + (posts.length - published) + ' archived';

    for (const chip of postFilter.querySelectorAll('.chip')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.status === statusFilter));
    }

    const visible = statusFilter === 'all' ? posts : posts.filter((p) => p.status === statusFilter);
    postList.replaceChildren(...visible.map((post) => {
      const archived = post.status === 'archived';
      const editBtn = el('button', { type: 'button', class: 'button ghost small', text: 'Edit' });
      const toggleBtn = el('button', {
        type: 'button',
        class: archived ? 'button soft small' : 'button danger small',
        text: archived ? 'Restore' : 'Archive',
      });
      editBtn.addEventListener('click', () => startEditPost(post));
      toggleBtn.addEventListener('click', () => togglePost(post, toggleBtn));

      return el('li', { class: 'manage-post' + (archived ? ' archived' : '') }, [
        el('div', {}, [
          el('h4', { text: post.title }),
          el('div', {
            class: 'post-meta',
            text: formatDate(post.created_at) + ' · ' + post.author_name + (archived ? ' · Archived (hidden from public)' : ' · Published'),
          }),
          el('p', { text: post.body }),
        ]),
        el('div', { class: 'post-buttons' }, [editBtn, toggleBtn]),
      ]);
    }));
    noPosts.hidden = visible.length > 0;
  }

  async function loadPosts() {
    if (!selectedClub) return;
    try {
      posts = await apiGet({ action: 'manage_posts', club_id: selectedClub.id });
      renderPosts();
    } catch (error) {
      postList.replaceChildren();
      handleError(error);
    }
  }

  async function togglePost(post, button) {
    const archiving = post.status !== 'archived';
    if (archiving && !window.confirm('Archive "' + post.title + '"? It will be hidden from the club profile.')) return;
    setBusy(button, true, '…');
    try {
      const result = await apiPost({ action: archiving ? 'archive_post' : 'restore_post', id: post.id });
      toast(result.message);
      if (editingPostId === post.id) resetPostForm();
      await loadPosts();
    } catch (error) {
      setBusy(button, false);
      handleError(error);
    }
  }

  postForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!selectedClub) return;
    const data = validatePostForm();
    if (!data) return;
    const editing = editingPostId !== null;
    setBusy(postSaveBtn, true, editing ? 'Saving…' : 'Publishing…');
    try {
      const payload = editing
        ? { action: 'update_post', id: editingPostId, ...data }
        : { action: 'create_post', club_id: selectedClub.id, ...data };
      const result = await apiPost(payload);
      toast(result.message);
      setBusy(postSaveBtn, false);
      resetPostForm();
      statusFilter = 'all';
      await loadPosts();
      const first = postList.querySelector('.manage-post');
      if (first && !editing) first.classList.add('new');
    } catch (error) {
      setBusy(postSaveBtn, false);
      handleError(error);
    }
  });

  postCancelBtn.addEventListener('click', resetPostForm);

  postFilter.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    statusFilter = chip.dataset.status;
    renderPosts();
  });

  // ---- Start ----
  (async () => {
    try {
      const categories = await apiGet({ action: 'categories' });
      for (const name of categories) clubCategory.append(el('option', { value: name, text: name }));
    } catch (error) {
      handleError(error);
    }
    await loadClubs();
    if (!isAdmin && clubs.length === 0) startCreate();
  })();
}

document.addEventListener('DOMContentLoaded', initManage);