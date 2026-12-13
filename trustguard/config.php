<?php
declare(strict_types=1);

return [
    'db_host' => getenv('TRUSTGUARD_DB_HOST') ?: '127.0.0.1',
    'db_port' => getenv('TRUSTGUARD_DB_PORT') ?: '3306',
    'db_name' => getenv('TRUSTGUARD_DB_NAME') ?: 'trustguard',
    'db_user' => getenv('TRUSTGUARD_DB_USER') ?: 'root',
    'db_password' => getenv('TRUSTGUARD_DB_PASSWORD') ?: '',
];
