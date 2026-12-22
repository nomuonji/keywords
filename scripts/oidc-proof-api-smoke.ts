import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { generateKeyPairSync } from 'node:crypto';
import { createLocalJWKSet, exportJWK, SignJWT } from 'jose';
import { createOidcProofAppForTest, registerOidcProofPost, GITHUB_OIDC_ISSUER } from '../src/oidc-proof.js';

const now=Math.floor(Date.now()/1000);
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048,publicExponent:0x10001});
const jwk=await exportJWK(publicKey), local=createLocalJWKSet({keys:[{...jwk,kid:'fixture-key',use:'sig',alg:'RS256'}]});
let keyResolutionCount=0;
const countedLocal=((header,token)=>{keyResolutionCount++;return local(header,token);}) as typeof local;
const p={
  audience:'keywords-sites-oidc-proof-test-offline1',repository:'nomuonji/keywords',repository_id:'1082746444',
  repository_owner:'nomuonji',repository_owner_id:'63096515',actor:'nomuonji',actor_id:'63096515',
  workflow_ref:'nomuonji/keywords/.github/workflows/proof.yml@refs/heads/proof/offline-fixture',
  workflow_sha:'ea267c0f5016450adcc777f1dba538ab304985fd',sha:'2833f3cc8da2ce30b36ed26d680d594ce49c0f88',
  ref:'refs/heads/proof/offline-fixture',sub:'repo:nomuonji/keywords:ref:refs/heads/proof/offline-fixture',
  event_name:'workflow_dispatch'
};
const testRunId='1234567890',testRunAttempt='1';
const env={VERCEL_ENV:'preview',OIDC_PROOF_ENABLED:'true',OIDC_PROOF_EXPIRES_AT:String(now+3600),OIDC_PROOF_ALLOWLIST_JSON:JSON.stringify(p)};
type TokenOptions={issuer?:string;audience?:string|string[];header?:Record<string,unknown>;iat?:number;nbf?:number;exp?:number};
const token=async(patch:Record<string,unknown>={},opts:TokenOptions={})=>{
  const payload={repository:p.repository,repository_id:p.repository_id,repository_owner:p.repository_owner,
    repository_owner_id:p.repository_owner_id,actor:p.actor,actor_id:p.actor_id,workflow_ref:p.workflow_ref,
    workflow_sha:p.workflow_sha,sha:p.sha,ref:p.ref,sub:p.sub,event_name:p.event_name,
    run_id:testRunId,run_attempt:testRunAttempt,...patch};
  return new SignJWT(payload).setProtectedHeader({alg:'RS256',kid:'fixture-key',typ:'JWT',...opts.header})
    .setIssuer(opts.issuer??GITHUB_OIDC_ISSUER).setAudience(opts.audience??p.audience)
    .setIssuedAt(opts.iat??now-2).setNotBefore(opts.nbf??now-2)
    .setExpirationTime(opts.exp??now+120).setJti('fixture-jti').sign(privateKey);
};
const app=createOidcProofAppForTest(env,countedLocal);
const remoteSitesApp=new Hono();
remoteSitesApp.get('/api/remote-sites',c=>c.json({legacyReadOnlyGet:true}));
registerOidcProofPost(remoteSitesApp,'/api/remote-sites',env,countedLocal);
const productionRemoteSitesApp=new Hono();
productionRemoteSitesApp.get('/api/remote-sites',c=>c.json({legacyReadOnlyGet:true}));
registerOidcProofPost(productionRemoteSitesApp,'/api/remote-sites',{...env,VERCEL_ENV:'production'},countedLocal);

const mainPolicy={...p,ref:'refs/heads/main',sub:'repo:nomuonji/keywords:ref:refs/heads/main',
  workflow_ref:'nomuonji/keywords/.github/workflows/proof.yml@refs/heads/main'};
