<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$https = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
session_set_cookie_params([
    'httponly' => true,
    'secure' => $https,
    'samesite' => 'Lax',
    'path' => '/',
]);
session_start();

function respond(array $data, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function requestData(): array
{
    $body = file_get_contents('php://input');
    if ($body === false || strlen($body) > 16384) {
        respond(['error' => 'Request body is too large.'], 413);
    }
    if ($body === '') {
        return [];
    }
    $data = json_decode($body, true);
    if (!is_array($data)) {
        respond(['error' => 'Request body must be valid JSON.'], 400);
    }
    return $data;
}

function requireCsrf(): void
{
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($token) || empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $token)) {
        respond(['error' => 'Your session expired. Refresh the page and try again.'], 403);
    }
}

function requireUser(): int
{
    if (!isset($_SESSION['user_id'])) {
        respond(['error' => 'Please sign in to continue.'], 401);
    }
    return (int) $_SESSION['user_id'];
}

function database(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $config = require __DIR__ . '/config.php';
    $dsn = sprintf(
        'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
        $config['db_host'],
        $config['db_port'],
        $config['db_name']
    );
    $pdo = new PDO($dsn, $config['db_user'], $config['db_password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    return $pdo;
}

function textLength(string $value): int
{
    if (function_exists('mb_strlen')) {
        return mb_strlen($value, 'UTF-8');
    }
    $count = preg_match_all('/./us', $value, $matches);
    return $count === false ? strlen($value) : $count;
}

function csrfToken(): string
{
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';

try {
    if ($method === 'GET' && $action === 'health') {
        // A small diagnostic endpoint: never returns credentials or exception details.
        database()->query('SELECT 1');
        respond(['status' => 'ok', 'database' => 'connected']);
    }

    if ($method === 'GET' && $action === 'session') {
        respond([
            'authenticated' => isset($_SESSION['user_id']),
            'csrf' => csrfToken(),
            'user' => isset($_SESSION['user_id']) ? [
                'name' => $_SESSION['user_name'],
                'email' => $_SESSION['user_email'],
            ] : null,
        ]);
    }

    if ($method === 'POST') {
        requireCsrf();
        $data = requestData();

        if ($action === 'register') {
            $name = trim((string) ($data['name'] ?? ''));
            $email = strtolower(trim((string) ($data['email'] ?? '')));
            $password = (string) ($data['password'] ?? '');
            if (textLength($name) < 2 || textLength($name) > 80) {
                respond(['error' => 'Name must be between 2 and 80 characters.'], 422);
            }
            if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
                respond(['error' => 'Enter a valid email address.'], 422);
            }
            if (strlen($password) < 12 || strlen($password) > 200) {
                respond(['error' => 'Password must be at least 12 characters.'], 422);
            }
            $statement = database()->prepare(
                'INSERT INTO users (name, email, password_hash) VALUES (:name, :email, :hash)'
            );
            try {
                $statement->execute([
                    'name' => $name,
                    'email' => $email,
                    'hash' => password_hash($password, PASSWORD_DEFAULT),
                ]);
            } catch (PDOException $error) {
                if ($error->getCode() === '23000') {
                    respond(['error' => 'An account with that email already exists.'], 409);
                }
                throw $error;
            }
            session_regenerate_id(true);
            $_SESSION['user_id'] = (int) database()->lastInsertId();
            $_SESSION['user_name'] = $name;
            $_SESSION['user_email'] = $email;
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
            respond([
                'authenticated' => true,
                'csrf' => $_SESSION['csrf'],
                'user' => ['name' => $name, 'email' => $email],
            ], 201);
        }

        if ($action === 'login') {
            $email = strtolower(trim((string) ($data['email'] ?? '')));
            $password = (string) ($data['password'] ?? '');
            $statement = database()->prepare('SELECT id, name, email, password_hash FROM users WHERE email = :email');
            $statement->execute(['email' => $email]);
            $user = $statement->fetch();
            if (!$user || !password_verify($password, $user['password_hash'])) {
                respond(['error' => 'Email or password is incorrect.'], 401);
            }
            if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
                $update = database()->prepare('UPDATE users SET password_hash = :hash WHERE id = :id');
                $update->execute(['hash' => password_hash($password, PASSWORD_DEFAULT), 'id' => $user['id']]);
            }
            session_regenerate_id(true);
            $_SESSION['user_id'] = (int) $user['id'];
            $_SESSION['user_name'] = $user['name'];
            $_SESSION['user_email'] = $user['email'];
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
            respond([
                'authenticated' => true,
                'csrf' => $_SESSION['csrf'],
                'user' => ['name' => $user['name'], 'email' => $user['email']],
            ]);
        }

        if ($action === 'logout') {
            requireUser();
            $_SESSION = [];
            if (ini_get('session.use_cookies')) {
                $params = session_get_cookie_params();
                setcookie(session_name(), '', [
                    'expires' => time() - 42000,
                    'path' => $params['path'],
                    'domain' => $params['domain'],
                    'secure' => $params['secure'],
                    'httponly' => $params['httponly'],
                    'samesite' => 'Lax',
                ]);
            }
            session_destroy();
            respond(['authenticated' => false]);
        }

        if ($action === 'deployment') {
            $userId = requireUser();
            $service = trim((string) ($data['svc'] ?? ''));
            $version = trim((string) ($data['ver'] ?? ''));
            $environment = (string) ($data['env'] ?? '');
            if (!preg_match('/^[a-z0-9][a-z0-9-]{1,38}$/i', $service)) {
                respond(['error' => 'Service name must be 2 to 39 letters, numbers or hyphens.'], 422);
            }
            if (!preg_match('/^[\w.+-]{1,32}$/', $version)) {
                respond(['error' => 'Enter a valid version, such as 1.4.2.'], 422);
            }
            if (!in_array($environment, ['development', 'staging', 'production'], true)) {
                respond(['error' => 'Select a valid deployment environment.'], 422);
            }
            $duplicate = database()->prepare(
                'SELECT id FROM deployment_requests
                 WHERE user_id = :user_id
                   AND BINARY service_name = BINARY :service
                   AND BINARY version = BINARY :version
                   AND environment = :environment
                 LIMIT 1'
            );
            $duplicate->execute([
                'user_id' => $userId,
                'service' => $service,
                'version' => $version,
                'environment' => $environment,
            ]);
            if ($duplicate->fetch()) {
                respond(['error' => 'That request is already recorded.'], 409);
            }
            $statement = database()->prepare(
                'INSERT INTO deployment_requests (user_id, service_name, version, environment, created_at)
                 VALUES (:user_id, :service, :version, :environment, :created_at)'
            );
            $statement->execute([
                'user_id' => $userId,
                'service' => $service,
                'version' => $version,
                'environment' => $environment,
                'created_at' => (int) floor(microtime(true) * 1000),
            ]);
            respond(['id' => (string) database()->lastInsertId()], 201);
        }

        if ($action === 'clear-deployments') {
            $statement = database()->prepare('DELETE FROM deployment_requests WHERE user_id = :user_id');
            $statement->execute(['user_id' => requireUser()]);
            respond(['deleted' => $statement->rowCount()]);
        }
    }

    if ($method === 'GET' && $action === 'deployments') {
        $userId = requireUser();
        $statement = database()->prepare(
            'SELECT id, service_name AS svc, version AS ver, environment AS env, created_at AS at
             FROM deployment_requests WHERE user_id = :user_id ORDER BY created_at DESC, id DESC'
        );
        $statement->execute(['user_id' => $userId]);
        respond(['deployments' => $statement->fetchAll()]);
    }

    if ($method === 'DELETE' && $action === 'deployment') {
        requireCsrf();
        $userId = requireUser();
        $data = requestData();
        $statement = database()->prepare(
            'DELETE FROM deployment_requests WHERE id = :id AND user_id = :user_id'
        );
        $statement->execute(['id' => (int) ($data['id'] ?? 0), 'user_id' => $userId]);
        if ($statement->rowCount() === 0) {
            respond(['error' => 'Request not found.'], 404);
        }
        respond(['deleted' => true]);
    }

    respond(['error' => 'Endpoint not found.'], 404);
} catch (Throwable $error) {
    error_log('TrustGuard API error: ' . get_class($error) . ': ' . $error->getMessage());
    respond(['error' => 'The server could not complete that request. Check the PHP error log for details.'], 500);
}
