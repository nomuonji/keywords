// Draft recovery exclusion: a reserved or consumed operation must not be
// overwritten by the ordinary Worker or central Task mutation path.
// This predicate is NOT permission to reserve, resolve, or execute recovery.
export function ordinaryRecoveryMutationBlocked(task: {directRecovery?:unknown}): boolean {
  return task.directRecovery!==undefined&&task.directRecovery!==null;
}
export function assertNoOrdinaryRecoveryMutation(task: {directRecovery?:unknown}):void {
  if(ordinaryRecoveryMutationBlocked(task))throw Error('SEO task has a formal recovery record; ordinary mutation is blocked');
}
