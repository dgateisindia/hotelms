CREATE TABLE booking_creation_idempotency (
  hotel_id INT NOT NULL,
  admin_id INT NOT NULL,
  idempotency_key VARBINARY(36) NOT NULL,
  request_hash BINARY(32) NOT NULL,
  response_body MEDIUMTEXT NULL,
  PRIMARY KEY (hotel_id, admin_id, idempotency_key),
  CONSTRAINT chk_booking_creation_key CHECK (OCTET_LENGTH(idempotency_key) = 36),
  CONSTRAINT chk_booking_creation_response CHECK (response_body IS NULL OR JSON_VALID(response_body))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
