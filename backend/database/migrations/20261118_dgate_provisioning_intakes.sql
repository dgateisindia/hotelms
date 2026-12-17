-- HMS schema-only; review and apply on the correct local HMS DB.
-- Staging is NOT proof of ownership and cannot grant product access.
CREATE TABLE IF NOT EXISTS dgate_provisioning_intakes (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 request_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 platform_organization_id BIGINT UNSIGNED NOT NULL,
 platform_product_id BIGINT UNSIGNED NOT NULL,
 platform_product_tenant_id BIGINT UNSIGNED NOT NULL,
 platform_provisioning_job_id BIGINT UNSIGNED NOT NULL,
 intake_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_OWNER_CLAIM',
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 UNIQUE KEY uq_intake_request (request_public_id),
 UNIQUE KEY uq_intake_tenant (platform_product_tenant_id),
 UNIQUE KEY uq_intake_job (platform_provisioning_job_id)
) ENGINE=InnoDB;