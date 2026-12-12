/* FCIT Student Hub — Team A3: club management page (manage.php).
 Loaded AFTER clubs.js and reuses its helpers: apiGet, apiPost, el, initials, formatDate, safeUrl, fillBanner.
 Every change is sent with fetch() as JSON + the CSRF token. The PHP API checks
 permission and club ownership again, so hiding buttons here is only for usability.
 */
'use strict';

const CSRF_TOKEN = document.querySelector('meta[name="csrf-token"]')?.content || '';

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
  const clubBannerUrl = document.getElementById('clubBannerUrl');
  const bannerHostsHint = document.getElementById('bannerHosts');
  const bannerPreview = document.getElementById('bannerPreview');
  const bannerPreviewNote = document.getElementById('bannerPreviewNote');
  const clubSaveBtn = document.getElementById('clubSaveBtn');
  const clubCancelBtn = document.getElementById('clubCancelBtn');
  const clubArchiveBtn = document.getElementById('clubArchiveBtn');

  const interestsPanel = document.getElementById('interestsPanel');
  const interestSummary = document.getElementById('interestSummary');
  const interestFilter = document.getElementById('interestFilter');
  const interestList = document.getElementById('interestList');
  const noInterests = document.getElementById('noInterests');

  const postsPanel = document.getElementById('postsPanel');
  const postSummary = document.getElementById('postSummary');
  const postForm = document.getElementById('postForm');
  const postFormTitle = document.getElementById('postFormTitle');
  const postTitle = document.getElementById('postTitle');
  const postBody = document.getElementById('postBody');
  const postSaveBtn = document.getElementById('postSaveBtn');
  const postCancelBtn = document.getElementById('postCancelBtn');
  const postFilter = document.getElementById('postFilter');
  const postList = document.getElementById('managePostList');
  const noPosts = document.getElementById('noPosts');

  // ---- State ----
  let clubs = [];
  let selectedClub = null;   // null while creating a new club
  let posts = [];
  let interests = [];
  let bannerHosts = [];
  let postStatusFilter = 'all';
  let interestStatusFilter = 'all';
  let editingPostId = null;
  let toastTimer = null;
  let previewTimer = null;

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

  function post(payload) {
    return apiPost(payload, CSRF_TOKEN);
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

  // ---- Banner link: approved hosts + live preview ----
  function isApprovedBanner(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && bannerHosts.includes(url.hostname.toLowerCase()) && value.length <= 500;
    } catch (e) {
      return false;
    }
  }

  function updateBannerPreview() {
    const value = clubBannerUrl.value.trim();
    const category = clubCategory.value;
    if (value && !isApprovedBanner(value)) {
      fillBanner(bannerPreview, { category, banner_url: null });
      bannerPreviewNote.textContent = 'This link is not from an approved host, so it cannot be saved.';
      return;
    }
    fillBanner(bannerPreview, { category, banner_url: value || null });
    bannerPreviewNote.textContent = value
      ? 'Preview of your banner image. If the image cannot load, the focus-area banner is shown.'
      : 'Preview. Without an image, the focus-area banner is shown.';
  }

  clubBannerUrl.addEventListener('input', () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updateBannerPreview, 400);
  });
  clubCategory.addEventListener('change', updateBannerPreview);

  // ---- Client-side validation (mirrors the PHP rules) ----
  function validateClubForm() {
    clearErrors(clubForm);
    const data = {
      name: clubName.value.trim(),
      category: clubCategory.value,
      description: clubDescription.value.trim(),
      contact_url: clubContact.value.trim(),
      banner_url: clubBannerUrl.value.trim(),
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
    if (data.banner_url && !isApprovedBanner(data.banner_url)) {
      fail(clubBannerUrl, 'Use an https image link from: ' + bannerHosts.join(', '));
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
        club.new_interest_count > 0
          ? el('span', { class: 'new-count', title: 'New membership requests', text: String(club.new_interest_count) })
          : null,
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
        interestsPanel.hidden = true;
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
    clubBannerUrl.value = club && club.banner_url ? club.banner_url : '';
    updateCounter(clubDescription);
    updateBannerPreview();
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
    postStatusFilter = 'all';
    interestStatusFilter = 'all';
    postForm.hidden = club.status === 'archived';
    postsPanel.hidden = false;
    interestsPanel.hidden = false;
    await Promise.all([loadPosts(), loadInterests()]);
  }

  function startCreate() {
    selectedClub = null;
    history.replaceState(null, '', window.location.pathname);
    clubPanel.hidden = false;
    postsPanel.hidden = true;
    interestsPanel.hidden = true;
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
      const result = await post(payload);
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
      const result = await post({ action: archiving ? 'archive_club' : 'restore_club', id: selectedClub.id });
      toast(result.message);
      setBusy(clubArchiveBtn, false);
      await loadClubs(selectedClub.id);
    } catch (error) {
      setBusy(clubArchiveBtn, false);
      handleError(error);
    }
  });

  newClubBtn.addEventListener('click', startCreate);

  // ---- Membership interests ----
  const INTEREST_LABELS = { new: 'New', contacted: 'Contacted', archived: 'Archived' };

  function interestButtons(interest) {
    const actions = interest.status === 'new'
      ? [['contacted', 'Mark contacted', 'button solid small'], ['archived', 'Archive', 'button danger small']]
      : interest.status === 'contacted'
        ? [['new', 'Mark new', 'button ghost small'], ['archived', 'Archive', 'button danger small']]
        : [['new', 'Reopen', 'button soft small']];
    return actions.map(([status, label, cls]) => {
      const button = el('button', { type: 'button', class: cls, text: label });
      button.addEventListener('click', () => updateInterest(interest, status, button));
      return button;
    });
  }

  function renderInterests() {
    const counts = { new: 0, contacted: 0, archived: 0 };
    for (const item of interests) counts[item.status] = (counts[item.status] || 0) + 1;
    interestSummary.textContent = counts.new + ' new · ' + counts.contacted + ' contacted · ' + counts.archived + ' archived';

    if (selectedClub) {
      selectedClub.new_interest_count = counts.new;
      renderClubList();
    }

    for (const chip of interestFilter.querySelectorAll('.chip')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.status === interestStatusFilter));
    }

    const visible = interestStatusFilter === 'all'
      ? interests
      : interests.filter((item) => item.status === interestStatusFilter);

    interestList.replaceChildren(...visible.map((item) => {
      const emailLink = el('a', { href: 'mailto:' + item.student_email, text: item.student_email });
      return el('li', { class: 'interest-row status-' + item.status + (item.status === 'archived' ? ' archived' : '') }, [
        el('div', {}, [
          el('div', { class: 'interest-head' }, [
            el('h4', { text: item.student_name }),
            el('span', { class: 'badge status-badge ' + item.status, text: INTEREST_LABELS[item.status] || item.status }),
          ]),
          el('div', { class: 'post-meta', text: 'Sent ' + formatDate(item.created_at) }),
          emailLink,
          item.message
            ? el('p', { class: 'interest-text', text: item.message })
            : el('p', { class: 'interest-text empty', text: 'No message.' }),
        ]),
        el('div', { class: 'post-buttons' }, interestButtons(item)),
      ]);
    }));
    noInterests.hidden = visible.length > 0;
  }

  async function loadInterests() {
    if (!selectedClub) return;
    try {
      interests = await apiGet({ action: 'manage_interests', club_id: selectedClub.id });
      renderInterests();
    } catch (error) {
      interestList.replaceChildren();
      handleError(error);
    }
  }

  async function updateInterest(interest, status, button) {
    setBusy(button, true, '…');
    try {
      const result = await post({ action: 'update_interest', id: interest.id, status });
      toast(result.message);
      await loadInterests();
    } catch (error) {
      setBusy(button, false);
      handleError(error);
    }
  }

  interestFilter.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;
    interestStatusFilter = chip.dataset.status;
    renderInterests();
  });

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

  function startEditPost(item) {
    editingPostId = item.id;
    postForm.hidden = false;
    clearErrors(postForm);
    postTitle.value = item.title;
    postBody.value = item.body;
    updateCounter(postTitle);
    updateCounter(postBody);
    postForm.classList.add('editing');
    postFormTitle.textContent = 'Editing: ' + item.title;
    postSaveBtn.textContent = 'Save post';
    postCancelBtn.hidden = false;
    postForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
    postTitle.focus();
  }

  function renderPosts() {
    const published = posts.filter((p) => p.status === 'published').length;
    postSummary.textContent = published + ' published · ' + (posts.length - published) + ' archived';

    for (const chip of postFilter.querySelectorAll('.chip')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.status === postStatusFilter));
    }

    const visible = postStatusFilter === 'all' ? posts : posts.filter((p) => p.status === postStatusFilter);
    postList.replaceChildren(...visible.map((item) => {
      const archived = item.status === 'archived';
      const editBtn = el('button', { type: 'button', class: 'button ghost small', text: 'Edit' });
      const toggleBtn = el('button', {
        type: 'button',
        class: archived ? 'button soft small' : 'button danger small',
        text: archived ? 'Restore' : 'Archive',
      });
      editBtn.addEventListener('click', () => startEditPost(item));
      toggleBtn.addEventListener('click', () => togglePost(item, toggleBtn));

      return el('li', { class: 'manage-post' + (archived ? ' archived' : '') }, [
        el('div', {}, [
          el('h4', { text: item.title }),
          el('div', {
            class: 'post-meta',
            text: formatDate(item.created_at) + ' · ' + item.author_name + (archived ? ' · Archived (hidden from public)' : ' · Published'),
          }),
          el('p', { text: item.body }),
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

  async function togglePost(item, button) {
    const archiving = item.status !== 'archived';
    if (archiving && !window.confirm('Archive "' + item.title + '"? It will be hidden from the club profile.')) return;
    setBusy(button, true, '…');
    try {
      const result = await post({ action: archiving ? 'archive_post' : 'restore_post', id: item.id });
      toast(result.message);
      if (editingPostId === item.id) resetPostForm();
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
      const result = await post(payload);
      toast(result.message);
      setBusy(postSaveBtn, false);
      resetPostForm();
      postStatusFilter = 'all';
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
    postStatusFilter = chip.dataset.status;
    renderPosts();
  });

  // ---- Start ----
  (async () => {
    try {
      const [categories, hosts] = await Promise.all([
        apiGet({ action: 'categories' }),
        apiGet({ action: 'banner_hosts' }),
      ]);
      for (const name of categories) clubCategory.append(el('option', { value: name, text: name }));
      bannerHosts = hosts;
      bannerHostsHint.textContent = 'Approved hosts (https only): ' + hosts.join(', ');
    } catch (error) {
      handleError(error);
    }
    await loadClubs();
    if (!isAdmin && clubs.length === 0) startCreate();
  })();
}

document.addEventListener('DOMContentLoaded', initManage);