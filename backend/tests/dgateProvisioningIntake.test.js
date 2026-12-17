"use strict";
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {prepareProvisioning,identical,createDgateProvisioningIntakeRouter} = require('../routes/dgateProvisioningIntake');
const target={requestPublicId:'123e4567-e89b-42d3-a456-426614174000',organizationId:11,productId:22,productCode:'HMS',productTenantId:33,provisioningJobId:44,operationCode:'PROVISION_TENANT'};
const dbRow={request_public_id:target.requestPublicId,platform_organization_id:11,platform_product_id:22,platform_product_tenant_id:33,platform_provisioning_job_id:44};
function fake(opts={}){
 const events=[];
 const conn={beginTransaction:async()=>events.push('begin'),commit:async()=>events.push('commit'),rollback:async()=>events.push('rollback'),release:()=>events.push('release'),execute:async(sql,args)=>{
   events.push({sql,args});
   if(opts.failure) throw Error('secret DB error');
   if(sql.includes('FROM dgate_platform_tenant_links'))return [opts.links||[]];
   if(sql.includes('FROM dgate_provisioning_intakes'))return [opts.existing||[]];
   return [{affectedRows:1}];
 }};
 return {events,factory:async()=>conn};
}
test('new tenant intake creates pending-only record',async()=>{const f=fake();assert.equal(await prepareProvisioning(target,f.factory),'PENDING_OWNER_CLAIM');assert.deepEqual(f.events.filter(x=>typeof x==='string'),['begin','commit','release']);const insert=f.events.find(x=>x.sql?.startsWith('INSERT'));assert.deepEqual(insert.args,[target.requestPublicId,11,22,33,44]);});
test('replay of exact request is idempotent',async()=>{const f=fake({existing:[dbRow]});assert.equal(await prepareProvisioning(target,f.factory),'ALREADY_PENDING');assert.ok(f.events.includes('rollback'));assert.ok(!f.events.includes('commit'));});
test('mismatched ownerless request conflicts',async()=>{const f=fake({existing:[{...dbRow,platform_organization_id:12}]});assert.equal(await prepareProvisioning(target,f.factory),'CONFLICT');});
test('existing verified mapping cannot be overwritten',async()=>{const f=fake({links:[{id:1}]});assert.equal(await prepareProvisioning(target,f.factory),'CONFLICT');});
test('duplicates fail closed',async()=>{const f=fake({existing:[dbRow,dbRow]});assert.equal(await prepareProvisioning(target,f.factory),'CONFLICT');});
test('SQL error rolls back, does not create owner',async()=>{const f=fake({failure:true});assert.equal(await prepareProvisioning(target,f.factory),'UNAVAILABLE');assert.ok(f.events.includes('rollback'));});
test('rejects another product',async()=>{assert.equal(await prepareProvisioning({...target,productCode:'CRM'},async()=>{throw Error('called')}),'DENIED');});
test('rejects malformed UUID before DB',async()=>{assert.equal(await prepareProvisioning({...target,requestPublicId:'oops'},async()=>{throw Error('called')}),'DENIED');});
test('rejects zero tenant ID before DB',async()=>{assert.equal(await prepareProvisioning({...target,productTenantId:0},async()=>{throw Error('called')}),'DENIED');});
test('rejects unexpected input fields before DB',async()=>{assert.equal(await prepareProvisioning({...target,superadminId:1},async()=>{throw Error('called')}),'DENIED');});
test('idempotency requires same job',()=>assert.equal(identical({...dbRow,platform_provisioning_job_id:99},target),false));
test('idempotency requires same tenant',()=>assert.equal(identical({...dbRow,platform_product_tenant_id:99},target),false));
test('endpoint can be constructed without DB env',()=>assert.ok(createDgateProvisioningIntakeRouter({serviceToken:'this-is-only-a-unit-test-secret-1234567',connectionFactory:async()=>{throw Error('unexpected')}})));