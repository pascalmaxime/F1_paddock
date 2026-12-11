-- Paddock Manager : sauvegardes par utilisateur + tuile du menu.
-- Base suivi_conges. Additif : ne touche à aucune table existante.
CREATE TABLE IF NOT EXISTS paddock_saves (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  save_id VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL DEFAULT '',
  meta TEXT NOT NULL,
  data LONGTEXT NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_paddock_user_save (user_id, save_id),
  KEY idx_paddock_user (user_id, updated_at),
  CONSTRAINT fk_paddock_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO apps (cle, nom, url, actif, version)
SELECT 'paddock', 'Paddock Manager', 'paddock/index.php', 1, '0.1.0'
WHERE NOT EXISTS (SELECT 1 FROM apps WHERE cle = 'paddock');