const mainEnv={...env,OIDC_PROOF_ALLOWLIST_JSON:JSON.stringify(mainPolicy)};
const request=(jwt:string,init:RequestInit={})=>new Request('https://preview.test/api/oidc-proof',{
  method:'POST',headers:{authorization:'Bearer '+jwt},...init
});
const mainProof=await token({ref:mainPolicy.ref,sub:mainPolicy.sub,workflow_ref:mainPolicy.workflow_ref});
assert.equal((await createOidcProofAppForTest(mainEnv,countedLocal).request(request(mainProof))).status,200);
assert.equal((await createOidcProofAppForTest(env,local).request(request(mainProof))).status,404);
const good=await token(),res=await app.request(request(good));
assert.equal(res.status,200);assert.deepEqual(await res.json(),{decision:'pass',runId:testRunId});
const dynamicRun=await token({run_id:'1234567891',run_attempt:'1'});
const dynamicResponse=await app.request(request(dynamicRun));
assert.equal(dynamicResponse.status,200);assert.deepEqual(await dynamicResponse.json(),{decision:'pass',runId:'1234567891'});
const issuePolicy={...p,event_name:'issue_comment'};
const issueEnv={...env,OIDC_PROOF_ALLOWLIST_JSON:JSON.stringify(issuePolicy)};
const issueToken=await token({event_name:'issue_comment'});
assert.equal((await createOidcProofAppForTest(issueEnv,countedLocal).request(request(issueToken))).status,200);
assert.equal((await app.request(request(issueToken))).status,404);
const legacyGet=await remoteSitesApp.request(new Request('https://preview.test/api/remote-sites'));
assert.equal(legacyGet.status,200);assert.deepEqual(await legacyGet.json(),{legacyReadOnlyGet:true});
const integratedPost=await remoteSitesApp.request(new Request('https://preview.test/api/remote-sites',{method:'POST',headers:{authorization:'Bearer '+good}}));
assert.equal(integratedPost.status,200);assert.deepEqual(await integratedPost.json(),{decision:'pass',runId:testRunId});
const beforeProductionDeny=keyResolutionCount;
const productionPost=await productionRemoteSitesApp.request(new Request('https://preview.test/api/remote-sites',{method:'POST',headers:{authorization:'Bearer '+good}}));
assert.equal(productionPost.status,404);assert.equal(keyResolutionCount,beforeProductionDeny,'production deny must not resolve a signing key');
const beforeQueryDeny=keyResolutionCount;
const noBodyQuery=await remoteSitesApp.request(new Request('https://preview.test/api/remote-sites?actor=other',{method:'POST',headers:{authorization:'Bearer '+good}}));
assert.equal(noBodyQuery.status,404);assert.equal(keyResolutionCount,beforeQueryDeny,'query deny must not resolve a signing key');
assert.equal(res.headers.get('cache-control'),'private, no-store');assert.equal(res.headers.get('x-content-type-options'),'nosniff');

for(const e of [
  {},{...env,VERCEL_ENV:'production'},{...env,OIDC_PROOF_ENABLED:'false'},
  {...env,OIDC_PROOF_EXPIRES_AT:String(now-1)},{...env,OIDC_PROOF_ALLOWLIST_JSON:undefined},
  {...env,OIDC_PROOF_ALLOWLIST_JSON:JSON.stringify({...p,audience:'production'})},
  {...env,OIDC_PROOF_ALLOWLIST_JSON:JSON.stringify((({sha,...rest})=>rest)(p))}
]) assert.equal((await createOidcProofAppForTest(e,local).request(request(good))).status,404);
for(const req of [
  new Request('https://preview.test/api/oidc-proof',{method:'GET',headers:{authorization:'Bearer '+good}}),
  new Request('https://preview.test/api/oidc-proof?actor=other',{method:'POST',headers:{authorization:'Bearer '+good}}),
  new Request('https://preview.test/api/oidc-proof',{method:'POST',headers:{authorization:'Bearer '+good},body:'{}'}),
  new Request('https://preview.test/api/oidc-proof',{method:'POST',headers:{authorization:'Bearer '+'A'.repeat(8200)}})
]) assert.equal((await app.request(req)).status,404);
for(const patch of [
  {repository:'other/repo'},{repository_id:'1'},{repository_owner:'other'},{repository_owner_id:'1'},
  {actor:'other'},{actor_id:'1'},{workflow_ref:'wrong'},{workflow_sha:'f'.repeat(40)},{sha:'f'.repeat(40)},
  {ref:'refs/heads/main'},{sub:'repo:other/repo:ref:refs/heads/main'},
  {event_name:'schedule'},{run_id:'0'},{run_id:'not-numeric'},{run_id:undefined},
  {run_attempt:'0'},{run_attempt:'2'},{run_attempt:'not-numeric'},{run_attempt:undefined}
]) assert.equal((await app.request(request(await token(patch)))).status,404);
for(const opts of [
  {issuer:'https://issuer.invalid'},{audience:'wrong'},{audience:[p.audience,'extra']},{header:{kid:''}},{header:{kid:undefined}},{header:{typ:'JWS'}},{header:{jku:'https://invalid.test/jwks'}},
  {iat:now-700,exp:now+1},{nbf:now+60},{exp:now-1},{exp:now+900}
]) assert.equal((await app.request(request(await token({},opts)))).status,404);
const [signedHeader,signedPayload,signedSignature]=good.split('.');
const tampered=[signedHeader,signedPayload,(signedSignature[0]==='A'?'B':'A')+signedSignature.slice(1)].join('.');
assert.equal((await app.request(request(tampered))).status,404);
console.log('preview-only OIDC proof handler smoke passed (synthetic key injection; actual Vercel module wiring not exercised)');
