# Team A3 — Student Clubs

**CPIT405 · FCIT Student Hub · Section 1 · Team A3**
**Module folder:** `public/modules/clubs/` · **API:** `public/api/clubs.php` · **SQL:** `database/A3_clubs.sql`

> Academic prototype. All accounts are fictional demo accounts and all club posts are demo content.

## Team members

| Name | Contribution |
|---|---|
| [Danyah Ba Rasheed 2307547] | [Database schema and seed data] |
| [Jumana AlHazza 2308454] | [PHP API] |
| [Maryhan Abualela 2308249] | [Directory and profile pages] |
| [Tala Saygal 2305685] | [Management page, testing, README] |


## What the module does

A student can discover FCIT clubs, read their updates and tell a club they want to join. A club coordinator can update **their own** club profile and posts and follow up with interested students. An Admin can manage every club.

### Implemented features

- **Club directory** (`index.html`): every active club as a card, loaded with `fetch()` from the API.
- **Search and filter**: live search by club name or focus area, a focus-area dropdown, quick-filter chips and a Clear button. Matches are highlighted, and the filters are kept in the URL so refresh and back keep the results.
- **Club profile** (`club.html?id=N`): banner, introduction, focus area, coordinator, contact link and the club's **published** posts, newest first.
- **Club banners**: every club shows a focus-area banner. A coordinator can add a banner image link, which is accepted only as `https` from approved hosts (`images.unsplash.com`, `i.imgur.com`, `upload.wikimedia.org`). The manage form shows a live preview, and if an image cannot load the focus-area banner is shown instead.
- **Membership interest form**: a signed-in user clicks “I’m interested” on a club profile, with an optional message (max 300 characters), and can withdraw it later. The server allows one request per student per club. The profile shows how many students are interested.
- **Coordinator management** (`manage.php`), protected in PHP:
  - Edit the club name, focus area, introduction, contact link and banner image.
  - Create a new club; the creator becomes its owner.
  - Archive or restore a club. Archived clubs disappear from the public directory.
  - Publish, edit, archive and restore posts, and filter posts by All, Published or Archived.
  - **Interested students**: see each request (name, demo email, message), mark it *contacted*, archive or reopen it, and filter by status. The sidebar shows the number of new requests.
  - Client-side validation with field errors and character counters.
- **Security**:
  - Server-side validation and PDO prepared statements.
  - CSRF token on every change.
  - The shared permissions `clubs.manage_own` and `clubs.posts.create`.
  - An **ownership check against `clubs.owner_user_id` read from the database**, never from the browser.
  - Database text is inserted into pages with `textContent` (no HTML injection), and only `http(s)` links are allowed.
- **Delete = Archive**: clubs and posts change `status` to `archived` and can be restored, as the project specification allows.
- **Responsive**: tested at desktop and mobile widths.

## Files

| File | Purpose |
|---|---|
| `database/A3_clubs.sql` | Creates `clubs`, `club_posts` and `club_interests` and inserts 6 clubs, 12 posts and 2 interest requests. Re-importing resets only these tables. |
| `public/api/clubs.php` | JSON API for clubs, posts, banners and membership interests |
| `public/modules/clubs/index.html` | Club directory with search and filter |
| `public/modules/clubs/club.html` | Club profile, posts and interest form |
| `public/modules/clubs/manage.php` | Coordinator/Admin management page (requires `clubs.manage_own`) |
| `public/modules/clubs/assets/clubs.js` | Directory, profile and interest-form logic, plus shared helpers |
| `public/modules/clubs/assets/manage.js` | Management page logic |
| `public/modules/clubs/assets/clubs.css`, `manage.css` | Module styles, built on the shared `common.css` |

No instructor-owned files were modified.

## Setup (local XAMPP)

1. Follow the main README: clone into `C:\xampp\htdocs\fcit-student-hub`, start Apache and MySQL, import `database/00_core.sql`, create `config/app.local.php` with `base_path` set to `/fcit-student-hub/public`, and run `scripts/seed_demo_users.php`.
2. In phpMyAdmin, import **`database/A3_clubs.sql`**. The final check should show `clubs_count = 6`, `posts_count = 12` and `interests_count = 2`. The demo users must exist first, because club owners are looked up by email.
3. Open `http://localhost/fcit-student-hub/public/modules/clubs/`.

