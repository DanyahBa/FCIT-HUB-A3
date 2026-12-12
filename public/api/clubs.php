<?php
declare(strict_types=1);

/**
 * FCIT Student Hub — Team A3: Student Clubs API
 * File: public/api/clubs.php
 *
 * GET (read-only, never changes the database)
 *   ?action=list&q=&category=         Public. Active clubs, search by name/focus area, filter by category.
 *   ?action=categories                Public. Allowed category values.
 *   ?action=banner_hosts              Public. Approved image hosts for club banners.
 *   ?action=detail&id=                Public. One club + its published posts (+ can_manage flag).
 *   ?action=my_interest&club_id=      Signed in. The current user's interest in a club (or null).
 *   ?action=my_clubs                  Coordinator/Admin. Clubs the current user can manage.
 *   ?action=manage_posts&club_id=     Owner/Admin. All posts of one club, including archived.
 *   ?action=manage_interests&club_id= Owner/Admin. Students interested in one club.
 *
 * POST (JSON body with "action"; requires login + X-CSRF-Token header)
 *   create_club, update_club, archive_club, restore_club
 *   create_post, update_post, archive_post, restore_post
 *   submit_interest, withdraw_interest   (any signed-in user, for themselves)
 *   update_interest                      (owner/admin: new | contacted | archived)
 *
 * Security: PDO prepared statements, server-side validation, shared
 * permissions (clubs.manage_own / clubs.posts.create) AND an ownership check
 * using clubs.owner_user_id read from the database — never from the browser.
 *
 * Response format (shared contract): { "success": bool, "data": ..., "message": "..." }
 */

require_once __DIR__ . '/../../app/bootstrap.php';

const A3_CATEGORIES = [
    'Programming',
    'Artificial Intelligence',
    'Developer Community',
    'Data Science',
    'Databases',
    'Engineering & Technology',
];

/** Banner images are only accepted from these hosts (https only). */
const A3_BANNER_HOSTS = [
    'images.unsplash.com',
    'i.imgur.com',
    'upload.wikimedia.org',
];

const A3_INTEREST_MANAGER_STATUSES = ['new', 'contacted', 'archived'];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function a3_len(string $value): int
{
    return function_exists('mb_strlen') ? mb_strlen($value, 'UTF-8') : strlen($value);
}

function a3_id(mixed $value): ?int
{
    $id = filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    return $id === false ? null : (int)$id;
}

function a3_text(array $input, string $key): string
{
    $value = $input[$key] ?? '';
    return is_string($value) ? trim($value) : '';
}

function a3_fail(string $message, int $status): never
{
    json_response(false, null, $message, $status);
}

function a3_is_admin(?array $user): bool
{
    return has_permission($user, 'users.manage');
}

/** True if this user may manage a club owned by $ownerId (used for UI flags only). */
function a3_can_manage(?array $user, int $ownerId): bool
{
    if ($user === null || !has_permission($user, 'clubs.manage_own')) return false;
    return (int)$user['id'] === $ownerId || a3_is_admin($user);
}

function a3_is_http_url(string $url, int $maxLength): bool
{
    $scheme = strtolower((string)parse_url($url, PHP_URL_SCHEME));
    return strlen($url) <= $maxLength
        && filter_var($url, FILTER_VALIDATE_URL) !== false
        && in_array($scheme, ['http', 'https'], true);
}

function a3_is_approved_banner(string $url): bool
{
    $scheme = strtolower((string)parse_url($url, PHP_URL_SCHEME));
    $host = strtolower((string)parse_url($url, PHP_URL_HOST));
    return strlen($url) <= 500
        && filter_var($url, FILTER_VALIDATE_URL) !== false
        && $scheme === 'https'
        && in_array($host, A3_BANNER_HOSTS, true);
}

function a3_format_club(array $row): array
{
    $row['id'] = (int)$row['id'];
    foreach (['owner_user_id', 'post_count', 'interest_count', 'new_interest_count'] as $key) {
        if (isset($row[$key])) $row[$key] = (int)$row[$key];
    }
    return $row;
}

