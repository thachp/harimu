'use client';
/** #1584: break reminder card and its two settings. Renders nothing while NEXT_PUBLIC_HARIMU_WELLBEING_REMINDERS is off. Browser-only. */
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {breakLimitNotice,breakReassurance,breakReminder,breakSettings} from '../lib/wellbeing-break-copy';
import {fillCopy,limitChoices,offState,reminderBodyIndex,reminderChoices,WELLBEING_KEY,wellbeingRemindersEnabled,wellbeingState,wellbeingTick,withSettings,type LimitMinutes,type ReminderMinutes,type WellbeingPrompt,type WellbeingState} from '../lib/wellbeing-reminders';
const TICK_MS=15000;
let memory:WellbeingState|null=null;const listeners=new Set<()=>void>();
function load():WellbeingState{if(memory)return memory;try{memory=wellbeingState(localStorage.getItem(WELLBEING_KEY));}catch{memory=offState();}return memory;}
function store(next:WellbeingState){memory=next;try{localStorage.setItem(WELLBEING_KEY,JSON.stringify(next));}catch{/* applies for this visit */}listeners.forEach(listener=>listener());}
const subscribe=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
const useWellbeing=()=>useSyncExternalStore(subscribe,load,offState);

export function WellbeingReminder(){return wellbeingRemindersEnabled()?<ReminderCard/>:null;}
function ReminderCard(){
 const [prompt,setPrompt]=useState<WellbeingPrompt>('none'),[resting,setResting]=useState(false),[shown,setShown]=useState(0);const last=useRef(0);
 useEffect(()=>{if(resting)return;last.current=Date.now();const timer=setInterval(()=>{const now=Date.now(),elapsed=(now-last.current)/1000;last.current=now;const result=wellbeingTick(load(),now,elapsed,document.visibilityState==='visible');if(result.state!==memory)store(result.state);if(result.prompt!=='none'){setPrompt(result.prompt);setShown(count=>count+1);}},TICK_MS);return()=>clearInterval(timer);},[resting]);
 if(resting&&prompt==='none')return null;
 if(resting)return <div className="wellbeing-reminder" role="status"><p>{breakReassurance.identity.text}</p><p>{breakReassurance.absence.text}</p><p>{breakReassurance.protection.text}</p><button type="button" onClick={()=>setPrompt('none')}>{breakReminder.actions.keepPlaying}</button></div>;
 if(prompt==='none')return null;
 const limit=prompt==='limit',copy=limit?breakLimitNotice:breakReminder;
 return <div className="wellbeing-reminder" role="status"><strong>{copy.title}</strong><p>{limit?breakLimitNotice.body.text:breakReminder.bodies[reminderBodyIndex(shown-1,breakReminder.bodies.length)].text}</p>{limit&&<p>{breakLimitNotice.settingsNote.text}</p>}
  <button type="button" onClick={()=>setPrompt('none')}>{copy.actions.keepPlaying}</button><button type="button" onClick={()=>setResting(true)}>{copy.actions.takeBreak}</button></div>;
}

/** The two optional selects in Game settings. Absent while the flag is off. */
export function WellbeingSettings(){return wellbeingRemindersEnabled()?<WellbeingSelects/>:null;}
function WellbeingSelects(){
 const state=useWellbeing();
 return <>
  <label>{breakSettings.sessionReminder.label} <select value={String(state.reminderMinutes??'off')} onChange={event=>store(withSettings(load(),event.target.value==='off'?null:Number(event.target.value) as ReminderMinutes,load().limitMinutes))}><option value="off">Off</option>{reminderChoices.map(m=><option key={m} value={m}>{fillCopy(breakSettings.intervalLabel,m)}</option>)}</select></label><p>{breakSettings.sessionReminder.help.text}</p>
  <label>{breakSettings.timeLimit.label} <select value={String(state.limitMinutes??'off')} onChange={event=>store(withSettings(load(),load().reminderMinutes,event.target.value==='off'?null:Number(event.target.value) as LimitMinutes))}><option value="off">Off</option>{limitChoices.map(m=><option key={m} value={m}>{fillCopy(breakSettings.limitLabel,m)}</option>)}</select></label><p>{breakSettings.timeLimit.help.text}</p>
 </>;
}
