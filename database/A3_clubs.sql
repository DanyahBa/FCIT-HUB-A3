-- =====================================================================
-- FCIT Student Hub — Team A3: Student Clubs
-- Schema + demo seed data for tables: clubs, club_posts, club_interests
-- CPIT405 academic prototype. Posts and interests are fictional demo content.
--
-- BEFORE importing this file:
--   1) database/00_core.sql is imported
--   2) scripts/seed_demo_users.php has been run (users are looked up by email)
--
-- Re-importing this file RESETS only the A3 tables.
-- =====================================================================

USE fcit_student_hub;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS club_interests;
DROP TABLE IF EXISTS club_posts;
DROP TABLE IF EXISTS clubs;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------------
-- clubs: one row per club. owner_user_id = the club coordinator (users.id)
-- status: 'active' (shown publicly) | 'archived' (hidden from directory)
-- banner_url: optional https image from an approved host (checked by the API)
-- ---------------------------------------------------------------------
CREATE TABLE clubs (
    id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(120) NOT NULL,
    description   TEXT NOT NULL,
    category      VARCHAR(60) NOT NULL,
    contact_url   VARCHAR(255) NULL,
    banner_url    VARCHAR(500) NULL,
    status        ENUM('active', 'archived') NOT NULL DEFAULT 'active',
    owner_user_id BIGINT UNSIGNED NOT NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_clubs_name (name),
    INDEX idx_clubs_status_category (status, category),
    INDEX idx_clubs_owner (owner_user_id),
    CONSTRAINT fk_clubs_owner FOREIGN KEY (owner_user_id)
        REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- club_posts: updates/announcements that belong to one club
-- status: 'published' (shown on profile) | 'archived' (hidden)
-- ---------------------------------------------------------------------
CREATE TABLE club_posts (
    id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    club_id        BIGINT UNSIGNED NOT NULL,
    author_user_id BIGINT UNSIGNED NOT NULL,
    title          VARCHAR(150) NOT NULL,
    body           TEXT NOT NULL,
    status         ENUM('published', 'archived') NOT NULL DEFAULT 'published',
    created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_posts_club_status (club_id, status, created_at),
    CONSTRAINT fk_posts_club FOREIGN KEY (club_id)
        REFERENCES clubs(id) ON DELETE CASCADE,
    CONSTRAINT fk_posts_author FOREIGN KEY (author_user_id)
        REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- club_interests: a signed-in user tells a club they want to join.
-- One row per (club, user). status:
--   'new'       sent by the student, not handled yet
--   'contacted' the coordinator has contacted the student
--   'archived'  closed by the coordinator
--   'withdrawn' cancelled by the student (re-submitting reactivates the row)
-- ---------------------------------------------------------------------
CREATE TABLE club_interests (
    id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    club_id    BIGINT UNSIGNED NOT NULL,
    user_id    BIGINT UNSIGNED NOT NULL,
    message    VARCHAR(300) NULL,
    status     ENUM('new', 'contacted', 'archived', 'withdrawn') NOT NULL DEFAULT 'new',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_interest_club_user (club_id, user_id),
    INDEX idx_interest_club_status (club_id, status),
    CONSTRAINT fk_interest_club FOREIGN KEY (club_id)
        REFERENCES clubs(id) ON DELETE CASCADE,
    CONSTRAINT fk_interest_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- Seed clubs. Programming Club is owned by the Club Coordinator demo
-- account; the other clubs are owned by the Admin demo account.
-- banner_url is left empty: the pages show a focus-area banner instead.
-- ---------------------------------------------------------------------
INSERT INTO clubs (name, description, category, contact_url, status, owner_user_id)
SELECT v.name, v.description, v.category, v.contact_url, 'active', u.id
FROM (
    SELECT 'Programming Club' AS name,
           'A student club under the FCIT Student Activity Unit that helps students strengthen their programming skills. We introduce popular programming languages, run hands-on workshops and coding challenges, and help students prepare for programming competitions and the job market.' AS description,
           'Programming' AS category,
           'https://x.com/fcitpc' AS contact_url,
           'club@example.test' AS owner_email
    UNION ALL
    SELECT 'AI Club',
           'A community for students interested in artificial intelligence and machine learning. We hold introductory sessions, paper discussions and small team projects so members can move from AI concepts to working models.',
           'Artificial Intelligence',
           'https://x.com/fcit_aiclub',
           'admin@example.test'
    UNION ALL
    SELECT 'Google Club',
           'The Google Developer Groups on Campus community at KAU. Students learn and build with Google developer technologies such as Android, Flutter, Firebase and Google Cloud through study jams, workshops and team projects.',
           'Developer Community',
           'https://x.com/gdgoc_team',
           'admin@example.test'
    UNION ALL
    SELECT 'Data Science Club',
           'A club that raises awareness of data science and its uses for undergraduate and graduate students. Members learn data analysis tools, discuss challenges and career paths in the field, and turn discussions into practical projects.',
           'Data Science',
           'https://x.com/dsc_kau',
           'admin@example.test'
    UNION ALL
    SELECT 'Oracle Club',
           'A club focused on databases and Oracle technologies. We run SQL and database design sessions and share learning paths that help students prepare for Oracle certifications.',
           'Databases',
           'https://x.com/oracle_kau',
           'admin@example.test'
    UNION ALL
    SELECT 'IEEE Club',
           'The IEEE student branch at King Abdulaziz University. Members attend technical talks, workshops and competitions across computing and engineering, and connect with the global IEEE community.',
           'Engineering & Technology',
           'https://x.com/ieee_kau_sb',
           'admin@example.test'
) AS v
JOIN users u ON u.email = v.owner_email;

-- ---------------------------------------------------------------------
-- Seed posts (fictional demo content). Author = the club owner.
-- ---------------------------------------------------------------------
INSERT INTO club_posts (club_id, author_user_id, title, body, status, created_at)
SELECT c.id, c.owner_user_id, p.title, p.body, p.status, p.created_at
FROM (
    SELECT 'Programming Club' AS club,
           'Preparation Session for the Coding Competition' AS title,
           'Join our preparation session for the upcoming FCIT coding competition. We will solve past problems together and share tips on time management. Tuesday 7:00 PM, FCIT Lab 12.' AS body,
           'published' AS status,
           '2026-12-08 10:00:00' AS created_at
    UNION ALL
    SELECT 'Programming Club', 'Python Basics Workshop',
           'A beginner friendly workshop covering variables, loops and functions in Python. Bring your laptop with Python installed.',
           'published', '2026-11-25 12:00:00'
    UNION ALL
    SELECT 'Programming Club', 'Club Orientation Meeting',
           'Orientation meeting for new members at the start of the semester. This post is archived and should not appear on the public profile.',
           'archived', '2026-09-15 09:00:00'
    UNION ALL
    SELECT 'AI Club', 'Intro to Machine Learning Session',
           'A one hour session on what machine learning is, the main types of learning, and how to train a first simple model.',
           'published', '2026-12-03 11:00:00'
    UNION ALL
    SELECT 'AI Club', 'AI Paper Reading Circle',
           'Every two weeks we read and discuss one AI paper together. This round we start with a short survey on large language models.',
           'published', '2026-11-20 15:00:00'
    UNION ALL
    SELECT 'Google Club', 'Flutter Study Jam Registration Open',
           'Learn to build cross platform mobile apps with Flutter over three guided sessions. Seats are limited.',
           'published', '2026-12-05 13:00:00'
    UNION ALL
    SELECT 'Google Club', 'Google Cloud Skills Day',
           'Hands-on labs on Google Cloud basics: storage, virtual machines and deploying a simple web app.',
           'published', '2026-11-18 10:30:00'
    UNION ALL
    SELECT 'Data Science Club', 'Data Cleaning with Pandas Workshop',
           'Practice loading, cleaning and exploring a real dataset with Pandas. Suitable for students who know basic Python.',
           'published', '2026-12-06 14:00:00'
    UNION ALL
    SELECT 'Data Science Club', 'Kaggle Team Formation',
           'Looking for teammates for a Kaggle competition? Join our meetup to form teams and pick a challenge.',
           'published', '2026-11-22 16:00:00'
    UNION ALL
    SELECT 'Oracle Club', 'SQL Fundamentals Session',
           'Learn SELECT, JOIN, GROUP BY and subqueries with live examples. A good warm-up before database courses and certifications.',
           'published', '2026-12-02 12:30:00'
    UNION ALL
    SELECT 'IEEE Club', 'Technical Talk: Careers in Computing',
           'Guest speakers share their experience in software engineering, networking and research careers, followed by an open Q&A.',
           'published', '2026-12-01 18:00:00'
    UNION ALL
    SELECT 'IEEE Club', 'IEEE Membership Info Session',
           'Learn about IEEE student membership benefits, technical societies and how to join branch activities this semester.',
           'published', '2026-11-16 12:00:00'
) AS p
JOIN clubs c ON c.name = p.club;

-- ---------------------------------------------------------------------
-- Seed interests (demo). Student B is interested in Programming Club,
-- Student A in Data Science Club. Student A can submit to Programming
-- Club live during the demo.
-- ---------------------------------------------------------------------
INSERT INTO club_interests (club_id, user_id, message, status, created_at)
SELECT c.id, u.id, i.message, i.status, i.created_at
FROM (
    SELECT 'Programming Club' AS club, 'student.b@example.test' AS email,
           'I would like to join the competition preparation sessions.' AS message,
           'new' AS status, '2026-12-09 13:00:00' AS created_at
    UNION ALL
    SELECT 'Data Science Club', 'student.a@example.test',
           'Interested in the Pandas workshop and Kaggle teams.',
           'new', '2026-12-07 10:00:00'
) AS i
JOIN clubs c ON c.name = i.club
JOIN users u ON u.email = i.email;

-- ---------------------------------------------------------------------
-- Check: expected clubs_count = 6, posts_count = 12, interests_count = 2.
-- If they are 0, the demo users were not created yet (run the seeder).
-- ---------------------------------------------------------------------
SELECT
    (SELECT COUNT(*) FROM clubs)          AS clubs_count,
    (SELECT COUNT(*) FROM club_posts)     AS posts_count,
    (SELECT COUNT(*) FROM club_interests) AS interests_count;