function a3_format_post(array $row): array
{
    $row['id'] = (int)$row['id'];
    $row['club_id'] = (int)$row['club_id'];
    if (isset($row['author_user_id'])) $row['author_user_id'] = (int)$row['author_user_id'];
    return $row;
}

function a3_format_interest(array $row): array
{
    $row['id'] = (int)$row['id'];
    $row['club_id'] = (int)$row['club_id'];
    if (isset($row['user_id'])) $row['user_id'] = (int)$row['user_id'];
    if (isset($row['owner_user_id'])) $row['owner_user_id'] = (int)$row['owner_user_id'];
    return $row;
}

function a3_find_club(int $id): ?array
{
    $stmt = db()->prepare(
        'SELECT c.id, c.name, c.description, c.category, c.contact_url, c.banner_url, c.status,
                c.owner_user_id, c.created_at, u.display_name AS owner_name
         FROM clubs c
         JOIN users u ON u.id = c.owner_user_id
         WHERE c.id = ? LIMIT 1'
    );
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return $row ? a3_format_club($row) : null;
}

/** Post + the owner of its club (owner is what we check permissions against). */
function a3_find_post(int $id): ?array
{
    $stmt = db()->prepare(
        'SELECT p.id, p.club_id, p.author_user_id, p.title, p.body, p.status, p.created_at,
                u.display_name AS author_name, c.owner_user_id, c.status AS club_status
         FROM club_posts p
         JOIN clubs c ON c.id = p.club_id
         JOIN users u ON u.id = p.author_user_id
         WHERE p.id = ? LIMIT 1'
    );
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) return null;
    $row = a3_format_post($row);
    $row['owner_user_id'] = (int)$row['owner_user_id'];
    return $row;
}

/** Interest + the owner of its club. */
function a3_find_interest(int $id): ?array
{
    $stmt = db()->prepare(
        'SELECT i.id, i.club_id, i.user_id, i.message, i.status, i.created_at, i.updated_at,
                u.display_name AS student_name, u.email AS student_email, c.owner_user_id
         FROM club_interests i
         JOIN clubs c ON c.id = i.club_id
         JOIN users u ON u.id = i.user_id
         WHERE i.id = ? LIMIT 1'
    );
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return $row ? a3_format_interest($row) : null;
}

/** The current user's own interest row for a club, or null. */
function a3_my_interest(int $clubId, int $userId): ?array
{
    $stmt = db()->prepare(
        'SELECT id, club_id, message, status, created_at, updated_at
         FROM club_interests WHERE club_id = ? AND user_id = ? LIMIT 1'
    );
    $stmt->execute([$clubId, $userId]);
    $row = $stmt->fetch();
    return $row ? a3_format_interest($row) : null;
}

/** Load a club or stop with 404. */
function a3_club_or_404(mixed $rawId): array
{
    $id = a3_id($rawId);
    if ($id === null) a3_fail('A valid club id is required.', 422);
    $club = a3_find_club($id);
    if ($club === null) a3_fail('Club not found.', 404);
    return $club;
}

/** Load a post or stop with 404. */
function a3_post_or_404(mixed $rawId): array
{
    $id = a3_id($rawId);
    if ($id === null) a3_fail('A valid post id is required.', 422);
    $post = a3_find_post($id);
    if ($post === null) a3_fail('Post not found.', 404);
    return $post;
}

