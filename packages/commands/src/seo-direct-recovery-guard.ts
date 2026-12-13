// Draft recovery exclusion: a reserved or consumed operation must not be
// overwritten by the ordinary Worker or central Task mutation path.
// This predicate is NOT permission to reserve, resolve, or execute recovery.
export function ordinaryRecoveryMutationBlocked(task: unknown): boolean {
  if(task===null||typeof task!=='object'||Array.isArray(task))return true;
  const recovery=(task as {directRecovery?:unknown}).directRecovery;
  return recovery!==undefined&&recovery!==null;
}
export function assertNoOrdinaryRecoveryMutation(task: unknown):void {
  if(ordinaryRecoveryMutationBlocked(task))throw Error('SEO task has a formal recovery record; ordinary mutation is blocked');
}
