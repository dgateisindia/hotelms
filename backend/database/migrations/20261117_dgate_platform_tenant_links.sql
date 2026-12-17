-- HMS: one verified Platform organization-to-owner linkage per product.
-- Never auto-create or auto-link owners. Every row requires separate owner authorization.
-- This migration is NOT executed by the installer; review DB schema before applying.
CREATE TABLE IF NOT EXISTS dgate_platform_tenant_links (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  platform_organization_id BIGINT UNSIGNED NOT NULL,
  platform_product_id BIGINT UNSIGNED NOT NULL,
  platform_product_tenant_id BIGINT UNSIGNED NOT NULL,
  platform_provisioning_job_id BIGINT UNSIGNED NOT NULL,
  request_public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  superadmin_id INT NOT NULL,
  external_tenant_reference VARCHAR(190) NOT NULL,
  link_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_platform_org_product (platform_organization_id, platform_product_id),
  UNIQUE KEY uq_platform_tenant (platform_product_tenant_id),
  UNIQUE KEY uq_platform_job (platform_provisioning_job_id),
  UNIQUE KEY uq_hms_external_reference (external_tenant_reference),
  KEY idx_hms_owner (superadmin_id)
) ENGINE=InnoDB;