### Second coordinator, for the ownership test

The instructor's seeder creates only one Club Coordinator. To show that *another coordinator is denied*:

1. Sign in as **Admin** and open `http://localhost/fcit-student-hub/public/admin/accounts.php`.
2. Create a demo account:
   - Display name: `Second Coordinator Demo`
   - Student number: `90000006`
   - Email: `club2@example.test`
   - Roles: **Student** and **Club Coordinator**
3. Copy the temporary password, sign in as `90000006` and set a new password.
4. In phpMyAdmin → SQL, make this coordinator the owner of AI Club. Run it again after every re-import of `A3_clubs.sql`:
   ```sql
   UPDATE clubs
   SET owner_user_id = (SELECT id FROM users WHERE email = 'club2@example.test')
   WHERE name = 'AI Club';
   ```

## Data model

```
clubs(id, name, description, category, contact_url, banner_url, status, owner_user_id, created_at)
club_posts(id, club_id, author_user_id, title, body, status, created_at)
club_interests(id, club_id, user_id, message, status, created_at, updated_at)  UNIQUE(club_id, user_id)
```

- `clubs.owner_user_id` → `users.id`, the club coordinator.
- `club_posts.club_id` → `clubs.id`.
- `club_posts.author_user_id` → `users.id`.
- `club_interests.club_id` → `clubs.id`; `club_interests.user_id` → `users.id`.
- `banner_url` is an optional column added to the contract's `clubs` table for the optional banner feature.
- Status values: clubs are `active` or `archived`; posts are `published` or `archived`; interests are `new`, `contacted`, `archived` (set by the coordinator) or `withdrawn` (set by the student; re-submitting reactivates the same row).
- Allowed focus areas: Programming, Artificial Intelligence, Developer Community, Data Science, Databases, Engineering & Technology.

**Seed data:** 6 clubs (Programming, AI, Google, Data Science, Oracle, IEEE) with their public X links, 12 posts (one archived on purpose), and 2 interest requests: Student B → Programming Club and Student A → Data Science Club. **Programming Club** is owned by the *Club Coordinator Demo* account (`club@example.test`), as the acceptance test requires. The brief does not name owners for the other clubs, and the seeder creates only one coordinator, so the other 5 clubs are owned by the Admin demo account, who may manage all clubs anyway. Programming Club and Data Science Club descriptions are paraphrased from the official FCIT club pages. The other descriptions and all posts are demo text written by the team.

## API reference — `public/api/clubs.php`

All responses use the shared format `{ "success": bool, "data": ..., "message": "..." }`.

| Method | Action | Who | Description |
|---|---|---|---|
| GET | `list&q=&category=` | Public | Active clubs; search by name or focus area; filter by category |
| GET | `categories` | Public | Allowed focus areas |
| GET | `banner_hosts` | Public | Approved banner image hosts |
| GET | `detail&id=` | Public | Club + published posts + `can_manage` |
| GET | `my_clubs` | Coordinator/Admin | Clubs the user can manage (Admin: all) |
| GET | `manage_posts&club_id=` | Owner/Admin | All posts of a club, including archived |
| GET | `my_interest&club_id=` | Signed in | The current user's own interest in a club |
| GET | `manage_interests&club_id=` | Owner/Admin | Interested students for a club |
| POST | `create_club` | Coordinator/Admin | Creates a club owned by the current user |
| POST | `update_club`, `archive_club`, `restore_club` | Owner/Admin | Club changes |
| POST | `create_post` | Owner/Admin | `clubs.posts.create` + ownership |
| POST | `update_post`, `archive_post`, `restore_post` | Owner/Admin | Post changes |
| POST | `submit_interest`, `withdraw_interest` | Signed in | For the current user only (user id from the session) |
| POST | `update_interest` | Owner/Admin | Status `new`, `contacted` or `archived` |

POST requests send a JSON body with `action` and the header `X-CSRF-Token`. Status codes:

| Code | Meaning |
|---|---|
| 401 | Not signed in |
| 403 | No permission, not the owner, or bad CSRF token |
| 404 | Not found |
| 409 | Duplicate club name, posting to an archived club, or a duplicate interest request |
| 422 | Invalid input |

### Permissions

