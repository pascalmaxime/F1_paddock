<?php
// Paddock Manager — point d'entrée dans le portail.
// Vérifie la session puis sert le build Vite (app.html) en injectant window.PADDOCK
// (URL de l'API de sauvegarde, jeton CSRF, utilisateur connecté).
declare(strict_types=1);
require_once __DIR__ . '/../config.php';
require_once __DIR__ . '/api/_csrf.php';
require_login();

$html = @file_get_contents(__DIR__ . '/app.html');
if ($html === false) {
    http_response_code(500);
    exit('Paddock Manager : app.html introuvable (lancer « npm run portail » puis copier le dossier).');
}

$uid = (int) $_SESSION['uid'];
$nom = '';
try {
    $st = db()->prepare('SELECT * FROM users WHERE id = ?');
    $st->execute([$uid]);
    $u = $st->fetch(PDO::FETCH_ASSOC) ?: [];
    foreach (['prenom', 'nom', 'login', 'username', 'email'] as $col) {
        if (!empty($u[$col])) { $nom = (string) $u[$col]; break; }
    }
} catch (Throwable $e) {
    // le nom n'est qu'un confort d'affichage
}

$env = [
    'api'  => 'api/save.php',
    'csrf' => paddock_csrf_token(),
    'user' => ['id' => $uid, 'name' => $nom],
    'portal' => '/menu.php',
];
$inject = '<script>window.PADDOCK = ' . json_encode($env, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) . ';</script>';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
echo str_replace('</head>', $inject . "\n</head>", $html);