/** Server-side validation for club fields. Returns clean values or stops with 422. */
function a3_validate_club(array $input): array
{
    $name = a3_text($input, 'name');
    $description = a3_text($input, 'description');
    $category = a3_text($input, 'category');
    $contactUrl = a3_text($input, 'contact_url');
    $bannerUrl = a3_text($input, 'banner_url');

    if (a3_len($name) < 3 || a3_len($name) > 120) {
        a3_fail('Club name must be 3–120 characters.', 422);
    }
    if (a3_len($description) < 10 || a3_len($description) > 2000) {
        a3_fail('Description must be 10–2000 characters.', 422);
    }
    if (!in_array($category, A3_CATEGORIES, true)) {
        a3_fail('Please choose a valid category.', 422);
    }
    if ($contactUrl !== '' && !a3_is_http_url($contactUrl, 255)) {
        a3_fail('Contact link must be a valid http(s) URL (max 255 characters).', 422);
    }
    if ($bannerUrl !== '' && !a3_is_approved_banner($bannerUrl)) {
        a3_fail('Banner must be an https image link from an approved host: ' . implode(', ', A3_BANNER_HOSTS) . '.', 422);
    }

    return [
        'name' => $name,
        'description' => $description,
        'category' => $category,
        'contact_url' => $contactUrl === '' ? null : $contactUrl,
        'banner_url' => $bannerUrl === '' ? null : $bannerUrl,
    ];
}

/** Server-side validation for post fields. */
function a3_validate_post(array $input): array
{
    $title = a3_text($input, 'title');
    $body = a3_text($input, 'body');

    if (a3_len($title) < 3 || a3_len($title) > 150) {
        a3_fail('Post title must be 3–150 characters.', 422);
    }
    if (a3_len($body) < 5 || a3_len($body) > 3000) {
        a3_fail('Post body must be 5–3000 characters.', 422);
    }
    return ['title' => $title, 'body' => $body];
}

function a3_is_duplicate(PDOException $e): bool
{
    return $e->getCode() === '23000';
}

/* ------------------------------------------------------------------ */
/* GET actions (read-only)                                             */
/* ------------------------------------------------------------------ */

