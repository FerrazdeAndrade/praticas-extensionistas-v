-- Migração 002: Tabelas do Botão de Pânico e Rede Municipal de Saquarema

CREATE TABLE IF NOT EXISTS rede_municipal_saquarema (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  cpf VARCHAR(20) NOT NULL,
  cns VARCHAR(30) NULL,
  nome_completo VARCHAR(150) NOT NULL,
  bairro VARCHAR(100) NOT NULL,
  ubs_referencia VARCHAR(120) NOT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_rede_municipal_cpf (cpf),
  KEY idx_rede_municipal_ativo (ativo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chamados_emergencia (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  usuario_id BIGINT UNSIGNED NOT NULL,
  cadastrado_municipio TINYINT(1) NOT NULL DEFAULT 0,
  unidade_destino VARCHAR(150) NOT NULL,
  latitude DECIMAL(10, 8) NULL,
  longitude DECIMAL(11, 8) NULL,
  status_ambulancia ENUM('PENDENTE_TRIAGEM', 'AMBULANCIA_ACIONADA', 'EM_DESLOCAMENTO', 'CONCLUIDO') NOT NULL DEFAULT 'PENDENTE_TRIAGEM',
  observacao_servidor VARCHAR(255) NOT NULL,
  criado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_emergencia_usuario_data (usuario_id, criado_em),
  KEY idx_emergencia_status_data (status_ambulancia, criado_em),
  CONSTRAINT fk_emergencia_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO rede_municipal_saquarema (cpf, cns, nome_completo, bairro, ubs_referencia, ativo)
VALUES ('12345678900', '700000000000001', 'Paciente Teste Saquarema', 'Bacaxá', 'ESF Bacaxá', 1);