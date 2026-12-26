const assert=require('node:assert/strict');const S=require('../store');const s=S.settings();
let w=[];const add=(id,kind,parentId)=>w=S.workspaceApply(w,{type:'workspaceAdd',id,kind,parentId,title:id},s);
add('c','client');add('p','project','c');add('p2','project','c');add('e','event','p');add('bad','event','c');assert.equal(w.length,4);
let tasks=S.apply([],{type:'add',id:'t',parentId:'p',title:'Tournage',mails:[{mid:'a',author:'alice@x.test'},{mid:'b'}]},s);
for (const [id,mid] of [['c','c'],['p','a'],['p2','d'],['e','e']])w=S.workspaceApply(w,{type:'link',id,mails:[{mid}]},s);
const all=()=>S.filterRecords([...tasks,...w]);const ids=id=>all().find(t=>t.id===id).mails.map(m=>m.mid).sort();
assert.deepEqual(ids('c'),['a','b','c','d','e']);assert.deepEqual(ids('p'),['a','b','e']);assert.deepEqual(ids('p2'),['d']);assert.deepEqual(ids('t'),['a','b']);
w=S.workspaceApply(w,{type:'update',id:'p',includeChildren:false,scope:'both',color:'#aabbcc',colorMails:true},s);assert.deepEqual(ids('p'),['a']);assert.deepEqual(ids('c'),['a','b','c','d','e']);
w=S.workspaceApply(w,{type:'update',id:'p',archived:true},s);assert.equal(w.find(t=>t.id==='p').archived,true);assert.equal(w.find(t=>t.id==='p').scope,'both');
assert.equal(S.workspaceApply(w,{type:'delete',id:'p'},s).length,w.length);
const backup=JSON.parse(S.backupText(tasks,s,w));assert.deepEqual(backup.tasks[0].mails,tasks[0].mails);assert.equal(backup.workspace.length,4);assert.equal(backup.workspace[0].open,false);
assert.equal(S.migrate(tasks,s)[0].parentId,'p');assert.equal(S.scope('person'),'person');assert.equal(S.scope('thread'),'thread');assert.equal(S.scope('both'),'both');
console.log('HIERARCHIE, DEDOUBLONNAGE, FILTRES, ARCHIVES, SAUVEGARDE OK');

// Suppression ciblée : le client et les autres projets restent, la tâche devient indépendante.
w=S.workspaceApply(w,{type:'update',id:'e',calendarId:'g',eventId:'evt'},s);
const removed=S.removeWorkspace(tasks,w,'p');assert.deepEqual(removed.workspace.map(t=>t.id).sort(),['c','p2']);assert.equal(removed.tasks[0].parentId,'');assert.deepEqual(removed.tasks[0].mails,tasks[0].mails);assert.equal(tasks[0].parentId,'p');
const clientRemoved=S.removeWorkspace(tasks,w,'c');assert.equal(clientRemoved.workspace.length,0);assert.equal(clientRemoved.tasks[0].parentId,'');
assert.deepEqual(S.removeWorkspace(tasks,w,'missing'),{tasks,workspace:w});
// Un retour retardé après suppression du lien ne peut pas restaurer l'ancien ID ni ses dates.
const old={calendarId:'g',eventId:'evt',calendarRevision:0};
w=S.workspaceApply(w,{type:'update',id:'e',expectedCalendar:old,eventId:'',calendarRevision:1},s);
w=S.workspaceApply(w,{type:'update',id:'e',expectedCalendar:old,eventId:'evt',start:'2025-01-01'},s);
assert.equal(w.find(t=>t.id==='e').eventId,'');assert.equal(w.find(t=>t.id==='e').calendarRevision,1);assert.notEqual(w.find(t=>t.id==='e').start,'2025-01-01');
console.log('SUPPRESSION CLIENT/PROJET, TACHES CONSERVEES, LIAISONS PROTEGEES OK');
