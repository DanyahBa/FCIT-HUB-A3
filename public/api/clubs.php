<?php
declare(strict_types=1);

/**
 * FCIT Student Hub — Team A3: Student Clubs API
 * File: public/api/clubs.php
 *
 * GET
 *   ?action=list&q=&category=      Public. Active clubs, search by name/focus area, filter by category.
 *   ?action=categories             Public. Allowed category values.
 *   ?action=detail&id=             Public. One club + its published posts (+ can_manage flag).
 *   ?action=my_clubs               Coordinator/Admin. Clubs the current user can manage.
 *   ?action=manage_posts&club_id=  Owner/Admin. All posts of one club, including archived.
 *
 * POST (JSON body with "action"; requires login + X-CSRF-Token header)
 *   create_club, update_club, archive_club, restore_club
 *   create_post, update_post, archive_post, restore_post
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

/*
------------------------------------------------------------------
Helpers  
------------------------------------------------------------------
*/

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

function a3_format_club(array $row): array
{
    $row['id'] = (int)$row['id'];
    if (isset($row['owner_user_id'])) $row['owner_user_id'] = (int)$row['owner_user_id'];
    if (isset($row['post_count'])) $row['post_count'] = (int)$row['post_count'];
    return $row;
}

function a3_format_post(array $row): array
{
    $row['id'] = (int)$row['id'];
    $row['club_id'] = (int)$row['club_id'];
    if (isset($row['author_user_id'])) $row['author_user_id'] = (int)$row['author_user_id'];
    return $row;
}

function a3_find_club(int $id): ?array
{
    $stmt = db()->prepare(
        'SELECT c.id, c.name, c.description, c.category, c.contact_url, c.status,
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

    if (a3_len($name) < 3 || a3_len($name) > 120) {
        a3_fail('Club name must be 3–120 characters.', 422);
    }
    if (a3_len($description) < 10 || a3_len($description) > 2000) {
        a3_fail('Description must be 10–2000 characters.', 422);
    }
    if (!in_array($category, A3_CATEGORIES, true)) {
        a3_fail('Please choose a valid category.', 422);
    }
    if ($contactUrl !== '') {
        $scheme = strtolower((string)parse_url($contactUrl, PHP_URL_SCHEME));
        if (strlen($contactUrl) > 255
            || filter_var($contactUrl, FILTER_VALIDATE_URL) === false
            || !in_array($scheme, ['http', 'https'], true)) {
            a3_fail('Contact link must be a valid http(s) URL (max 255 characters).', 422);
        }
    }

    return [
        'name' => $name,
        'description' => $description,
        'category' => $category,
        'contact_url' => $contactUrl === '' ? null : $contactUrl,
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

            $sql = "SELECT c.id, c.name, c.description, c.category, c.contact_url, c.created_at,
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
            unset($club['owner_user_id']);
            json_response(true, ['club' => $club, 'posts' => $posts, 'can_manage' => $canManage], 'OK');

        case 'my_clubs':
            $user = require_permission('clubs.manage_own', true);
            $sql = "SELECT c.id, c.name, c.description, c.category, c.contact_url, c.status,
                           c.owner_user_id, c.created_at, u.display_name AS owner_name,
                           (SELECT COUNT(*) FROM club_posts p WHERE p.club_id = c.id) AS post_count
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
                    "INSERT INTO clubs (name, description, category, contact_url, status, owner_user_id)
                     VALUES (?, ?, ?, ?, 'active', ?)"
                );
                $stmt->execute([$data['name'], $data['description'], $data['category'],
                                $data['contact_url'], $user['id']]);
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
                    'UPDATE clubs SET name = ?, description = ?, category = ?, contact_url = ? WHERE id = ?'
                );
                $stmt->execute([$data['name'], $data['description'], $data['category'],
                                $data['contact_url'], $club['id']]);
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