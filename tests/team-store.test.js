import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,open,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createTeamStore} from '../server/team-store.js';

test('a lock left by a process that no longer exists is reclaimed, a live one is not',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'schematica-lock-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const lock=join(directory,'service.lock');
 const {writeFile}=await import('node:fs/promises');
 await writeFile(lock,JSON.stringify({pid:2**22+7,createdAt:'2026-01-01T00:00:00Z'}));
 const store=await createTeamStore(directory);
 assert.equal(JSON.parse(await readFile(lock,'utf8')).pid,process.pid,'the stale lock is replaced by this process');
 await assert.rejects(createTeamStore(directory),/EEXIST/,'a lock held by a live process still refuses a second service');
 await store.close();
 await writeFile(lock,'not json');
 await assert.rejects(createTeamStore(directory),/EEXIST/,'an unreadable lock is left for the operator');
});

test('a lock naming this process id but not held by it is a restarted container\'s leftover and is reclaimed',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'schematica-lock-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const lock=join(directory,'service.lock');
 const {writeFile}=await import('node:fs/promises');
 await writeFile(lock,JSON.stringify({pid:process.pid,createdAt:'2026-01-01T00:00:00Z'}));
 const store=await createTeamStore(directory);
 await assert.rejects(createTeamStore(directory),/EEXIST/,'the lock this process now holds still refuses a second service');
 await store.close();
});

test('post-rename sync failure blocks mutations already queued, while close drains normal accepted writes',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'schematica-sync-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 let folderSyncs=0;
 const openFile=async(path,...args)=>{
  const handle=await open(path,...args);
  if(path===directory)return {close:()=>handle.close(),sync:async()=>{
   folderSyncs++;
   if(folderSyncs===2)throw Error('Injected final directory fsync failure');
   await handle.sync();
  }};
  return handle;
 };
 const store=await createTeamStore(directory,()=>{},{openFile});
 let secondRan=false;
 const first=store.mutate(state=>{state.projects.push({id:'committed'});return 'first';});
 const second=store.mutate(state=>{secondRan=true;state.projects.push({id:'must-not-commit'});return 'second';});
 const results=await Promise.allSettled([first,second]);
 assert.deepEqual(results.map(result=>result.status),['rejected','rejected']);
 assert.match(results[0].reason.message,/operator attention/);
 assert.match(results[1].reason.message,/operator attention/);
 assert.equal(secondRan,false);
 assert.deepEqual(store.read().projects,[{id:'committed'}]);
 assert.deepEqual(JSON.parse(await readFile(join(directory,'projects.json'),'utf8')).projects,[{id:'committed'}]);
 await store.close();
 const restarted=await createTeamStore(directory);
 const accepted=restarted.mutate(state=>{state.projects.push({id:'drained'});return 'saved';});
 const closing=restarted.close();
 assert.equal(await accepted,'saved');
 await closing;
 assert.deepEqual(JSON.parse(await readFile(join(directory,'projects.json'),'utf8')).projects,[{id:'committed'},{id:'drained'}]);
});
