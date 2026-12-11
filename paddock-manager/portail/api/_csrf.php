<?php
// CSRF autonome (session), comme le module F1 : indépendant d'un éventuel helper du portail.
declare(strict_types=1);
if (session_status() !== PHP_SESSION_ACTIVE) session_start();

function paddock_csrf_token(): string {
    if (empty($_SESSION['paddock_csrf'])) $_SESSION['paddock_csrf'] = bin2hex(random_bytes(32));
    return $_SESSION['paddock_csrf'];
}

function paddock_csrf_check(): bool {
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    return is_string($sent) && $sent !== '' && hash_equals(paddock_csrf_token(), $sent);
}
