<?php
declare(strict_types=1);

/*
 FCIT Student Hub — Team A3: Club coordinator management page.
 File: public/modules/clubs/manage.php

 Server-side protection:
   - Visitors are redirected to the shared login page.
   - Signed-in users without `clubs.manage_own` (e.g. Students) get 403.
 Every save/archive action is checked AGAIN by public/api/clubs.php,
 including the ownership check on clubs.owner_user_id.
 */

require_once __DIR__ . '/../../../app/bootstrap.php';

$user = require_permission('clubs.manage_own');
$isAdmin = has_permission($user, 'users.manage');
?>
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="description" content="FCIT Student Hub — manage your club profile, posts and membership requests.">
  <meta name="csrf-token" content="<?= escape_html(csrf_token()) ?>">
  <title>Manage Club | FCIT Student Hub</title>
  <link rel="stylesheet" href="../../assets/css/common.css">
  <link rel="stylesheet" href="assets/clubs.css">
  <link rel="stylesheet" href="assets/manage.css">
</head>
<body data-page="manage" data-is-admin="<?= $isAdmin ? '1' : '0' ?>">
  <a class="skip-link" href="#main">Skip to content</a>
  <div class="demo-banner">ACADEMIC DEMO · FCIT STUDENT HUB · TEAM A3 STUDENT CLUBS</div>
  <header class="site-header">
    <div class="container nav-wrap">
      <a href="../../index.html" class="brand" aria-label="FCIT Student Hub — home"><span class="brand-mark">FCIT</span><span><strong>Student Hub</strong><small>Connect · Discover · Participate · Grow</small></span></a>
      <nav class="desktop-nav" aria-label="Primary navigation"><a href="../../index.html">Home</a><a href="../../modules/announcements/index.html">Announcements</a><a href="../../modules/events/index.html">Events</a><a href="../../modules/clubs/index.html" aria-current="page">Clubs</a><a href="../../modules/opportunities/index.html">Opportunities</a><a href="../../modules/questions/index.html">Q&amp;A</a><a href="../../index.html#modules" class="nav-more">All Modules</a></nav>
      <details class="mobile-menu"><summary>☰ Menu</summary><nav aria-label="Mobile navigation"><a href="../../index.html">Home</a><a href="../../modules/announcements/index.html">Announcements</a><a href="../../modules/events/index.html">Events</a><a href="../../modules/clubs/index.html" aria-current="page">Clubs</a><a href="../../modules/opportunities/index.html">Opportunities</a><a href="../../modules/questions/index.html">Q&amp;A</a><a href="../../index.html#modules">All modules</a></nav></details>
    </div>
  </header>

  <div class="module-intro">
    <div class="container">
      <div class="crumb"><a href="../../index.html">Home</a> / <a href="index.html">Student Clubs</a> / Manage</div>
      <div class="label"><?= $isAdmin ? 'Admin · all clubs' : 'Club coordinator' ?></div>
      <h1>Manage club</h1>
      <p class="intro-text">
        <?php if ($isAdmin): ?>
          As Admin you can update any club, its posts, its membership requests and its status.
        <?php else: ?>
          Update your club profile, publish updates and follow up with interested students. You can only manage clubs you coordinate.
        <?php endif; ?>
      </p>
      <div class="account-bar">
        <span>Signed in as <strong><?= escape_html($user['display_name']) ?></strong></span>
        <a href="index.html" class="button ghost small">← Club directory</a>
        <form method="post" action="<?= escape_html(app_url('auth/logout.php')) ?>" style="display:inline">
          <?= csrf_input() ?>
          <button type="submit" class="button ghost small">Sign out</button>
        </form>
      </div>
    </div>
  </div>

  <main id="main" class="container">
    <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>

    <div class="manage-grid">
      <!-- Sidebar: clubs this user can manage -->
      <aside class="panel club-picker" aria-labelledby="pickerHeading">
        <div class="picker-head">
          <h3 id="pickerHeading"><?= $isAdmin ? 'All clubs' : 'My clubs' ?></h3>
          <button type="button" id="newClubBtn" class="button soft small">+ New club</button>
        </div>
        <ul id="clubList" class="club-list" aria-live="polite"><li class="muted">Loading…</li></ul>
      </aside>

      <section id="workspace" aria-live="polite">
        <div id="noClubs" class="state-box" hidden>
          <b>You do not coordinate any club yet.</b>
          <span>Use “+ New club” to create your club profile.</span>
        </div>

        <!-- Club profile form (edit or create) -->
        <article class="panel" id="clubPanel" hidden>
          <div class="panel-head">
            <div>
              <div class="small-note" id="clubFormMode">Club profile</div>
              <h3 id="clubFormTitle">Edit club</h3>
            </div>
            <div class="panel-actions">
              <span class="badge status-badge" id="clubStatus"></span>
              <a id="viewPublic" class="button ghost small" href="#">View public page</a>
            </div>
          </div>

          <form id="clubForm" novalidate>
            <div class="form-grid">
              <div class="field">
                <label for="clubName">Club name *</label>
                <input id="clubName" name="name" maxlength="120" required>
                <small class="field-error" data-for="clubName"></small>
              </div>
              <div class="field">
                <label for="clubCategory">Focus area *</label>
                <select id="clubCategory" name="category" required>
                  <option value="">Choose a focus area</option>
                </select>
                <small class="field-error" data-for="clubCategory"></small>
              </div>
            </div>
            <div class="field">
              <label for="clubDescription">Introduction *</label>
              <textarea id="clubDescription" name="description" maxlength="2000" rows="5" required></textarea>
              <div class="field-foot">
                <small class="field-error" data-for="clubDescription"></small>
                <small class="field-hint"><span data-count-for="clubDescription">0</span>/2000</small>
              </div>
            </div>
            <div class="field">
              <label for="clubContact">Contact link (optional)</label>
              <input id="clubContact" name="contact_url" type="url" maxlength="255" placeholder="https://x.com/yourclub">
              <small class="field-error" data-for="clubContact"></small>
            </div>
            <div class="field">
              <label for="clubBannerUrl">Banner image link (optional)</label>
              <input id="clubBannerUrl" name="banner_url" type="url" maxlength="500" placeholder="https://images.unsplash.com/photo-…">
              <small class="field-hint" id="bannerHosts">Approved hosts are loading…</small>
              <small class="field-error" data-for="clubBannerUrl"></small>
              <div class="banner-preview-wrap">
                <div class="club-banner banner-preview" id="bannerPreview" aria-hidden="true"></div>
                <small class="field-hint" id="bannerPreviewNote">Preview. Without an image, the focus-area banner is shown.</small>
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="button solid" id="clubSaveBtn">Save changes</button>
              <button type="button" class="button ghost" id="clubCancelBtn" hidden>Cancel</button>
              <span class="spacer"></span>
              <button type="button" class="button danger" id="clubArchiveBtn">Archive club</button>
            </div>
          </form>
        </article>

        <!-- Membership interest requests -->
        <article class="panel" id="interestsPanel" hidden>
          <div class="panel-head">
            <div>
              <div class="small-note">Membership</div>
              <h3>Interested students</h3>
            </div>
            <span class="result-count" id="interestSummary"></span>
          </div>
          <div class="post-filter" id="interestFilter" role="group" aria-label="Filter requests by status">
            <button type="button" class="chip" data-status="all" aria-pressed="true">All</button>
            <button type="button" class="chip" data-status="new" aria-pressed="false">New</button>
            <button type="button" class="chip" data-status="contacted" aria-pressed="false">Contacted</button>
            <button type="button" class="chip" data-status="archived" aria-pressed="false">Archived</button>
          </div>
          <ul id="interestList" class="interest-list"></ul>
          <div id="noInterests" class="state-box" hidden><b>No requests here yet.</b></div>
        </article>

        <!-- Posts -->
        <article class="panel" id="postsPanel" hidden>
          <div class="panel-head">
            <div>
              <div class="small-note">Club updates</div>
              <h3>Posts</h3>
            </div>
            <span class="result-count" id="postSummary"></span>
          </div>

          <form id="postForm" class="post-form" novalidate>
            <h4 id="postFormTitle">Publish a new post</h4>
            <div class="field">
              <label for="postTitle">Title *</label>
              <input id="postTitle" name="title" maxlength="150" required>
              <div class="field-foot">
                <small class="field-error" data-for="postTitle"></small>
                <small class="field-hint"><span data-count-for="postTitle">0</span>/150</small>
              </div>
            </div>
            <div class="field">
              <label for="postBody">Post *</label>
              <textarea id="postBody" name="body" maxlength="3000" rows="4" required></textarea>
              <div class="field-foot">
                <small class="field-error" data-for="postBody"></small>
                <small class="field-hint"><span data-count-for="postBody">0</span>/3000</small>
              </div>
            </div>
            <div class="form-actions">
              <button type="submit" class="button solid" id="postSaveBtn">Publish post</button>
              <button type="button" class="button ghost" id="postCancelBtn" hidden>Cancel edit</button>
            </div>
          </form>

          <div class="post-filter" id="postFilter" role="group" aria-label="Filter posts by status">
            <button type="button" class="chip" data-status="all" aria-pressed="true">All</button>
            <button type="button" class="chip" data-status="published" aria-pressed="false">Published</button>
            <button type="button" class="chip" data-status="archived" aria-pressed="false">Archived</button>
          </div>
          <ul id="managePostList" class="manage-post-list"></ul>
          <div id="noPosts" class="state-box" hidden><b>No posts here yet.</b></div>
        </article>
      </section>
    </div>
  </main>

  <footer class="footer"><div class="container footer-inner"><div><strong>FCIT Student Hub</strong><small>Student-built academic prototype · CPIT405 · Team A3</small></div><div><small>Demo data only. Not an official university service.</small></div></div></footer>
  <script src="assets/clubs.js"></script>
  <script src="assets/manage.js"></script>
</body>
</html>