| User | Own club | Other clubs |
|---|---|---|
| Visitor | Read only | Read only |
| Student | Read + send interest | Read + send interest |
| Club Coordinator | Manage, see interested students | 403 (can send interest) |
| Admin | Manage all | Manage all |

## Integration

- Uses the shared `users.id` for `owner_user_id` and `author_user_id`. No user data is duplicated.
- **Team A2 (Events):** `events.club_id` can reference `clubs.id`. The Events table is not duplicated.

## Test cases

Demo logins:
- `90000001`: Student
- `90000003`: Club Coordinator, owns Programming Club
- `90000006`: Second Coordinator, owns AI Club
- `admin@example.test`: Admin

| # | Test | Steps | Expected result | Result |
|---|---|---|---|---|
| 1 | Directory search/filter (acceptance) | As a visitor, open the clubs page. Click the **Programming** chip, then Clear and type `program`. | 6 clubs at first; both filters show only **Programming Club**; the URL keeps the filter. | ☐ Pass |
| 2 | Club profile and posts | Open Programming Club. | The introduction and the post "Preparation Session for the Coding Competition" are shown; the archived "Club Orientation Meeting" is **not** shown. | ☐ Pass |
| 3 | Coordinator updates own club | Sign in as `90000003` → Manage my club. Edit the introduction and save. Publish a post "Preparation Session: Week 2". Refresh, then open the public page. | "Club updated." / "Post published."; both changes stay after refresh and appear publicly; phpMyAdmin shows the new `club_posts` row. | ☐ Pass |
| 4 | Ownership and roles enforced on the server | (a) As `90000001`, open `manage.php`. (b) As `90000006`, open `manage.php`, then run the console request below to post to Programming Club. (c) As Admin, edit Programming Club. | (a) 403 Forbidden. (b) Only AI Club is listed; the request returns **403 "this resource belongs to another user"**. (c) Allowed. | ☐ Pass |
| 5 | Validation and archive | As `90000003`: (a) publish a post with title `x`; (b) set the contact link to `javascript:alert(1)`; (c) archive a post and refresh the public page; (d) restore it. | (a), (b) Red field errors, nothing saved (the API also returns 422). (c) The post disappears publicly and its status is `archived` in the database. (d) The post is back. | ☐ Pass |
| 6 | Banner from an approved host | As `90000003` on the manage page: (a) paste `https://example.com/a.jpg` as the banner link; (b) paste an `https://images.unsplash.com/...` image link and save; (c) open the public page. | (a) The preview note and a field error say the host is not approved, and nothing is saved (API 422). (b) “Club updated.” (c) The banner image shows on the profile and directory card. | ☐ Pass |
| 7 | Membership interest | (a) As a visitor, open Programming Club. (b) As `90000001`, send “I’m interested” with a message, then refresh. (c) As `90000003`, open Manage → Interested students and mark Student A *contacted*. (d) As `90000001`, open the profile again, then withdraw. | (a) “Sign in to join”. (b) “Interest sent”; it stays after refresh; the count goes up by 1; the form is replaced by the status, so a duplicate cannot be sent (the API also refuses one with 409). (c) The request appears with name, email and message; the status changes; the sidebar badge goes down. (d) “The club has contacted you”; after withdrawing, the form is back. | ☐ Pass |

Console request for test 4(b). Run it in the browser console (F12) on `manage.php` while signed in as the second coordinator:

```js
fetch('../../api/clubs.php', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-CSRF-Token': document.querySelector('meta[name=csrf-token]').content
  },
  body: JSON.stringify({ action: 'create_post', club_id: 1, title: 'Not my club', body: 'This should be denied.' })
}).then(r => r.json()).then(console.log);
```

## Known limitations

- Only Admin can transfer club ownership: it is done with the SQL statement above, because there is no ownership-transfer screen in this module.
- Banner images are hot-linked from approved hosts, not uploaded. If the host removes an image, the focus-area banner is shown.
- Membership interest does not send real emails; the coordinator contacts students outside the system.
- Showing Team A2 events on a club profile depends on A2's `events.club_id` and is not implemented yet.
- Re-importing `A3_clubs.sql` resets club, post and interest data, including the AI Club ownership change.
- This is a demo prototype: there is no real university login and the data is fictional.