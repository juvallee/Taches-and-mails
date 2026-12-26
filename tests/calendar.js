const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class DateTime {resetTo(y,m,d,h,min){this.date=new Date(Date.UTC(y,m,d,h,min));} get day(){return this.date.getUTCDate();} set day(v){this.date.setUTCDate(v);} get year(){return this.date.getUTCFullYear();} get month(){return this.date.getUTCMonth();} get hour(){return this.date.getUTCHours();} get minute(){return this.date.getUTCMinutes();} compare(d){return this.date-d.date;} clone(){const d=new DateTime();d.date=new Date(this.date);d.isDate=this.isDate;return d;} getInTimezone(){return this.clone();}}
class CalEvent{constructor(){this.props={};}setProperty(k,v){this.props[k]=v;}getProperty(k){return this.props[k];}}
let added=0,saved=null,alerts=[],actions=[],confirm=true,offline=false,fail=false;
const calendar={id:'google',name:'Google',getProperty:()=>null,getItem:async id=>{if(fail)throw Error("réseau");return saved?.id===id?saved:null;},addItem:async i=>{added++;saved=i;return i;}};
const cal={manager:{getCalendars:()=>[calendar],getCalendarById:()=>calendar},createDateTime:()=>new DateTime(),dtz:{defaultTimezone:{}}};
const env={console,ChromeUtils:{importESModule:u=>u.includes('calUtils')?{cal}:u.includes('CalEvent')?{CalEvent}:{MailServices:{}}},Services:{io:{get offline(){return offline;}},prompt:{alert:(w,t,msg)=>alerts.push(msg),confirm:()=>confirm}},ExtensionCommon:{ExtensionAPI:class{},EventManager:class{api(){}}}};
let source=fs.readFileSync(__dirname+'/../api/implementation.js','utf8').replace('    return {\n      taskPane: {','    globalThis.exposed={publishEvent,eventSnapshot, dateValue,readEvent,isCalendarMissing,unlinkCalendar,setFire(f){fire={async:f}}};\n    return {\n      taskPane: {');
vm.runInNewContext(source+';new taskPane().getAPI({extension:{}})',env);const e=env.exposed;e.setFire(a=>actions.push(a));
(async()=>{const t={id:'e',title:'Tournage',desc:'Notes',location:'Angers',allDay:true,start:'2027-01-19',end:'2027-01-20',eventStatus:'option'};await e.publishEvent({},t,'google');assert.equal(added,1);assert.equal(saved.endDate.day,21);assert.equal(saved.getProperty('STATUS'),'TENTATIVE');assert.equal(actions[0].eventId,'e@taches-mails');assert.equal(e.eventSnapshot(cal,saved,t).end,'2027-01-20');await e.publishEvent({},t,'google');assert.equal(added,1);await e.publishEvent({}, {...t,id:'bad',start:'2027-01-20',end:'2027-01-18'},'google');assert.equal(added,1);assert.equal(alerts.length,1);// L’événement existe : une tentative de recréation ne génère pas de doublon.
const linked={...t,calendarId:'google',eventId:'e@taches-mails',calendarRevision:0};
await e.publishEvent({},linked,'google',true);assert.equal(added,1);
// Suppression réelle par l’utilisateur, puis actualisation et recréation avec un autre UID.
saved=null;await e.readEvent({},linked);assert.equal(e.isCalendarMissing(linked),true);
offline=true;await e.publishEvent({},linked,'google',true);assert.equal(added,1);offline=false;
fail=true;await e.publishEvent({},linked,'google',true);assert.equal(added,1);fail=false;
confirm=false;await e.publishEvent({},linked,'google',true);assert.equal(added,1);confirm=true;
await e.publishEvent({},linked,'google',true);assert.equal(added,2);assert.equal(saved.id,'e-r1@taches-mails');assert.equal(actions.at(-1).calendarRevision,1);assert.equal(actions.at(-1).expectedCalendar.eventId,linked.eventId);
await e.publishEvent({},linked,'google',true);assert.equal(added,2); // reprise stable
const next={...linked,eventId:saved.id,calendarRevision:1};e.unlinkCalendar({},next);assert.equal(actions.at(-1).eventId,'');assert.equal(actions.at(-1).calendarRevision,2);assert.equal(saved.id,'e-r1@taches-mails');
console.log('AGENDA SIMULÉ : CREATION, SUPPRESSION EXTERNE, RECREATION, HORS LIGNE, ABSENCE DE DOUBLONS OK');})().catch(e=>{console.error(e);process.exitCode=1;});
