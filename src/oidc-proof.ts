/**
 * Default-off, preview-only OIDC proof endpoint. It returns an opaque proof
 * signal only: no roles, credentials, Sites access, task writes, Firestore,
 * replay state, or production authorization. Config comes only from server env.
 */
import { Hono } from 'hono';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export const GITHUB_OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
export const GITHUB_OIDC_JWKS_URL = 'https://token.actions.githubusercontent.com/.well-known/jwks';
const MAX_TOKEN_BYTES = 8192, MAX_CONFIG_BYTES = 4096, MAX_CONFIG_TTL = 86400, MAX_TOKEN_TTL = 600;
type Env = Readonly<Record<string, string | undefined>>;
type Policy = Readonly<{
  audience:string; repository:string; repository_id:string; repository_owner:string; repository_owner_id:string;
  actor:string; actor_id:string; workflow_ref:string; workflow_sha:string; sha:string; ref:string; sub:string;
  event_name:'workflow_dispatch'|'issue_comment';
}>;
const keys = ['audience','repository','repository_id','repository_owner','repository_owner_id','actor','actor_id',
  'workflow_ref','workflow_sha','sha','ref','sub','event_name'] as const;
const denied = Object.freeze({decision:'deny' as const});
const headers = {'cache-control':'private, no-store','x-content-type-options':'nosniff'};

function readPolicy(env:Env, now:number):Policy|null {
  if(env.VERCEL_ENV!=='preview'||env.OIDC_PROOF_ENABLED!=='true') return null;
  const expiry=env.OIDC_PROOF_EXPIRES_AT??'';
  if(!/^\d{10}$/.test(expiry)||Number(expiry)<=now||Number(expiry)>now+MAX_CONFIG_TTL) return null;
  const raw=env.OIDC_PROOF_ALLOWLIST_JSON;
  if(!raw||Buffer.byteLength(raw,'utf8')>MAX_CONFIG_BYTES) return null;
  try {
    const parsed:unknown=JSON.parse(raw);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)) return null;
    const v=parsed as Record<string,unknown>;
    if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(v,k))||
       keys.some(k=>typeof v[k]!=='string'||v[k].length<1||v[k].length>256)) return null;
    const p=v as unknown as Policy;
    if(!/^keywords-sites-oidc-proof-test-[A-Za-z0-9_-]{8,64}$/.test(p.audience)||
      !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(p.repository)||!/^\d{1,20}$/.test(p.repository_id)||
      !/^[A-Za-z0-9-]+$/.test(p.repository_owner)||!p.repository.startsWith(p.repository_owner+'/')||
      !/^\d{1,20}$/.test(p.repository_owner_id)||!/^[A-Za-z0-9-]{1,39}$/.test(p.actor)||
      !/^\d{1,20}$/.test(p.actor_id)||!/^[0-9a-f]{40}$/.test(p.workflow_sha)||!/^[0-9a-f]{40}$/.test(p.sha)||
      !/^(?:refs\/heads\/main|refs\/heads\/proof\/[A-Za-z0-9._/-]{1,100})$/.test(p.ref)||p.sub!=='repo:'+p.repository+':ref:'+p.ref||
      (p.event_name!=='workflow_dispatch'&&p.event_name!=='issue_comment')||
      !p.workflow_ref.startsWith(p.repository+'/.github/workflows/')||!p.workflow_ref.endsWith('@'+p.ref)) return null;
    return Object.freeze({...p});
  } catch { return null; }
}
function readBearer(request:Request):string|null {
  const auth=request.headers.get('authorization');
  if(!auth||Buffer.byteLength(auth,'utf8')>MAX_TOKEN_BYTES+7) return null;
  const match=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(auth);
  return match&&Buffer.byteLength(match[1],'utf8')<=MAX_TOKEN_BYTES?match[1]:null;
}
function matches(c:Record<string,unknown>,p:Policy,now:number):boolean {
  return c.aud===p.audience&&c.repository===p.repository&&c.repository_id===p.repository_id&&c.repository_owner===p.repository_owner&&
    c.repository_owner_id===p.repository_owner_id&&c.actor===p.actor&&c.actor_id===p.actor_id&&
    c.workflow_ref===p.workflow_ref&&c.workflow_sha===p.workflow_sha&&c.sha===p.sha&&c.ref===p.ref&&c.sub===p.sub&&
    c.event_name===p.event_name&&typeof c.run_id==='string'&&/^[1-9]\d{0,19}$/.test(c.run_id)&&
    typeof c.run_attempt==='string'&&c.run_attempt==='1'&&
    Number.isSafeInteger(c.iat)&&Number.isSafeInteger(c.nbf)&&Number.isSafeInteger(c.exp)&&
    (c.iat as number)<=now+20&&(c.nbf as number)<=now+20&&(c.exp as number)>now&&
    (c.exp as number)-(c.iat as number)<=MAX_TOKEN_TTL&&(c.exp as number)<=now+MAX_TOKEN_TTL&&
    typeof c.jti==='string'&&c.jti.length>0&&c.jti.length<=128;
}
function createApp(env:Env,getKey:JWTVerifyGetKey) {
  const app=new Hono();
  app.all('/api/oidc-proof',async c=>{
    const now=Math.floor(Date.now()/1000),p=readPolicy(env,now);
    if(!p) return c.json(denied,404,headers);
    const url=new URL(c.req.url);
    if(c.req.method!=='POST'||url.search||c.req.raw.body!==null) return c.json(denied,404,headers);
    const token=readBearer(c.req.raw);
    if(!token) return c.json(denied,404,headers);
    try {
      const verified=await jwtVerify(token,getKey,{
        issuer:GITHUB_OIDC_ISSUER,audience:p.audience,algorithms:['RS256'],
        requiredClaims:['iat','nbf','exp'],maxTokenAge:'10m',clockTolerance:20
      });
      const h=verified.protectedHeader;
      if(h.typ!=='JWT'||typeof h.kid!=='string'||h.kid.length===0||Object.keys(h).some(k=>!['alg','kid','typ'].includes(k))||
         !matches(verified.payload as Record<string,unknown>,p,now)) return c.json(denied,404,headers);
      return c.json({decision:'pass',runId:verified.payload.run_id},200,headers);
    } catch { return c.json(denied,404,headers); }
  });
  app.all('*',c=>c.json(denied,404,headers));
  return app;
}

/** Fixture-only dependency injection; this factory is not the configured server route. */
export function createOidcProofAppForTest(env:Env,getKey:JWTVerifyGetKey) { return createApp(env,getKey); }

/** Route selector for the preview-only proof mounted on the existing Sites MCP function.
 * Vercel rewrites /api/oidc-proof into that function with a private routing marker.
 * This marker selects a handler only; it never grants access.
 */
export function oidcProofDispatchMode(value:string|URL):'none'|'proof'|'invalid' {
  const url = new URL(value);
  const params = [...url.searchParams.entries()];
  const marker = params.some(([name]) => name === '__view');
  if (url.pathname === '/api/oidc-proof') {
    if (params.length === 0 || (params.length === 1 && params[0][0] === '__view' && params[0][1] === 'oidc-proof')) return 'proof';
    return 'invalid';
  }
  if (!marker) return 'none';
  return params.length === 1 && params[0][0] === '__view' && params[0][1] === 'oidc-proof' ? 'proof' : 'invalid';
}
const githubKeys=createRemoteJWKSet(new URL(GITHUB_OIDC_JWKS_URL),{timeoutDuration:5000});
export const oidcProofApp = createApp(process.env,githubKeys);