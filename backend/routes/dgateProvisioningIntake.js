"use strict";
const express = require('express');
const { sameToken, exactTarget } = require('./dgatePlatformTenantVerification');

const SQL_EXISTING = `SELECT request_public_id, platform_organization_id, platform_product_id,
  platform_product_tenant_id, platform_provisioning_job_id
  FROM dgate_provisioning_intakes WHERE platform_product_tenant_id = ?
  OR platform_provisioning_job_id = ? OR request_public_id = ? FOR UPDATE`;
const SQL_LINK = `SELECT id FROM dgate_platform_tenant_links
  WHERE platform_product_tenant_id = ? OR platform_provisioning_job_id = ? LIMIT 1`;
const SQL_INSERT = `INSERT INTO dgate_provisioning_intakes
  (request_public_id, platform_organization_id, platform_product_id,
  platform_product_tenant_id, platform_provisioning_job_id, intake_status)
  VALUES (?, ?, ?, ?, ?, 'PENDING_OWNER_CLAIM')`;

function identical(row, t) {
  return row && row.request_public_id === t.requestPublicId &&
    Number(row.platform_organization_id) === t.organizationId &&
    Number(row.platform_product_id) === t.productId &&
    Number(row.platform_product_tenant_id) === t.productTenantId &&
    Number(row.platform_provisioning_job_id) === t.provisioningJobId;
}

async function prepareProvisioning(target, connectionFactory) {
  const t = exactTarget(target);
  if (!t) return 'DENIED';
  const conn = await connectionFactory();
  let begun = false;
  try {
    await conn.beginTransaction(); begun = true;
    const [links] = await conn.execute(SQL_LINK,[t.productTenantId,t.provisioningJobId]);
    if (links.length !== 0) { await conn.rollback(); begun=false; return 'CONFLICT'; }
    const [existing] = await conn.execute(SQL_EXISTING,[t.productTenantId,t.provisioningJobId,t.requestPublicId]);
    if (existing.length) {
      const result = existing.length === 1 && identical(existing[0],t) ? 'ALREADY_PENDING' : 'CONFLICT';
      await conn.rollback(); begun=false; return result;
    }
    await conn.execute(SQL_INSERT,[t.requestPublicId,t.organizationId,t.productId,t.productTenantId,t.provisioningJobId]);
    await conn.commit(); begun=false;
    return 'PENDING_OWNER_CLAIM';
  } catch (e) {
    if (begun) { try { await conn.rollback(); } catch (_) {} }
    // Duplicate keys or DB failures never become success by assumption.
    return 'UNAVAILABLE';
  } finally { conn.release(); }
}

function createDgateProvisioningIntakeRouter(options={}) {
  const router = express.Router();
  const secret = options.serviceToken ?? process.env.DGATE_PLATFORM_HMS_VERIFY_TOKEN;
  const connectionFactory = options.connectionFactory ??
    (() => require('../config/db').promisePool.getConnection());
  router.post('/prepare', express.json({limit:'4kb'}), async (req,res) => {
    res.set('Cache-Control','no-store');
    const auth = req.get('authorization') || '';
    const supplied = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!sameToken(supplied,secret)) return res.status(401).json({success:false,code:'UNAUTHORIZED'});
    if (!exactTarget(req.body)) return res.status(400).json({success:false,code:'INVALID_TARGET'});
    let status;
    try { status=await prepareProvisioning(req.body,connectionFactory); }
    catch (_) { status='UNAVAILABLE'; }
    if (status === 'PENDING_OWNER_CLAIM' || status === 'ALREADY_PENDING') {
      return res.status(202).json({success:true,status});
    }
    return res.status(status==='CONFLICT'?409:status==='DENIED'?400:503)
      .json({success:false,code:status});
  });
  return router;
}
module.exports = {prepareProvisioning, createDgateProvisioningIntakeRouter, identical};