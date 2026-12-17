'use strict';
const express = require('express');
const { createHash, timingSafeEqual } = require('node:crypto');
// DB module is loaded only for a real lookup; unit tests inject an isolated lookup.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE = /^[A-Z][A-Z0-9_]{1,39}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,189}$/;
const positive = x => typeof x === 'number' && Number.isSafeInteger(x) && x > 0;
const tokenValid = x => typeof x === 'string' && x.length >= 24 && x.length <= 2048 && !/[\s\r\n]/.test(x);
const sameToken = (supplied, configured) => {
  if (!tokenValid(supplied) || !tokenValid(configured)) return false;
  const left = createHash('sha256').update(supplied).digest();
  const right = createHash('sha256').update(configured).digest();
  return timingSafeEqual(left, right);
};
const exactTarget = input => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const keys = Object.keys(input).sort();
  const expected = ['operationCode','organizationId','productCode','productId','productTenantId','provisioningJobId','requestPublicId'].sort();
  if (JSON.stringify(keys) !== JSON.stringify(expected)) return null;
  if (!UUID.test(input.requestPublicId) || !positive(input.organizationId) ||
      !positive(input.productId) || !positive(input.productTenantId) ||
      !positive(input.provisioningJobId) || input.productCode !== 'HMS' ||
      !CODE.test(input.productCode) || input.operationCode !== 'PROVISION_TENANT') return null;
  return input;
};

/** Read-only owner proof; mapping must be inserted separately after owner authorization. */
async function verifyMapping(input, lookup) {
  const target = exactTarget(input);
  if (!target) return null;
  const runLookup = lookup ?? ((sql, params) => require('../config/db').promisePool.query(sql, params));
  const [rows] = await runLookup(`
    SELECT l.platform_organization_id, l.platform_product_id,
      l.platform_product_tenant_id, l.platform_provisioning_job_id,
      l.request_public_id, l.external_tenant_reference
    FROM dgate_platform_tenant_links l
    INNER JOIN superadmins s ON s.superadmin_id = l.superadmin_id
    WHERE l.platform_organization_id = ? AND l.platform_product_id = ?
      AND l.platform_product_tenant_id = ? AND l.platform_provisioning_job_id = ?
      AND l.request_public_id = ? AND l.link_status = 'ACTIVE'
      AND s.status = 'active'
    LIMIT 2`, [target.organizationId, target.productId,
      target.productTenantId, target.provisioningJobId, target.requestPublicId]);
  if (!Array.isArray(rows) || rows.length !== 1) return null;
  const r = rows[0];
  if (Number(r.platform_organization_id) !== target.organizationId ||
      Number(r.platform_product_id) !== target.productId ||
      Number(r.platform_product_tenant_id) !== target.productTenantId ||
      Number(r.platform_provisioning_job_id) !== target.provisioningJobId ||
      r.request_public_id !== target.requestPublicId ||
      typeof r.external_tenant_reference !== 'string' || !REF.test(r.external_tenant_reference)) return null;
  return { verified: true, productCode: 'HMS', organizationId: target.organizationId,
    productId: target.productId, externalTenantReference: r.external_tenant_reference };
}
function createDgateVerificationRouter(options = {}) {
  const router = express.Router();
  const envToken = options.serviceToken ?? process.env.DGATE_PLATFORM_HMS_VERIFY_TOKEN;
  const lookup = options.lookup;
  router.post('/verify-provisioned-tenant', express.json({limit:'4kb'}), async (req,res) => {
    res.set('Cache-Control','no-store');
    const authorization = req.get('authorization') || '';
    const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!sameToken(supplied, envToken)) return res.status(401).json({ verified:false });
    if (!exactTarget(req.body)) return res.status(400).json({ verified:false });
    try {
      const evidence = await verifyMapping(req.body, lookup);
      if (!evidence) return res.status(404).json({ verified:false });
      return res.status(200).json(evidence);
    } catch (_) {
      return res.status(503).json({ verified:false });
    }
  });
  return router;
}
module.exports = { createDgateVerificationRouter, verifyMapping, exactTarget, sameToken };