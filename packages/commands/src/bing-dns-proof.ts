// Publish only the exact Bing-issued DNS ownership proof for an authorized
// Antonbase property. Never replace an existing DNS record or change routing.
type Row=Record<string,unknown>;
const TARGET='verify.bing.com';
const ROOT='antonbase.com';
function safeName(code:unknown, property:string):string|null {
  if(typeof code!=='string')return null;
  const name=code.trim().toLowerCase().replace(/\.$/,'');
  const host=new URL(property).hostname;
  if(!host.endsWith('.'+ROOT))return null;
  const label=name.split('.')[0];
  if(!/^[a-f0-9]{32}$/.test(label))return null;
  return name===label+'.'+host || name===label+'.'+ROOT ? name:null;
}
export function createBingDnsProofPublisher(token=process.env.CLOUDFLARE_API_TOKEN, fetcher:typeof fetch=fetch) {
  const key=token?.trim();
  let zone:Promise<string|null>|undefined;
  async function call(path:string, body?:unknown):Promise<any> {
    let res:Response;
    try {
      res=await fetcher('https://api.cloudflare.com/client/v4'+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(15000)});
    } catch {throw Error('dns_network_error');}
    if(!res.ok)throw Error('dns_http_'+res.status);
    let json:any;try{json=await res.json()}catch{throw Error('dns_invalid_response')}
    if(json?.success!==true)throw Error('dns_api_rejected');
    return json.result;
  }
  return async(property:string,code:unknown):Promise<string>=>{
    if(!key)return 'dns_credentials_not_configured';
    const name=safeName(code,property);
    if(!name)return 'dns_proof_format_not_recognized';
    try{
      const id=await(zone??=(async()=>{
        const rows=await call('/zones?name='+ROOT+'&status=active');
        if(!Array.isArray(rows))throw Error('dns_invalid_response');
        const matches=rows.filter((r:Row)=>r.name===ROOT&&r.status==='active'&&typeof r.id==='string'&&/^[a-f0-9]{32}$/i.test(r.id));
        return matches.length===1?matches[0].id as string:null;
      })());
      if(!id)return 'dns_zone_not_available';
      const path='/zones/'+id+'/dns_records';
      const records=await call(path+'?name='+encodeURIComponent(name));
      if(!Array.isArray(records))throw Error('dns_invalid_response');
      const exact=records.filter((r:Row)=>r.name===name);
      if(exact.length) return exact.length===1&&exact[0].type==='CNAME'&&String(exact[0].content).replace(/\.$/,'')===TARGET&&exact[0].proxied===false?'dns_proof_exists':'dns_record_conflict';
      await call(path,{type:'CNAME',name,content:TARGET,ttl:300,proxied:false});
      return 'dns_proof_created';
    }catch(error){
      const message=error instanceof Error?error.message:'';
      return /^dns_(http_\d{3}|network_error|invalid_response|api_rejected)$/.test(message)?message:'dns_proof_failed';
    }
  };
}