function a3_handle_get(string $action): never
{
    switch ($action) {
        case 'list':
            $q = trim((string)($_GET['q'] ?? ''));
            $category = trim((string)($_GET['category'] ?? ''));
            if (a3_len($q) > 100) a3_fail('Search text is too long.', 422);
            if ($category !== '' && !in_array($category, A3_CATEGORIES, true)) {
                a3_fail('Unknown category.', 422);
            }

            $sql = "SELECT c.id, c.name, c.description, c.category, c.contact_url, c.banner_url, c.created_at,
                           (SELECT COUNT(*) FROM club_posts p
                             WHERE p.club_id = c.id AND p.status = 'published') AS post_count
                    FROM clubs c
                    WHERE c.status = 'active'";
            $params = [];
            if ($q !== '') {
                // Search by club name and focus area (category).
                $like = '%' . addcslashes($q, '%_\\') . '%';
                $sql .= ' AND (c.name LIKE ? OR c.category LIKE ?)';
                $params[] = $like;
                $params[] = $like;
            }
            if ($category !== '') {
                $sql .= ' AND c.category = ?';
                $params[] = $category;
            }
            $sql .= ' ORDER BY c.name';

            $stmt = db()->prepare($sql);
            $stmt->execute($params);
            $clubs = array_map('a3_format_club', $stmt->fetchAll());
            json_response(true, $clubs, count($clubs) . ' club(s) found.');

        case 'categories':
            json_response(true, A3_CATEGORIES, 'OK');

        case 'banner_hosts':
            json_response(true, A3_BANNER_HOSTS, 'OK');

        case 'detail':
            $club = a3_club_or_404($_GET['id'] ?? null);
            $user = current_user();
            $canManage = a3_can_manage($user, $club['owner_user_id']);
            if ($club['status'] !== 'active' && !$canManage) {
                a3_fail('Club not found.', 404);
            }
            $stmt = db()->prepare(
                "SELECT p.id, p.club_id, p.title, p.body, p.status, p.created_at,
                        u.display_name AS author_name
                 FROM club_posts p
                 JOIN users u ON u.id = p.author_user_id
                 WHERE p.club_id = ? AND p.status = 'published'
                 ORDER BY p.created_at DESC, p.id DESC"
            );
            $stmt->execute([$club['id']]);
            $posts = array_map('a3_format_post', $stmt->fetchAll());

            $count = db()->prepare("SELECT COUNT(*) FROM club_interests WHERE club_id = ? AND status <> 'withdrawn'");
            $count->execute([$club['id']]);
            $club['interest_count'] = (int)$count->fetchColumn();
            $isOwner = $user !== null && (int)$user['id'] === $club['owner_user_id'];
            unset($club['owner_user_id']);

            json_response(true, [
                'club' => $club,
                'posts' => $posts,
                'can_manage' => $canManage,
                'is_owner' => $isOwner,
            ], 'OK');

        case 'my_interest':
            $user = require_login(true);
            $club = a3_club_or_404($_GET['club_id'] ?? null);
            json_response(true, ['interest' => a3_my_interest($club['id'], $user['id'])], 'OK');

        case 'my_clubs':
            $user = require_permission('clubs.manage_own', true);
            $sql = "SELECT c.id, c.name, c.description, c.category, c.contact_url, c.banner_url, c.status,
                           c.owner_user_id, c.created_at, u.display_name AS owner_name,
                           (SELECT COUNT(*) FROM club_posts p WHERE p.club_id = c.id) AS post_count,
                           (SELECT COUNT(*) FROM club_interests i
                             WHERE i.club_id = c.id AND i.status = 'new') AS new_interest_count
                    FROM clubs c
                    JOIN users u ON u.id = c.owner_user_id";
            $params = [];
            if (!a3_is_admin($user)) {
                $sql .= ' WHERE c.owner_user_id = ?';
                $params[] = $user['id'];
            }
            $sql .= ' ORDER BY c.name';
            $stmt = db()->prepare($sql);
            $stmt->execute($params);
            $clubs = array_map('a3_format_club', $stmt->fetchAll());
            json_response(true, [
                'clubs' => $clubs,
                'is_admin' => a3_is_admin($user),
                'user' => ['id' => $user['id'], 'name' => $user['display_name']],
            ], 'OK');

        case 'manage_posts':
            $club = a3_club_or_404($_GET['club_id'] ?? null);
            require_owner_or_admin($club['owner_user_id'], 'clubs.manage_own', true);
            $stmt = db()->prepare(
                'SELECT p.id, p.club_id, p.author_user_id, p.title, p.body, p.status, p.created_at,
                        u.display_name AS author_name
                 FROM club_posts p
                 JOIN users u ON u.id = p.author_user_id
                 WHERE p.club_id = ?
                 ORDER BY p.created_at DESC, p.id DESC'
            );
            $stmt->execute([$club['id']]);
            json_response(true, array_map('a3_format_post', $stmt->fetchAll()), 'OK');

        case 'manage_interests':
            $club = a3_club_or_404($_GET['club_id'] ?? null);
            require_owner_or_admin($club['owner_user_id'], 'clubs.manage_own', true);
            $stmt = db()->prepare(
                "SELECT i.id, i.club_id, i.user_id, i.message, i.status, i.created_at, i.updated_at,
                        u.display_name AS student_name, u.email AS student_email
                 FROM club_interests i
                 JOIN users u ON u.id = i.user_id
                 WHERE i.club_id = ? AND i.status <> 'withdrawn'
                 ORDER BY FIELD(i.status, 'new', 'contacted', 'archived'), i.created_at DESC"
            );
            $stmt->execute([$club['id']]);
            json_response(true, array_map('a3_format_interest', $stmt->fetchAll()), 'OK');

        default:
            a3_fail('Unknown action.', 400);
    }
}

/* ------------------------------------------------------------------ */
/* POST actions (change data — login, CSRF, permission, ownership)     */
/* ------------------------------------------------------------------ */

