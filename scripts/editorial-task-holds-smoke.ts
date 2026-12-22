import assert from 'node:assert/strict';
import { addRecordedSeoTaskHolds, manualHoldCoverageComplete } from '../packages/commands/src/editorial-task-holds.js';

const canonical=(input:string)=>{try{return new URL(input).toString().replace(/\/$/,'').toLowerCase();}catch{return null;}};
const holds=new Map<string,Set<string>>();
addRecordedSeoTaskHolds(holds,[
  {status:'cancelled',siteId:'shop',targetUrls:['https://example.test/a/'],history:[{event:'confirmed_refused_execution_cancelled'}]},
  {status:'failed',siteId:'wiki',targetUrls:['https://example.test/b/'],gitOperationCheckpoint:{phase:'refused'}},
  {status:'completed',siteId:'ignored',targetUrls:['https://example.test/c/'],history:[]},
],canonical);
assert.deepEqual([...holds].map(([site,keys])=>[site,[...keys]]),[
  ['shop',['https://example.test/a']],
  ['wiki',['https://example.test/b']],
]);
assert.equal(manualHoldCoverageComplete(true,99),true);
assert.equal(manualHoldCoverageComplete(true,100),false,'a full old feed cannot prove hold completeness');
assert.equal(manualHoldCoverageComplete(false,1),false,'active-status query failure stays incomplete');
console.log('editorial manual hold coverage smoke: ok');
