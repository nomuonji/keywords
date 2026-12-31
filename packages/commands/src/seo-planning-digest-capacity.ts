// The existing planner digest is an overwrite-only analytics view. Its
// low-priority selected-page tail is already disposable (minimum 10 pages).
// Measure the *encoded* whole document, not the decoded display JSON.
export const MAX_ENCODED_PLANNING_DIGEST_BYTES=500_000;
export const encodedPlanningDigestBytes=(fields:Record<string,unknown>)=>Buffer.byteLength(JSON.stringify({fields}),'utf8');
export type PlanningPageCompaction={pages:unknown;selectedCount:unknown};
const obj=(x:unknown):x is Record<string,any>=>!!x&&typeof x==='object'&&!Array.isArray(x);

export function fitEncodedPlanningDigestPages(fields:Record<string,unknown>):{analyticsPatch?:PlanningPageCompaction}|null{
  if(encodedPlanningDigestBytes(fields)<=MAX_ENCODED_PLANNING_DIGEST_BYTES)return {};
  const pages=fields.pages,count=fields.selectedCount,policy=fields.policy;
  // Only the known analytics selection may be shortened. Never normalize,
  // delete or re-encode other fields, including private editorial evidence.
  if(!obj(pages)||Object.keys(pages).length!==1||!obj(pages.arrayValue)||
    Object.keys(pages.arrayValue).length!==1||!Array.isArray(pages.arrayValue.values)||
    !obj(count)||Object.keys(count).length!==1||
    !obj(policy)||!obj(policy.mapValue)||!obj(policy.mapValue.fields))return null;
  const values=pages.arrayValue.values,contract=policy.mapValue.fields;
  if(values.length<=10||values.length>60||count.integerValue!==String(values.length)||
    contract.purpose?.stringValue!=='article_driven_issue_planning'||
    contract.overwriteLatestOnly?.booleanValue!==true||
    contract.durableAnalyticsRecord?.stringValue!=='one_site_digest_only'||
    contract.durableUrlAnalytics?.booleanValue!==false||
    contract.maxPages?.integerValue!=='60')return null;
  for(let n=values.length-1;n>=10;n--){
    const analyticsPatch={pages:{arrayValue:{values:values.slice(0,n)}},selectedCount:{integerValue:String(n)}};
    if(encodedPlanningDigestBytes({...fields,...analyticsPatch})<=MAX_ENCODED_PLANNING_DIGEST_BYTES)return {analyticsPatch};
  }
  return null;
}