function a3_handle_post(): never
{
    $user = require_login(true);   // 401 if not signed in
    require_csrf();                // 403 if the X-CSRF-Token header is missing/wrong

    $input = json_decode(file_get_contents('php://input') ?: '', true);
    if (!is_array($input)) a3_fail('Request body must be valid JSON.', 400);
    $action = a3_text($input, 'action');

    switch ($action) {
        case 'create_club':
            // Any coordinator (or Admin) may create a club; they become its owner.
            require_permission('clubs.manage_own', true);
            $data = a3_validate_club($input);
            try {
                $stmt = db()->prepare(
                    "INSERT INTO clubs (name, description, category, contact_url, banner_url, status, owner_user_id)
                     VALUES (?, ?, ?, ?, ?, 'active', ?)"
                );
                $stmt->execute([$data['name'], $data['description'], $data['category'],
                                $data['contact_url'], $data['banner_url'], $user['id']]);
            } catch (PDOException $e) {
                if (a3_is_duplicate($e)) a3_fail('A club with this name already exists.', 409);
                throw $e;
            }
            $club = a3_find_club((int)db()->lastInsertId());
            json_response(true, $club, 'Club created.', 201);

        case 'update_club':
            $club = a3_club_or_404($input['id'] ?? null);
            require_owner_or_admin($club['owner_user_id'], 'clubs.manage_own', true);
            $data = a3_validate_club($input);
            try {
                $stmt = db()->prepare(
                    'UPDATE clubs SET name = ?, description = ?, category = ?, contact_url = ?, banner_url = ?
                     WHERE id = ?'
                );
                $stmt->execute([$data['name'], $data['description'], $data['category'],
                                $data['contact_url'], $data['banner_url'], $club['id']]);
            } catch (PDOException $e) {
                if (a3_is_duplicate($e)) a3_fail('A club with this name already exists.', 409);
                throw $e;
            }
            json_response(true, a3_find_club($club['id']), 'Club updated.');

        case 'archive_club':
        case 'restore_club':
            $club = a3_club_or_404($input['id'] ?? null);
            require_owner_or_admin($club['owner_user_id'], 'clubs.manage_own', true);
            $newStatus = $action === 'archive_club' ? 'archived' : 'active';
            db()->prepare('UPDATE clubs SET status = ? WHERE id = ?')->execute([$newStatus, $club['id']]);
            json_response(true, a3_find_club($club['id']),
                $newStatus === 'archived' ? 'Club archived.' : 'Club restored.');

        case 'create_post':
            $club = a3_club_or_404($input['club_id'] ?? null);
            require_owner_or_admin($club['owner_user_id'], 'clubs.posts.create', true);
            if ($club['status'] !== 'active') a3_fail('Restore the club before adding posts.', 409);
            $data = a3_validate_post($input);
            $stmt = db()->prepare(
                "INSERT INTO club_posts (club_id, author_user_id, title, body, status)
                 VALUES (?, ?, ?, ?, 'published')"
            );
            $stmt->execute([$club['id'], $user['id'], $data['title'], $data['body']]);
            $post = a3_find_post((int)db()->lastInsertId());
            unset($post['owner_user_id'], $post['club_status']);
            json_response(true, $post, 'Post published.', 201);

        case 'update_post':
            $post = a3_post_or_404($input['id'] ?? null);
            require_owner_or_admin($post['owner_user_id'], 'clubs.manage_own', true);
            $data = a3_validate_post($input);
            db()->prepare('UPDATE club_posts SET title = ?, body = ? WHERE id = ?')
                ->execute([$data['title'], $data['body'], $post['id']]);
            $post = a3_find_post($post['id']);
            unset($post['owner_user_id'], $post['club_status']);
            json_response(true, $post, 'Post updated.');

        case 'archive_post':
        case 'restore_post':
            $post = a3_post_or_404($input['id'] ?? null);
            require_owner_or_admin($post['owner_user_id'], 'clubs.manage_own', true);
            $newStatus = $action === 'archive_post' ? 'archived' : 'published';
            db()->prepare('UPDATE club_posts SET status = ? WHERE id = ?')->execute([$newStatus, $post['id']]);
            $post = a3_find_post($post['id']);
            unset($post['owner_user_id'], $post['club_status']);
            json_response(true, $post,
                $newStatus === 'archived' ? 'Post archived.' : 'Post restored.');

        case 'submit_interest':
            // Any signed-in user may register interest for themselves (user id comes from the session).
            $club = a3_club_or_404($input['club_id'] ?? null);
            if ($club['status'] !== 'active') a3_fail('This club is not accepting interest right now.', 409);
            if ($club['owner_user_id'] === $user['id']) a3_fail('You already coordinate this club.', 409);
            $message = a3_text($input, 'message');
            if (a3_len($message) > 300) a3_fail('Message must be 300 characters or less.', 422);

            $existing = a3_my_interest($club['id'], $user['id']);
            if ($existing !== null && $existing['status'] !== 'withdrawn') {
                a3_fail('You have already sent your interest to this club.', 409);
            }
            try {
                if ($existing !== null) {
                    db()->prepare(
                        "UPDATE club_interests SET message = ?, status = 'new', created_at = NOW() WHERE id = ?"
                    )->execute([$message === '' ? null : $message, $existing['id']]);
                } else {
                    db()->prepare(
                        "INSERT INTO club_interests (club_id, user_id, message, status) VALUES (?, ?, ?, 'new')"
                    )->execute([$club['id'], $user['id'], $message === '' ? null : $message]);
                }
            } catch (PDOException $e) {
                if (a3_is_duplicate($e)) a3_fail('You have already sent your interest to this club.', 409);
                throw $e;
            }
            json_response(true, ['interest' => a3_my_interest($club['id'], $user['id'])],
                'Your interest was sent to ' . $club['name'] . '.', 201);

        case 'withdraw_interest':
            $club = a3_club_or_404($input['club_id'] ?? null);
            $existing = a3_my_interest($club['id'], $user['id']);
            if ($existing === null || $existing['status'] === 'withdrawn') {
                a3_fail('You have no active interest in this club.', 404);
            }
            db()->prepare("UPDATE club_interests SET status = 'withdrawn' WHERE id = ?")->execute([$existing['id']]);
            json_response(true, ['interest' => a3_my_interest($club['id'], $user['id'])], 'Your interest was withdrawn.');

        case 'update_interest':
            $id = a3_id($input['id'] ?? null);
            if ($id === null) a3_fail('A valid interest id is required.', 422);
            $interest = a3_find_interest($id);
            if ($interest === null) a3_fail('Interest not found.', 404);
            require_owner_or_admin($interest['owner_user_id'], 'clubs.manage_own', true);
            $status = a3_text($input, 'status');
            if (!in_array($status, A3_INTEREST_MANAGER_STATUSES, true)) {
                a3_fail('Status must be new, contacted or archived.', 422);
            }
            if ($interest['status'] === 'withdrawn') a3_fail('The student withdrew this request.', 409);
            db()->prepare('UPDATE club_interests SET status = ? WHERE id = ?')->execute([$status, $interest['id']]);
            $interest = a3_find_interest($interest['id']);
            unset($interest['owner_user_id']);
            $labels = ['new' => 'Marked as new.', 'contacted' => 'Marked as contacted.', 'archived' => 'Request archived.'];
            json_response(true, $interest, $labels[$status]);

        default:
            a3_fail('Unknown action.', 400);
    }
}

/* ------------------------------------------------------------------ */
/* Router                                                              */
/* ------------------------------------------------------------------ */

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        a3_handle_get((string)($_GET['action'] ?? 'list'));
    } elseif ($method === 'POST') {
        a3_handle_post();
    } else {
        header('Allow: GET, POST');
        a3_fail('Method not allowed.', 405);
    }
} catch (PDOException $e) {
    error_log('A3 clubs API database error: ' . $e->getMessage());
    a3_fail('Database error. Please try again later.', 500);
}