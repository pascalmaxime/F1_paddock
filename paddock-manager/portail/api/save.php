<?php
// API de sauvegarde de Paddock Manager : list / load / save / delete.
// Chaque utilisateur ne voit que ses propres parties (filtre sur user_id partout).
declare(strict_types=1);
require_once __DIR__ . '/../../config.php';
require_once __DIR__ . '/_csrf.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function out(int $code, array $data): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

if (empty($_SESSION['uid'])) out(401, ['error' => 'non connecté']);
if (!paddock_csrf_check()) out(403, ['error' => 'jeton CSRF invalide']);

$uid = (int) $_SESSION['uid'];
$action = (string) ($_GET['action'] ?? '');
$pdo = db();
const MAX_BYTES = 8 * 1024 * 1024;

switch ($action) {
    case 'list':
        $st = $pdo->prepare('SELECT meta FROM paddock_saves WHERE user_id = ? ORDER BY updated_at DESC');
        $st->execute([$uid]);
        $saves = array_map(fn($m) => json_decode((string) $m, true), $st->fetchAll(PDO::FETCH_COLUMN));
        out(200, ['saves' => array_values(array_filter($saves))]);

    case 'load':
        $id = (string) ($_GET['id'] ?? '');
        $st = $pdo->prepare('SELECT data FROM paddock_saves WHERE user_id = ? AND save_id = ?');
        $st->execute([$uid, $id]);
        $data = $st->fetchColumn();
        out(200, ['career' => $data === false ? null : json_decode((string) $data, true)]);

    case 'save':
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(405, ['error' => 'POST attendu']);
        $raw = file_get_contents('php://input');
        if ($raw === false || strlen($raw) > MAX_BYTES) out(413, ['error' => 'sauvegarde trop lourde']);
        $body = json_decode($raw, true);
        $meta = $body['meta'] ?? null;
        $career = $body['career'] ?? null;
        $id = is_array($meta) ? (string) ($meta['id'] ?? '') : '';
        if ($id === '' || strlen($id) > 64 || !is_array($career) || ($career['id'] ?? '') !== $id) out(400, ['error' => 'données invalides']);
        $st = $pdo->prepare(
            'INSERT INTO paddock_saves (user_id, save_id, name, meta, data, updated_at)
             VALUES (?, ?, ?, ?, ?, NOW())
             ON DUPLICATE KEY UPDATE name = VALUES(name), meta = VALUES(meta), data = VALUES(data), updated_at = NOW()'
        );
        $st->execute([
            $uid, $id, mb_substr((string) ($meta['name'] ?? ''), 0, 120),
            json_encode($meta, JSON_UNESCAPED_UNICODE), json_encode($career, JSON_UNESCAPED_UNICODE),
        ]);
        out(200, ['ok' => true]);

    case 'delete':
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(405, ['error' => 'POST attendu']);
        $body = json_decode((string) file_get_contents('php://input'), true);
        $st = $pdo->prepare('DELETE FROM paddock_saves WHERE user_id = ? AND save_id = ?');
        $st->execute([$uid, (string) ($body['id'] ?? '')]);
        out(200, ['ok' => true]);

    default:
        out(400, ['error' => 'action inconnue']);
}
