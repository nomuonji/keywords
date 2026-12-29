// Hard completion guard for the existing explicitly requested interactive
// worklist only. Cancellation is still delivered to all existing I/O. Give an
// already-settling cancellation/quota result a small grace, then fail closed
// even if an underlying transport does not settle on AbortSignal.
export const EDITORIAL_SCOPE_CANCEL_GRACE_MS=25;
export async function settleEditorialScope<T>(signal:AbortSignal,run:()=>Promise<T>,unavailable:()=>T):Promise<T>{
  if(signal.aborted)return unavailable();
  let timer:ReturnType<typeof setTimeout>|undefined;
  let onAbort!:()=>void;
  const deadline=new Promise<T>((resolve,reject)=>{
    onAbort=()=>{
      if(timer!==undefined)return;
      timer=setTimeout(()=>{try{resolve(unavailable());}catch(error){reject(error);}},EDITORIAL_SCOPE_CANCEL_GRACE_MS);
    };
    signal.addEventListener('abort',onAbort,{once:true});
    if(signal.aborted)onAbort();
  });
  // Race attaches fulfillment and rejection handlers to the operation, so
  // a late rejection cannot become unhandled. The original signal is not
  // replaced or loosened and the hard timeout never retries an operation.
  const operation=Promise.resolve().then(()=>signal.aborted?unavailable():run());
  try{return await Promise.race([operation,deadline]);}
  finally{
    signal.removeEventListener('abort',onAbort);
    if(timer!==undefined)clearTimeout(timer);
  }
}
