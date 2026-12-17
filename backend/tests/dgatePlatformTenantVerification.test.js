'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { exactTarget, sameToken, verifyMapping } = require('../routes/dgatePlatformTenantVerification');
const req = { requestPublicId:'123e4567-e89b-42d3-a456-426614174000', organizationId:1,
  productId:2, productCode:'HMS', productTenantId:3, provisioningJobId:4, operationCode:'PROVISION_TENANT' };
const row = { platform_organization_id:1,platform_product_id:2,platform_product_tenant_id:3,
  platform_provisioning_job_id:4,request_public_id:req.requestPublicId,external_tenant_reference:'HMS-OWNER-1' };
const token = 'local-only-secret-token-length-32-ab';
test('valid request target',()=>assert.deepEqual(exactTarget(req),req));
test('reject additional body property',()=>assert.equal(exactTarget({...req,superadminId:9}),null));
test('reject non HMS code',()=>assert.equal(exactTarget({...req,productCode:'CRM'}),null));
test('reject invalid org id',()=>assert.equal(exactTarget({...req,organizationId:0}),null));
test('reject malformed UUID',()=>assert.equal(exactTarget({...req,requestPublicId:'bad'}),null));
test('reject unexpected operation',()=>assert.equal(exactTarget({...req,operationCode:'CREATE_HOTEL'}),null));
test('constant time token matches exact',()=>assert.equal(sameToken(token,token),true));
test('token mismatch denied',()=>assert.equal(sameToken(token,token+'x'),false));
test('missing token denied',()=>assert.equal(sameToken('',token),false));
test('proper mapping succeeds',async()=>assert.deepEqual(await verifyMapping(req,async()=>[[row]]),
 {verified:true,productCode:'HMS',organizationId:1,productId:2,externalTenantReference:'HMS-OWNER-1'}));
test('missing mapping fails closed',async()=>assert.equal(await verifyMapping(req,async()=>[[]]),null));
test('duplicate mapping fails closed',async()=>assert.equal(await verifyMapping(req,async()=>[[row,row]]),null));
test('wrong tenant mapping fails closed',async()=>assert.equal(await verifyMapping(req,async()=>[[{...row,platform_product_tenant_id:8}]]),null));
test('wrong request mapping fails closed',async()=>assert.equal(await verifyMapping(req,async()=>[[{...row,request_public_id:'bad'}]]),null));
test('unsafe external reference rejected',async()=>assert.equal(await verifyMapping(req,async()=>[[{...row,external_tenant_reference:'bad ref'}]]),null));
test('SQL scopes all prepared identities',async()=>{ let args; await verifyMapping(req,async(_sql,a)=>{args=a;return [[]]});assert.deepEqual(args,[1,2,3,4,req.requestPublicId]);});