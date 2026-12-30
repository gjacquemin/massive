const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/ui/app.js'), 'utf8');
function setup() {
  const nodes = new Map();
  const state = {files: [{path:'/a.mp4'}, {path:'/b.mp4'}, {path:'/c.mp4'}], fileJobs:new Map(), batchPaths:[], batchAction:null, edits:{}, current:null};
  const context = {state, document: {querySelectorAll:()=>[]},
    $: id => { if (!nodes.has(id)) nodes.set(id, {style:{}}); return nodes.get(id); },
    api:{onEvent:fn=>context.event=fn}, log:()=>{}, setBusy:()=>{}, guard:fn=>fn, drainDock:()=>{},
    renderFiles:()=>{}, select:path=>{ state.current=path; }};
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function fileJobMarkup'),source.indexOf('function renderFiles')),context);
  vm.runInContext(source.slice(source.indexOf('api.onEvent((e) => {'), source.indexOf('\nguard(async () => {\n  const s = await api.status();')),context);
  return context;
}
test('parallel progress, success, failure and stopped pending files remain distinct',()=>{
 const c=setup();
 c.event({type:'batch-active',paths:c.state.files.map(f=>f.path),action:'trim'});
 c.event({type:'batch-progress',progress:.25,completed:0,total:3,active:[{source:'/a.mp4',progress:.25},{source:'/b.mp4',progress:.5}]});
 assert.match(c.fileJobMarkup('/a.mp4'),/value="25"/);
 assert.match(c.fileJobMarkup('/b.mp4'),/value="50"/);
 assert.equal(c.fileJobMarkup('/c.mp4'),'');
 const results=[{source:'/a.mp4',status:'done',outputs:['/out.mp4']},{source:'/b.mp4',status:'error'}];
 results.forEach(r=>c.event({type:'item',...r}));
 c.event({type:'finished',options:{action:'trim',trash:true},results,status:'stopped',paths:c.state.batchPaths});
 assert.match(c.fileJobMarkup('/a.mp4'),/✓ Traité/);
 assert.equal(c.fileJobMarkup('/out.mp4'),'');
 assert.match(c.fileJobMarkup('/b.mp4'),/Échec/);
 assert.equal(c.fileJobMarkup('/c.mp4'),'');
 assert.deepEqual(Array.from(c.state.files, f=>f.path),['/b.mp4','/c.mp4']);
 assert.equal(c.state.pendingRefresh,undefined);
 c.event({type:'batch-active',paths:['/out.mp4'],action:'trim'});
 assert.equal(c.fileJobMarkup('/out.mp4'),'');
});
test('concat follows all inputs and marks the single output; idle clears unfinished bars',()=>{
 const c=setup();
 c.event({type:'batch-active',paths:['/a.mp4','/b.mp4'],action:'concat'});
 c.event({type:'progress',progress:.6});
 assert.match(c.fileJobMarkup('/b.mp4'),/value="60"/);
 const result={source:'/a.mp4\n/b.mp4',status:'done',outputs:['/joined.mp4']};
 c.event({type:'item',...result});
 assert.match(c.fileJobMarkup('/a.mp4'),/✓/);
 c.event({type:'finished',options:{action:'concat',trash:true},paths:c.state.batchPaths,status:'done',results:[result]});
 assert.deepEqual(Array.from(c.state.files, f=>f.path),['/c.mp4']);
 c.event({type:'batch-active',paths:['/a.mp4'],action:'concat'});
 c.event({type:'idle'});
 assert.doesNotMatch(c.fileJobMarkup('/a.mp4'),/progress|✓/);
});

test('success removes the file immediately, including kept originals; cancellation stays',()=>{
 const c=setup();
 c.state.current='/a.mp4';
 c.state.edits['/a.mp4']={start:5};
 c.event({type:'batch-active',paths:['/a.mp4','/b.mp4'],action:'convert'});
 c.event({type:'item',source:'/a.mp4',status:'done',keptOriginal:true,outputs:['/a.mp4']});
 assert.deepEqual(Array.from(c.state.files,f=>f.path),['/b.mp4','/c.mp4']);
 assert.equal(c.state.current,null);
 assert.equal(c.state.edits['/a.mp4'],undefined);
 c.event({type:'item',source:'/b.mp4',status:'cancelled'});
 assert.deepEqual(Array.from(c.state.files,f=>f.path),['/b.mp4','/c.mp4']);
});
test('finished handles unchanged renames without item events and does not reload outputs',()=>{
 const c=setup();
 c.event({type:'batch-active',paths:['/a.mp4'],action:'rename'});
 c.event({type:'finished',options:{action:'rename',trash:false},status:'done',results:[{source:'/a.mp4',status:'done',outputs:['/a.mp4']}]});
 c.event({type:'idle'});
 assert.deepEqual(Array.from(c.state.files,f=>f.path),['/b.mp4','/c.mp4']);
 assert.equal(c.state.pendingRefresh,undefined);
});
